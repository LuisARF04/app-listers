package com.applisters.catalogo;

import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class); // descargar e instalar actualizaciones dentro de la app
        registerPlugin(StashNativePlugin.class); // avisos en segundo plano y compartir la copia (código propio)
        super.onCreate(savedInstanceState);
        // Sin el «estirón» de Android al llegar arriba o abajo: así la barra de abajo no se mueve.
        try { getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER); } catch (Exception ignored) { /* sin WebView */ }
    }
}
