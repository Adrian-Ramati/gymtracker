package es.peakphysique.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.OutputStream;

/**
 * Guarda un archivo en la carpeta Descargas del móvil.
 * El WebView de Android no descarga los archivos que genera la propia página (enlaces blob:): el botón no hacía nada.
 * Con MediaStore (Android 10 o posterior) no hace falta pedir ningún permiso.
 */
@CapacitorPlugin(name = "FileSave")
public class FileSavePlugin extends Plugin {

    /** save({name, mime, data}) → {name}. data: contenido en base64. Si el nombre ya existe, Android añade « (1)». */
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name"), data = call.getString("data");
        if (name == null || name.isEmpty() || data == null) { call.reject("faltan 'name' o 'data'"); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) { call.reject("necesita Android 10 o posterior"); return; }
        try {
            JSObject r = new JSObject();
            r.put("name", write(getContext(), name.replaceAll("[\\\\/:*?\"<>|]", "_"), call.getString("mime", "application/octet-stream"), Base64.decode(data, Base64.DEFAULT)));
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private static String write(Context ctx, String name, String mime, byte[] bytes) throws IOException {
        ContentResolver cr = ctx.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) throw new IOException("Android no dejó crear el archivo");
        try {
            try (OutputStream o = cr.openOutputStream(uri)) {
                if (o == null) throw new IOException("Android no dejó escribir el archivo");
                o.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);
        } catch (IOException | RuntimeException e) {
            try { cr.delete(uri, null, null); } catch (Exception ignored) { }   // sin archivos a medias
            throw e;
        }
        try (Cursor c = cr.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        }
        return name;
    }
}
