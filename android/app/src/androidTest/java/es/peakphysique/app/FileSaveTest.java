package es.peakphysique.app;
import static org.junit.Assert.*;
import android.content.*; import android.database.Cursor; import android.net.Uri; import android.provider.MediaStore; import android.util.Log;
import androidx.test.core.app.ActivityScenario; import androidx.test.ext.junit.runners.AndroidJUnit4; import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*; import java.util.concurrent.*; import org.junit.*; import org.junit.runner.RunWith;
@RunWith(AndroidJUnit4.class)
public class FileSaveTest {
  ActivityScenario<MainActivity> sc;
  String js(String code) throws Exception { CompletableFuture<String> f=new CompletableFuture<>(); sc.onActivity(a->a.getBridge().getWebView().evaluateJavascript(code,f::complete)); return f.get(20,TimeUnit.SECONDS); }
  String wait(String code,String want,int s) throws Exception { String r=null; for(int i=0;i<s;i++){ r=js(code); if(r!=null&&r.contains(want))return r; Thread.sleep(1000);} return r; }
  byte[] read(String name) throws Exception { ContentResolver cr=InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
    try(Cursor c=cr.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,new String[]{"_id","relative_path","mime_type","is_pending"},"_display_name=?",new String[]{name},null)){ assertTrue("no está "+name,c.moveToFirst()); Log.i("FSTEST",name+" "+c.getString(1)+" "+c.getString(2)+" pend="+c.getInt(3)); assertEquals("Download/",c.getString(1)); assertEquals(0,c.getInt(3));
      try(InputStream in=cr.openInputStream(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI,c.getLong(0)))){ ByteArrayOutputStream o=new ByteArrayOutputStream(); byte[] b=new byte[65536]; int n; while((n=in.read(b))>0)o.write(b,0,n); return o.toByteArray(); } } }
  @Test public void guarda() throws Exception {
    sc=ActivityScenario.launch(MainActivity.class);
    assertEquals("true",wait("!!(window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.FileSave)&&location.host==='adrian-ramati.github.io'&&typeof XLSX!=='undefined'&&document.readyState==='complete'&&typeof navHome==='function'&&typeof hcAutoSync==='function'","true",90));
    // el botón antiguo (blob:) no descarga nada: aquí se carga el código nuevo sobre la web publicada
    js("window.R='';skipLogin();fetch('https://raw.githubusercontent.com/Adrian-Ramati/gymtracker/descargas-historial/js/body.js').then(r=>r.text()).then(t=>{const s=document.createElement('script');s.textContent=t.slice(t.indexOf('// Guarda un archivo.'),t.indexOf('function triggerImportJSON'))+t.slice(t.indexOf('function exportXLSX(){'),t.indexOf('// ═══ QUICK START'));document.head.appendChild(s);"
      +"db.sessions=Array.from({length:1500},(_,i)=>({id:i,date:'2026-12-30',name:'Día ñ',exercises:[{name:'Press banca',muscle:'Pectoral',notes:'á€😀',sets:[{kg:80,reps:8,rpe:8,done:true},{kg:80,reps:8,rpe:8,done:true}]}]}));"
      +"return exportXLSX().then(a=>exportJSON().then(b=>exportJSON().then(c=>{window.LEN=new Blob([JSON.stringify({profile,db},null,2)]).size;R='ok '+a+b+c+' '+document.getElementById('toast').textContent}))) }).catch(e=>{R='err '+e});0");
    String r=wait("R+''","ok ",60); Log.i("FSTEST","R="+r+" len="+js("LEN")); assertTrue(r,r!=null&&r.contains("ok truetruetrue"));
    String x=js("`GymTracker_${profile}_${todayStr()}.xlsx`").replace("\"",""), j=js("`GymTracker_${profile}_backup_${todayStr()}`").replace("\"","");
    byte[] xb=read(x), jb=read(j+".json"), j2=read(j+" (1).json"); Log.i("FSTEST","xlsx="+xb.length+" json="+jb.length+" json2="+j2.length);
    assertEquals('P',xb[0]); assertEquals('K',xb[1]);
    org.json.JSONObject o=new org.json.JSONObject(new String(jb,"UTF-8")); assertEquals(1500,o.getJSONObject("db").getJSONArray("sessions").length()); assertTrue(new String(jb,"UTF-8").contains("á€😀"));
  }
}
