package com.applisters.catalogo;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import androidx.core.content.FileProvider;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Código propio de Stash (sin motores ni librerías de terceros):
 *  - sync: guarda qué vigilar (versión, series, películas) y programa la revisión periódica de Android.
 *  - checkNow: revisa ahora mismo.
 *  - test: muestra una notificación de prueba.
 *  - shareText: comparte la copia de seguridad (archivo en la caché privada de la app).
 *  - requestPermissions/checkPermissions (de Capacitor): permiso de notificaciones en Android 13+.
 */
@CapacitorPlugin(
    name = "StashNative",
    permissions = { @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class StashNativePlugin extends Plugin {
    static final String PREFS = "stash_bg";
    static final String WORK_PERIODIC = "stash-check";
    static final String WORK_NOW = "stash-check-now";

    @PluginMethod
    public void sync(PluginCall call) {
        String state = call.getString("state");
        if (state == null) { call.reject("Falta state"); return; }
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString("state", state).apply();
        Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(CheckWorker.class, 1, TimeUnit.HOURS)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(WORK_PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req);
        StashWidget.updateAll(ctx);
        call.resolve();
    }

    @PluginMethod
    public void checkNow(PluginCall call) {
        Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(CheckWorker.class).setConstraints(constraints).build();
        WorkManager.getInstance(getContext()).enqueueUniqueWork(WORK_NOW, ExistingWorkPolicy.REPLACE, req);
        call.resolve();
    }

    @PluginMethod
    public void test(PluginCall call) {
        boolean ok = CheckWorker.notify(getContext(), "Stash", "Las notificaciones funcionan.");
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String name = call.getString("name", "stash-copia.json");
        String text = call.getString("text");
        String title = call.getString("title", "Copia de Stash");
        if (text == null) { call.reject("Falta text"); return; }
        try {
            File dir = new File(getContext().getCacheDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("No se pudo crear la carpeta");
            File file = new File(dir, name.replaceAll("[^A-Za-z0-9._-]", "_"));
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".updates", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/json");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo compartir: " + e.getMessage());
        }
    }
}
