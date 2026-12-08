package com.applisters.catalogo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class); // descargar e instalar actualizaciones dentro de la app
        registerPlugin(StashNativePlugin.class); // avisos en segundo plano y compartir la copia (código propio)
        super.onCreate(savedInstanceState);
    }
}
