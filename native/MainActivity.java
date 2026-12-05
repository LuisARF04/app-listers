package com.applisters.catalogo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class); // descargar e instalar actualizaciones dentro de la app
        super.onCreate(savedInstanceState);
    }
}
