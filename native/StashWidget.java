package com.applisters.catalogo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/** Widget de la pantalla del teléfono: los próximos estrenos de «Siguiendo». */
public class StashWidget extends AppWidgetProvider {
    private static final String[] MES = { "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic" };

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    static void updateAll(Context ctx) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, StashWidget.class));
            if (ids == null || ids.length == 0) return;
            RemoteViews v = build(ctx);
            for (int id : ids) mgr.updateAppWidget(id, v);
        } catch (Exception ignored) { /* sin widgets puestos */ }
    }

    private static RemoteViews build(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.stash_widget);
        StringBuilder sb = new StringBuilder();
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(StashNativePlugin.PREFS, Context.MODE_PRIVATE);
            JSONObject state = new JSONObject(prefs.getString("state", "{}"));
            JSONArray up = state.optJSONArray("upcoming");
            int n = 0;
            if (up != null) for (int i = 0; i < up.length() && n < 5; i++) {
                JSONObject x = up.getJSONObject(i);
                String date = x.optString("date", "");
                String when = "pronto";
                if (date.length() == 10) {
                    try { when = Integer.parseInt(date.substring(8, 10)) + " " + MES[Integer.parseInt(date.substring(5, 7)) - 1]; } catch (Exception ignored) { /* fecha rara */ }
                }
                if (sb.length() > 0) sb.append('\n');
                sb.append(when).append("  ·  ").append(x.optString("title"));
                n++;
            }
        } catch (Exception ignored) { /* sin datos todavía */ }
        v.setTextViewText(R.id.widget_list, sb.length() > 0 ? sb.toString() : "Marca estrenos con ♡ en Stash para verlos aquí.");
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) {
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 1, open, flags));
        }
        return v;
    }
}
