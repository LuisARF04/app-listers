package com.applisters.catalogo;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Sitios de descarga: busca en una página si ya subieron un título de «Por descargar».
 * Es la misma lógica que www/js/sites.js (las dos pasan tests/fixtures/sites.json). Sin Android, para poder probarla.
 */
public final class SiteMatcher {
    private SiteMatcher() {}

    private static final Pattern A = Pattern.compile("<a\\b([^>]*)>([\\s\\S]*?)</a>", Pattern.CASE_INSENSITIVE);
    private static final Pattern HREF = Pattern.compile("href\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);
    private static final Pattern TITLE = Pattern.compile("title\\s*=\\s*[\"']([^\"']*)[\"']", Pattern.CASE_INSENSITIVE);
    private static final Pattern SKIP = Pattern.compile("^(#|javascript:|mailto:)|[?&]s=|/(tag|category|categoria|page|genero|etiqueta|author|calidad)/", Pattern.CASE_INSENSITIVE);
    private static final Pattern BLOCKED = Pattern.compile("cf-browser-verification|challenge-platform|<title>\\s*(just a moment|attention required)", Pattern.CASE_INSENSITIVE);
    private static final Pattern SERIES_WORD = Pattern.compile("\\b(temporadas?|season|series?|s\\d{1,2}|t\\d{1,2}|capitulos?|episodios?)\\b");
    private static final Pattern NUM_ENT = Pattern.compile("&#(\\d+);");
    private static final Pattern HEX_ENT = Pattern.compile("&#x([0-9a-fA-F]+);");
    private static final Pattern NAMED_ENT = Pattern.compile("&([a-zA-Z]+);");
    private static final Pattern LETTER_ENT = Pattern.compile("^([a-zA-Z])(acute|grave|tilde|uml|circ)$");

    /** Un título de la lista: nombre, otros nombres, año (0 si no se sabe) y si es serie. */
    public static final class Item {
        final String title; final String[] alt; final int year; final boolean series; final int season;
        public Item(String title, String[] alt, int year, boolean series, int season) { this.title = title; this.alt = alt == null ? new String[0] : alt; this.year = year; this.series = series; this.season = season; }
    }

    public static String key(String t) {
        return Normalizer.normalize(t == null ? "" : t, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT)
            .replace("&", " and ").replaceAll("\\b(the|el|la|los|las|a|an)\\b", " ").replaceAll("[^a-z0-9]+", " ").trim();
    }

    static String decode(String s) {
        s = replace(s, NUM_ENT, m -> new String(Character.toChars(Integer.parseInt(m.group(1)))));
        s = replace(s, HEX_ENT, m -> new String(Character.toChars(Integer.parseInt(m.group(1), 16))));
        return replace(s, NAMED_ENT, m -> {
            String n = m.group(1).toLowerCase(Locale.ROOT);
            switch (n) {
                case "amp": return "&"; case "quot": return "\""; case "apos": return "'"; case "nbsp": return " "; case "lt": return "<"; case "gt": return ">";
                default:
                    Matcher l = LETTER_ENT.matcher(m.group(1));
                    return l.matches() ? l.group(1) : m.group();
            }
        });
    }

    private interface Fn { String apply(Matcher m); }
    private static String replace(String s, Pattern p, Fn f) {
        Matcher m = p.matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) m.appendReplacement(sb, Matcher.quoteReplacement(f.apply(m)));
        m.appendTail(sb);
        return sb.toString();
    }

    public static boolean isBlocked(String html) { return html != null && BLOCKED.matcher(html).find(); }

    /** Enlaces de la página: dirección absoluta, texto completo y sus partes (lo que se lee, title y nombre del enlace). */
    static List<Object[]> links(String html, String base) {
        List<Object[]> out = new ArrayList<>();
        Matcher m = A.matcher(html == null ? "" : html);
        while (m.find()) {
            Matcher h = HREF.matcher(m.group(1));
            if (!h.find() || SKIP.matcher(h.group(1)).find()) continue;
            String url;
            try { url = URI.create(base).resolve(decode(h.group(1)).trim().replace(" ", "%20")).toString(); } catch (Exception e) { continue; }
            Matcher t = TITLE.matcher(m.group(1));
            String title = t.find() ? t.group(1) : "";
            String path = "";
            try { path = URI.create(url).getPath(); } catch (Exception ignored) { /* sin ruta */ }
            String slug = "";
            for (String seg : (path == null ? "" : path).split("/")) if (!seg.isEmpty()) slug = seg;
            List<String> parts = new ArrayList<>();
            for (String x : new String[] { m.group(2).replaceAll("<[^>]+>", " "), title, slug.replaceAll("[-_]+", " ") }) {
                String c = decode(x).replaceAll("\\s+", " ").trim();
                if (!c.isEmpty()) parts.add(c);
            }
            StringBuilder all = new StringBuilder();
            for (String x : parts) all.append(all.length() > 0 ? " " : "").append(x); // String.join pide Android 8
            out.add(new Object[] { url, all.toString(), parts });
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    static boolean matches(String text, Item item, List<String> parts) {
        String k = " " + key(text) + " ";
        boolean year = item.year > 0 && Pattern.compile("(^|\\D)" + item.year + "(\\D|$)").matcher(text).find();
        List<String> starts = new ArrayList<>();
        for (String x : parts) starts.add(key(x.replaceFirst("^(\\s*\\[[^\\]]*\\])+", "")) + " ");
        List<String> names = new ArrayList<>();
        names.add(item.title);
        for (String a : item.alt) names.add(a);
        boolean named = false;
        for (String n : names) {
            String kt = key(n);
            if (kt.length() < 2) continue;
            for (String s : starts) if (s.startsWith(kt + " ")) { named = true; break; }
            if (named) break;
        }
        if (!named) return false;
        if (item.series && item.season > 0) return seasonsIn(text).contains(item.season);
        boolean seriesWord = SERIES_WORD.matcher(k).find();
        if (item.series) return year || seriesWord;
        return item.year > 0 ? year : !seriesWord;
    }

    private static final Pattern SEASON_WORD = Pattern.compile("(?:temporadas?|season|seasons)\\s*(\\d{1,2})(?:\\s*(?:-|–|a|al|y)\\s*(\\d{1,2}))?");
    private static final Pattern SEASON_CODE = Pattern.compile("\\b[st](\\d{1,2})(?:e\\d{1,3})?\\b");
    /** Temporadas que nombra un texto: «Temporada 2», «Temporadas 1-4», «Season 3», «S03», «S03E01», «T2». */
    static java.util.Set<Integer> seasonsIn(String text) {
        java.util.Set<Integer> out = new java.util.HashSet<>();
        String t = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        Matcher m = SEASON_WORD.matcher(t);
        while (m.find()) {
            int a = Integer.parseInt(m.group(1)), b = m.group(2) != null ? Integer.parseInt(m.group(2)) : a;
            for (int n = a; n <= Math.min(b, a + 30); n++) out.add(n);
        }
        Matcher c = SEASON_CODE.matcher(t);
        while (c.find()) out.add(Integer.parseInt(c.group(1)));
        return out;
    }

    /** Devuelve {dirección, texto} del primer enlace que es ese título, o null. */
    @SuppressWarnings("unchecked")
    public static String[] find(String html, String base, Item item) {
        for (Object[] l : links(html, base)) {
            if (matches((String) l[1], item, (List<String>) l[2])) return new String[] { (String) l[0], (String) l[1] };
        }
        return null;
    }

    /** Lo que se escribe en el buscador del sitio: sin signos y, si es largo, también sus dos primeras palabras. */
    public static String[] searchQueries(String title) {
        String clean = (title == null ? "" : title).replaceAll("['’`´]", "").replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
        String[] w = clean.isEmpty() ? new String[0] : clean.split(" ");
        return w.length > 2 ? new String[] { clean, w[0] + " " + w[1] } : new String[] { clean };
    }

    /** {portada, búsqueda}. Con {q} en la dirección, esa es la búsqueda; si no, la de WordPress (?s=). */
    public static String[] urls(String site, String query) {
        String raw = site.matches("(?i)^https?://.*") ? site : "https://" + site;
        String q;
        try { q = URLEncoder.encode(query == null ? "" : query, "UTF-8").replace("+", "%20"); } catch (Exception e) { q = ""; }
        URI u = URI.create(raw.replace("{q}", "__Q__"));
        String origin = u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        if (raw.contains("{q}")) return new String[] { origin + "/", u.toString().replace("__Q__", q) };
        String p = u.getPath();
        String home = p == null || p.isEmpty() || p.equals("/") ? origin + "/" : u.toString();
        return new String[] { home, origin + "/?s=" + q };
    }

    /** Búsqueda de la API de WordPress, para sitios que cargan la lista con JavaScript. */
    public static String wpSearch(String site, String query) {
        String home = urls(site, "")[0];
        String q;
        try { q = URLEncoder.encode(query == null ? "" : query, "UTF-8").replace("+", "%20"); } catch (Exception e) { q = ""; }
        URI u = URI.create(home);
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "") + "/wp-json/wp/v2/search?search=" + q + "&per_page=30";
    }

    /** API de búsqueda del estilo de lamovie.org (/wp-api/v1/search). */
    public static String apiSearch(String site, String query) {
        String home = urls(site, "")[0];
        String q;
        try { q = URLEncoder.encode(query == null ? "" : query, "UTF-8").replace("+", "%20"); } catch (Exception e) { q = ""; }
        URI u = URI.create(home);
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "") + "/wp-api/v1/search?filter=%7B%7D&postType=any&q=" + q + "&postsPerPage=26";
    }

    /** Ruta de la ficha según el tipo que da esa API (movies → /peliculas/, tvshows → /series/, animes → /animes/). */
    public static String apiPath(String type, String slug) {
        String dir = "movies".equals(type) || "movie".equals(type) ? "peliculas" : "tvshows".equals(type) || "series".equals(type) ? "series" : "animes".equals(type) || "anime".equals(type) ? "animes" : null;
        return dir == null || slug == null || slug.isEmpty() ? null : "/" + dir + "/" + slug + "/";
    }

    /** ¿La página tiene enlaces que leer? */
    public static boolean readable(String html, String base) { return !links(html, base).isEmpty(); }

    /** Lista {título, dirección} de la API convertida en enlaces, para buscar igual que en una página. */
    public static String toHtml(List<String[]> items) {
        StringBuilder sb = new StringBuilder();
        for (String[] x : items) sb.append("<a href=\"").append(x[1].replace("\"", "&quot;")).append("\">").append(x[0].replace("<", "&lt;")).append("</a>");
        return sb.toString();
    }

    public static String name(String site) {
        try { return URI.create(site.matches("(?i)^https?://.*") ? site : "https://" + site).getHost().replaceFirst("^www\\.", ""); } catch (Exception e) { return site; }
    }
}
