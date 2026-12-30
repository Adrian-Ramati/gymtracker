package es.peakphysique.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio: alarma de fin de descanso (RestAlarmPlugin.java)
        registerPlugin(RestAlarmPlugin.class);
        // Plugin propio: guardar el historial (Excel / JSON) en Descargas (FileSavePlugin.java)
        registerPlugin(FileSavePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
