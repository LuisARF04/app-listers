package com.applisters.catalogo;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Revisión en segundo plano (Android decide cuándo, más o menos cada hora y con internet):
 * versión nueva de la app, episodios nuevos de series en emisión y estrenos digitales de «Por descargar».
 * Lo avisado se guarda para no repetirlo, y solo si la notificación salió.
 */
public class CheckWorker extends Worker {
    private static final String CHANNEL = "stash_avisos";
    private static final String RELEASES = "https://api.github.com/repos/LuisARF04/app-listers/releases/latest";
    private static final String DIGITAL = "https://www.dvdsreleasedates.com/digital-releases/";
    private static final String[] MONTHS = { "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december" };
    private static final String[] MES = { "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic" };

    public CheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(StashNativePlugin.PREFS, Context.MODE_PRIVATE);
        try {
            String raw = prefs.getString("state", null);
            if (raw == null) return Result.success();
            JSONObject state = new JSONObject(raw);
            JSONObject seen = new JSONObject(prefs.getString("seen", "{}"));
            checkVersion(ctx, state, seen);
            checkSeries(ctx, state, seen);
            List<String[]> digital = new ArrayList<>();
            try { digital = parseDigital(get(DIGITAL)); } catch (Exception ignored) { /* sin la lista */ }
            checkMovies(ctx, state, seen, digital);
            checkFollowing(ctx, state, seen, digital);
            checkSites(ctx, state, seen);
            prefs.edit().putString("seen", seen.toString()).putLong("lastRun", System.currentTimeMillis()).apply();
            StashWidget.updateAll(ctx);
        } catch (Exception e) {
            prefs.edit().putString("lastError", String.valueOf(e.getMessage())).apply();
        }
        return Result.success();
    }

    // ——— Versión nueva ———
    private void checkVersion(Context ctx, JSONObject state, JSONObject seen) {
        try {
            String mine = state.optString("version", "");
            if (mine.isEmpty()) return;
            JSONObject j = new JSONObject(get(RELEASES));
            Matcher m = Pattern.compile("\\d+(?:\\.\\d+)+").matcher(j.optString("tag_name", ""));
            if (!m.find()) return;
            String v = m.group();
            if (newer(v, mine) && !v.equals(seen.optString("tag", ""))) {
                if (notify(ctx, "Nueva versión de Stash", "La versión " + v + " está lista. Ábrela en Ajustes para actualizar.")) seen.put("tag", v);
            }
        } catch (Exception ignored) { /* sin conexión: la próxima vez */ }
    }

    // ——— Episodios nuevos (TVMaze) ———
    private void checkSeries(Context ctx, JSONObject state, JSONObject seen) throws Exception {
        JSONArray series = state.optJSONArray("series");
        if (series == null) return;
        JSONObject aired = seen.optJSONObject("aired");
        if (aired == null) { aired = new JSONObject(); seen.put("aired", aired); }
        String today = today();
        for (int i = 0; i < series.length(); i++) {
            JSONObject s = series.getJSONObject(i);
            try {
                JSONArray eps = new JSONArray(get("https://api.tvmaze.com/shows/" + s.getInt("tvmaze") + "/episodes"));
                List<String> out = new ArrayList<>();
                for (int k = 0; k < eps.length(); k++) {
                    JSONObject e = eps.getJSONObject(k);
                    if (e.isNull("number")) continue;
                    String day = e.optString("airdate", "");
                    if (day.isEmpty() || day.compareTo(today) > 0) continue;
                    out.add("T" + e.optInt("season") + "E" + e.optInt("number"));
                }
                String id = s.getString("id");
                int known = aired.has(id) ? aired.getInt(id) : s.optInt("aired", 0);
                if (out.size() > known) {
                    List<String> fresh = out.subList(known, out.size());
                    List<String> last = fresh.subList(Math.max(0, fresh.size() - 4), fresh.size());
                    String title = s.optString("title") + ": " + (fresh.size() == 1 ? "episodio nuevo" : fresh.size() + " episodios nuevos");
                    if (notify(ctx, title, TextUtils.join(", ", last) + " ya se emitió.")) aired.put(id, out.size());
                } else {
                    aired.put(id, Math.max(known, out.size()));
                }
            } catch (Exception ignored) { /* esta serie, la próxima vez */ }
        }
    }

    // ——— Estrenos digitales (DVDsReleaseDates) de lo que está en «Por descargar» ———
    private void checkMovies(Context ctx, JSONObject state, JSONObject seen, List<String[]> list) throws Exception {
        JSONArray movies = state.optJSONArray("movies");
        if (movies == null || movies.length() == 0) return;
        JSONObject st = seen.optJSONObject("movies");
        if (st == null) { st = new JSONObject(); seen.put("movies", st); }
        String today = today();
        for (int i = 0; i < movies.length(); i++) {
            JSONObject mv = movies.getJSONObject(i);
            String id = mv.getString("id");
            JSONObject s = st.optJSONObject(id);
            if (s == null) {
                s = new JSONObject();
                boolean conf = mv.optBoolean("confirmed", false);
                s.put("confirmed", conf);
                s.put("date", conf ? mv.optString("digital", "") : "");
                s.put("out", false);
            }
            List<String> names = new ArrayList<>();
            names.add(key(mv.optString("title")));
            JSONArray alt = mv.optJSONArray("alt");
            if (alt != null) for (int k = 0; k < alt.length(); k++) names.add(key(alt.optString(k)));
            for (String[] hit : list) {
                if (!names.contains(key(hit[0]))) continue;
                if (!s.optBoolean("confirmed") || !hit[1].equals(s.optString("date"))) {
                    if (notify(ctx, "Fecha digital confirmada", "«" + mv.optString("title") + "» sale en digital el " + fmt(hit[1]) + ".")) {
                        s.put("confirmed", true);
                        s.put("date", hit[1]);
                    }
                }
                break;
            }
            String date = s.optString("date", "");
            if (s.optBoolean("confirmed") && !date.isEmpty() && date.compareTo(today) <= 0 && !s.optBoolean("out")) {
                if (notify(ctx, "Ya en digital: " + mv.optString("title"), "Ya se puede descargar. Está en tu lista «Por descargar».")) s.put("out", true);
            }
            st.put(id, s);
        }
    }

    // ——— «Siguiendo»: fecha confirmada (cines en Wikidata, digital en DVDsReleaseDates) y temporada nueva (TVMaze) ———
    private void checkFollowing(Context ctx, JSONObject state, JSONObject seen, List<String[]> digital) throws Exception {
        JSONObject fol = state.optJSONObject("following");
        if (fol == null) return;
        String today = today();
        String recent = daysAgo(7);
        JSONObject fm = seen.optJSONObject("fmov");
        if (fm == null) { fm = new JSONObject(); seen.put("fmov", fm); }
        JSONArray movies = fol.optJSONArray("movies");
        if (movies != null) for (int i = 0; i < movies.length(); i++) {
            JSONObject mv = movies.getJSONObject(i);
            String id = mv.getString("id");
            try {
                JSONObject rec = fm.optJSONObject(id);
                if (rec == null) {
                    rec = new JSONObject();
                    JSONArray dates = new JSONArray();
                    if (!mv.isNull("known") && !mv.optString("known").isEmpty()) dates.put(mv.optString("known"));
                    rec.put("dates", dates);
                }
                JSONArray dates = rec.getJSONArray("dates");
                String title = mv.optString("title");
                String theater = mv.isNull("imdb") ? null : theaterDate(mv.optString("imdb"));
                String dig = null;
                List<String> names = new ArrayList<>();
                names.add(key(title));
                JSONArray alt = mv.optJSONArray("alt");
                if (alt != null) for (int k = 0; k < alt.length(); k++) names.add(key(alt.optString(k)));
                for (String[] hit : digital) if (names.contains(key(hit[0]))) { dig = hit[1]; break; }
                if (theater != null && theater.compareTo(recent) >= 0 && !contains(dates, theater)) {
                    if (notify(ctx, "Fecha confirmada en cines", "«" + title + "» se estrena en cines el " + fmt(theater) + ".")) dates.put(theater);
                }
                if (dig != null && dig.compareTo(recent) >= 0 && !contains(dates, dig)) {
                    if (notify(ctx, "Fecha confirmada en digital", "«" + title + "» sale en digital el " + fmt(dig) + ".")) dates.put(dig);
                }
                fm.put(id, rec);
            } catch (Exception ignored) { /* esta película, la próxima vez */ }
        }
        JSONObject fs = seen.optJSONObject("fser");
        if (fs == null) { fs = new JSONObject(); seen.put("fser", fs); }
        JSONArray series = fol.optJSONArray("series");
        if (series != null) for (int i = 0; i < series.length(); i++) {
            JSONObject s = series.getJSONObject(i);
            String id = s.getString("id");
            try {
                int known = fs.has(id) ? fs.getInt(id) : s.optInt("knownSeason", 0);
                JSONArray eps = new JSONArray(get("https://api.tvmaze.com/shows/" + s.getInt("tvmaze") + "/episodes"));
                int newest = known;
                for (int k = 0; k < eps.length(); k++) {
                    JSONObject e = eps.getJSONObject(k);
                    String day = e.optString("airdate", "");
                    if (e.optInt("number", 0) == 1 && e.optInt("season") > newest && !day.isEmpty() && day.compareTo(today) <= 0) newest = e.optInt("season");
                }
                if (newest > known) {
                    if (notify(ctx, "Temporada nueva: " + s.optString("title"), "La temporada " + newest + " ya se estrenó.")) fs.put(id, newest);
                } else {
                    fs.put(id, known);
                }
            } catch (Exception ignored) { /* esta serie, la próxima vez */ }
        }
    }

    /** Primera fecha de estreno (con día) en Wikidata a partir del ID de IMDb. */
    private static String theaterDate(String imdb) throws Exception {
        if (imdb == null || !imdb.startsWith("tt")) return null;
        JSONObject s = new JSONObject(get("https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=haswbstatement:P345%3D" + imdb + "&srlimit=1&format=json"));
        JSONArray hits = s.optJSONObject("query") == null ? null : s.getJSONObject("query").optJSONArray("search");
        if (hits == null || hits.length() == 0) return null;
        String qid = hits.getJSONObject(0).optString("title");
        JSONObject c = new JSONObject(get("https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=" + qid + "&property=P577&format=json"));
        JSONArray claims = c.optJSONObject("claims") == null ? null : c.getJSONObject("claims").optJSONArray("P577");
        String best = null;
        if (claims != null) for (int i = 0; i < claims.length(); i++) {
            JSONObject v = claims.getJSONObject(i).optJSONObject("mainsnak");
            JSONObject dv = v == null ? null : v.optJSONObject("datavalue");
            JSONObject val = dv == null ? null : dv.optJSONObject("value");
            if (val == null || val.optInt("precision") < 11 || "deprecated".equals(claims.getJSONObject(i).optString("rank"))) continue;
            String t = val.optString("time", "");
            if (t.length() < 11) continue;
            String d = t.substring(1, 11);
            if (best == null || d.compareTo(best) < 0) best = d;
        }
        return best;
    }

    // ——— Sitios de descarga: ¿ya subieron algo de «Por descargar»? Un aviso por título y sitio. ———
    private static final int SEARCHES_PER_SITE = 4;
    private void checkSites(Context ctx, JSONObject state, JSONObject seen) throws Exception {
        JSONArray sites = state.optJSONArray("sites"), watch = state.optJSONArray("watch");
        if (sites == null || watch == null || sites.length() == 0 || watch.length() == 0) return;
        JSONObject found = seen.optJSONObject("found");
        if (found == null) { found = new JSONObject(); seen.put("found", found); }
        int rot = seen.optInt("siteRot", 0);
        for (int s = 0; s < sites.length(); s++) {
            String site = sites.optString(s, "").trim();
            if (site.isEmpty()) continue;
            String name = SiteMatcher.name(site);
            List<JSONObject> pending = new ArrayList<>();
            for (int i = 0; i < watch.length(); i++) {
                JSONObject w = watch.getJSONObject(i);
                if (!found.has(name + "|" + w.optString("id"))) pending.add(w);
            }
            if (pending.isEmpty()) continue;
            try {
                String home = SiteMatcher.urls(site, "")[0];
                String html = getPage(home);
                if (SiteMatcher.isBlocked(html)) continue;
                boolean js = !SiteMatcher.readable(html, home); // la lista se carga con JavaScript: se usa la API de WordPress
                List<JSONObject> left = new ArrayList<>();
                for (JSONObject w : pending) if (js || !report(ctx, found, name, w, SiteMatcher.find(html, home, item(w)))) left.add(w);
                // El buscador del sitio, por turnos: unos pocos títulos en cada revisión.
                for (int k = 0; k < Math.min(SEARCHES_PER_SITE, left.size()); k++) {
                    JSONObject w = left.get((rot + k) % left.size());
                    try {
                        String[] qs = SiteMatcher.searchQueries(w.optString("title"));
                        String[] hit = null;
                        boolean readable = false;
                        for (String q : js ? new String[0] : qs) {
                            String url = SiteMatcher.urls(site, q)[1];
                            String page = "";
                            try { page = getPage(url); } catch (Exception ignored) { /* el buscador no responde */ }
                            if (SiteMatcher.readable(page, url)) readable = true;
                            hit = SiteMatcher.find(page, url, item(w));
                            if (hit != null) break;
                        }
                        if (hit == null && (js || !readable)) hit = SiteMatcher.find(wpSearch(site, qs[0]), home, item(w));
                        report(ctx, found, name, w, hit);
                    } catch (Exception ignored) { /* la próxima vez */ }
                }
            } catch (Exception ignored) { /* el sitio no abre: la próxima vez */ }
        }
        seen.put("siteRot", rot + SEARCHES_PER_SITE);
    }

    // Sitios que cargan todo con JavaScript: la API de WordPress y, si no, la del estilo de lamovie.
    private static String wpSearch(String site, String q) {
        List<String[]> items = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(getPage(SiteMatcher.wpSearch(site, q)));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o != null && o.has("url") && o.has("title")) items.add(new String[] { o.optString("title"), o.optString("url") });
            }
        } catch (Exception ignored) { /* sin la API de WordPress */ }
        if (items.isEmpty()) {
            try {
                JSONArray posts = new JSONObject(getPage(SiteMatcher.apiSearch(site, q))).getJSONObject("data").getJSONArray("posts");
                String origin = SiteMatcher.urls(site, "")[0].replaceAll("/+$", "");
                for (int i = 0; i < posts.length(); i++) {
                    JSONObject o = posts.optJSONObject(i);
                    String path = o == null ? null : SiteMatcher.apiPath(o.optString("type"), o.optString("slug"));
                    if (path != null) items.add(new String[] { o.optString("title") + " " + o.optString("original_title"), origin + path });
                }
            } catch (Exception ignored) { /* tampoco esa */ }
        }
        return SiteMatcher.toHtml(items);
    }

    private static SiteMatcher.Item item(JSONObject w) {
        JSONArray a = w.optJSONArray("alt");
        String[] alt = new String[a == null ? 0 : a.length()];
        for (int i = 0; i < alt.length; i++) alt[i] = a.optString(i);
        return new SiteMatcher.Item(w.optString("title"), alt, w.optInt("year", 0), "series".equals(w.optString("kind")), w.optInt("season", 0));
    }

    private static boolean report(Context ctx, JSONObject found, String name, JSONObject w, String[] hit) throws Exception {
        if (hit == null) return false;
        String what = "series".equals(w.optString("kind")) ? "La serie " : "";
        String title = w.optString("title") + (w.optInt("season", 0) > 0 ? " – Temporada " + w.optInt("season") : "");
        if (notify(ctx, title + " ya está en " + name, what + hit[1] + "\nToca para abrir la página.", hit[0])) {
            found.put(name + "|" + w.optString("id"), hit[0]);
        }
        return true;
    }

    private static boolean contains(JSONArray a, String v) {
        for (int i = 0; i < a.length(); i++) if (v.equals(a.optString(i))) return true;
        return false;
    }

    private static String daysAgo(int n) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(System.currentTimeMillis() - n * 86400000L));
    }

    // ——— Utilidades ———
    static List<String[]> parseDigital(String html) {
        String t = html.replaceAll("(?is)<script.*?</script>|<style.*?</style>", " ")
            .replaceAll("(?i)<a\\b[^>]*?\\shref\\s*=\\s*[\"']?([^\"'\\s>]+)[\"']?[^>]*>", "\u0001$1\u0002")
            .replaceAll("(?i)</a\\s*>", "\u0003")
            .replaceAll("<[^>]+>", " ")
            .replace("&amp;", "&").replace("&#39;", "'").replace("&#039;", "'").replace("&quot;", "\"").replace("&nbsp;", " ")
            .replaceAll("\\s+", " ");
        Pattern p = Pattern.compile("(?:Week of|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\\s+([A-Z][a-z]+)\\s+(\\d{1,2}),\\s+(\\d{4})|\u0001([^\u0002]*/movies/\\d+/[^\u0002]*)\u0002([^\u0001\u0003]*)\u0003");
        Matcher m = p.matcher(t);
        List<String[]> out = new ArrayList<>();
        String date = null;
        while (m.find()) {
            if (m.group(1) != null) {
                int mi = -1;
                for (int i = 0; i < MONTHS.length; i++) if (MONTHS[i].equalsIgnoreCase(m.group(1))) mi = i + 1;
                if (mi > 0) date = String.format(Locale.ROOT, "%s-%02d-%02d", m.group(3), mi, Integer.parseInt(m.group(2)));
                continue;
            }
            String title = m.group(5).trim();
            if (date != null && title.length() >= 2) out.add(new String[] { title, date });
        }
        return out;
    }

    static String key(String t) {
        return Normalizer.normalize(t == null ? "" : t, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT)
            .replace("&", " and ").replaceAll("\\b(the|el|la|los|las|a|an)\\b", " ").replaceAll("[^a-z0-9]+", " ").trim();
    }

    static boolean newer(String a, String b) {
        String[] pa = a.replaceFirst("^[vV]", "").split("\\."), pb = b.replaceFirst("^[vV]", "").split("\\.");
        for (int i = 0; i < Math.max(pa.length, pb.length); i++) {
            int x = i < pa.length ? parse(pa[i]) : 0, y = i < pb.length ? parse(pb[i]) : 0;
            if (x != y) return x > y;
        }
        return false;
    }

    private static int parse(String s) { try { return Integer.parseInt(s); } catch (Exception e) { return 0; } }

    private static String today() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }

    private static String fmt(String d) {
        String[] p = d.split("-");
        try { return Integer.parseInt(p[2]) + " " + MES[Integer.parseInt(p[1]) - 1] + " " + p[0]; } catch (Exception e) { return d; }
    }

    private static String get(String url) throws Exception { return get(url, "Stash-Android"); }

    // Los sitios web se abren como un navegador del teléfono (algunos no responden a programas).
    private static String getPage(String url) throws Exception {
        return get(url, "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
    }

    private static String get(String url, String agent) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", agent);
        c.setRequestProperty("Accept", "application/json, text/html");
        try {
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) throw new Exception("http-" + code);
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line).append('\n');
            }
            return sb.toString();
        } finally {
            c.disconnect();
        }
    }

    /** Muestra una notificación al momento. Devuelve false si no hay permiso o falla. */
    @SuppressLint("MissingPermission")
    static boolean notify(Context ctx, String title, String body) { return notify(ctx, title, body, null); }

    /** Con url, al tocar la notificación se abre esa página en el navegador. */
    @SuppressLint("MissingPermission")
    static boolean notify(Context ctx, String title, String body, String url) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return false;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                    nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Avisos de Stash", NotificationManager.IMPORTANCE_DEFAULT));
                }
            }
            Intent open = url != null
                ? new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                : ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            SharedPreferences prefs = ctx.getSharedPreferences(StashNativePlugin.PREFS, Context.MODE_PRIVATE);
            int id = prefs.getInt("nextId", 1000) + 1;
            prefs.edit().putInt("nextId", id > 100000 ? 1000 : id).apply();
            PendingIntent pi = open == null ? null : PendingIntent.getActivity(ctx, id, open, flags);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(ctx.getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true);
            if (pi != null) b.setContentIntent(pi);
            NotificationManagerCompat.from(ctx).notify(id, b.build());
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
