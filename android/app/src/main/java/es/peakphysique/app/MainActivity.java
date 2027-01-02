package es.peakphysique.app;

import android.content.res.Configuration;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio: alarma de fin de descanso (RestAlarmPlugin.java)
        registerPlugin(RestAlarmPlugin.class);
        // Plugin propio: guardar el historial (Excel / JSON) en Descargas (FileSavePlugin.java)
        registerPlugin(FileSavePlugin.class);
        // Plugin propio: ventana flotante del entreno al minimizar (RestPipPlugin.java)
        registerPlugin(RestPipPlugin.class);
        super.onCreate(savedInstanceState);
    }

    private RestPipPlugin pip() {
        return bridge == null || bridge.getPlugin("RestPip") == null ? null : (RestPipPlugin) bridge.getPlugin("RestPip").getInstance();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        RestPipPlugin p = pip();
        if (p != null) p.leaving();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        RestPipPlugin p = pip();
        if (p != null) p.modeChanged(inPip);
    }
}
