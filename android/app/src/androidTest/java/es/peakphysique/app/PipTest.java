package es.peakphysique.app;
import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.graphics.Rect; import android.util.Log;
import androidx.test.ext.junit.runners.AndroidJUnit4; import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.*; import androidx.test.uiautomator.*;
import java.util.concurrent.*; import java.util.regex.Pattern; import org.junit.*; import org.junit.runner.RunWith;
@RunWith(AndroidJUnit4.class)
public class PipTest {
  Instrumentation in=InstrumentationRegistry.getInstrumentation(); UiDevice d=UiDevice.getInstance(in); MainActivity a;
  void log(String s){Log.i("PIPTEST",s);}
  String js(String c) throws Exception{CompletableFuture<String> f=new CompletableFuture<>();in.runOnMainSync(()->a.getBridge().getWebView().evaluateJavascript(c,f::complete));return f.get(20,TimeUnit.SECONDS);}
  void shot(String n) throws Exception{d.executeShellCommand("screencap -p /data/local/tmp/"+n+".png");}
  void launch() throws Exception{Context c=in.getTargetContext();Intent i=c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);c.startActivity(i);Thread.sleep(3000);
    in.runOnMainSync(()->{for(Activity x:ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED))if(x instanceof MainActivity)a=(MainActivity)x;});}
  boolean pip(){return a.isInPictureInPictureMode();}
  Rect win() throws Exception{String o=d.executeShellCommand("dumpsys activity activities");java.util.regex.Matcher m=Pattern.compile("(?s)mWindowingMode=pinned|windowingMode=pinned|mode=pinned").matcher(o);int[] l=new int[2];Rect r=new Rect();in.runOnMainSync(()->{android.view.View v=a.getWindow().getDecorView();v.getLocationOnScreen(l);r.set(l[0],l[1],l[0]+v.getWidth(),l[1]+v.getHeight());});return r;}
  boolean tap(String desc,String n) throws Exception{for(int k=0;k<3;k++){Rect r=win();d.click(r.centerX(),r.centerY());Thread.sleep(700);if(n!=null)shot(n+(k>0?"_"+k:""));UiObject2 o=d.wait(Until.findObject(By.desc(desc)),1500);if(o!=null){try{o.click();Thread.sleep(1800);return true;}catch(StaleObjectException e){}}
      StringBuilder b=new StringBuilder();for(UiObject2 q:d.findObjects(By.pkg("com.android.systemui").clickable(true)))b.append(q.getResourceName()).append("/").append(q.getContentDescription()).append(" ");log("intento "+k+" win="+r+" pip="+pip()+" veo: "+b);Thread.sleep(5000);}log("no encuentro "+desc);return false;}
  String end() throws Exception{return js("restEndTs===null?'null':String(restEndTs)").replace("\"","");}
  String alog() throws Exception{js("window.LG='?';Capacitor.Plugins.RestAlarm.info().then(i=>LG=i.log);0");Thread.sleep(800);return js("LG");}
  @Test public void ventana() throws Exception{
    launch();String r=null;for(int i=0;i<60;i++){r=js("document.readyState==='complete'&&typeof pipSync==='function'&&typeof navHome==='function'&&!!restPip()");if("true".equals(r))break;Thread.sleep(1000);}assertEquals("true",r);
    js("skipLogin();0");Thread.sleep(3000);
    js("const S=(kg,reps)=>({kg,reps,rpe:null,done:false});startSess('Torso',[{name:'Press inclinado en máquina',muscle:'Pectoral',notes:'',sets:[S(80,8),S(80,8),S(80,8),S(80,8)]},{name:'Remo en polea baja',muscle:'Espalda',notes:'',sets:[S(60,10),S(60,10),S(60,10)]}],90);0");Thread.sleep(1000);
    js("toggleDone(0,0);document.querySelector('.content').scrollTop=300;0");Thread.sleep(1000);String sc=js("document.querySelector('.content').scrollTop+'|'+innerWidth+'x'+innerHeight");log("antes "+sc+" info="+js("1"));
    js("window.RR='?';RestAlarm_=Capacitor.Plugins.RestAlarm;RestAlarm_.schedule({at:restEndTs,warn:20}).then(r=>RR='ok '+JSON.stringify(r),e=>RR='ERROR '+(e.message||e));0");Thread.sleep(1000);log("alarma nativa: "+js("RR")+" armada="+js("restNativeArmed"));d.pressHome();Thread.sleep(600);shot("0_entrando");Thread.sleep(4500);log("sdk="+android.os.Build.VERSION.SDK_INT+" pip="+pip()+" win="+win()+" oculto="+js("document.hidden"));assertTrue("no entra en ventana",pip());shot("1_descanso");
    String e0=end();assertTrue(tap("Añadir 30 s","2_botones"));log("+30: "+e0+" -> "+end());assertEquals(Long.parseLong(e0)+30000,Long.parseLong(end()));
    Thread.sleep(4500);assertTrue(tap("Saltar descanso",null));Thread.sleep(4500);log("tras saltar rest="+end());assertEquals("null",end());shot("3_serie");
    assertTrue(tap("Serie hecha","4_boton_serie"));log("hechas="+js("activeSess.exercises[0].sets.filter(s=>s.done).length"));assertEquals("2",js("activeSess.exercises[0].sets.filter(s=>s.done).length"));
    Thread.sleep(4500);js("restAdd(-Math.round((restEndTs-Date.now())/1000)+16);0");Thread.sleep(2500);shot("5_ambar");for(int i=0;i<40&&!"null".equals(end());i++)Thread.sleep(500);Thread.sleep(1500);shot("6_a_por_ella");log("registro alarma: "+alog());Thread.sleep(6500);shot("7_serie3");
    launch();Thread.sleep(1500);log("vuelta pip="+pip()+" "+js("document.querySelector('.content').scrollTop+'|'+innerWidth+'x'+innerHeight")+" rir="+js("document.getElementById('rir-ask').classList.contains('on')?document.getElementById('rir-ask-ex').textContent:''"));shot("8_vuelta");
    assertFalse(pip());assertEquals(sc.replaceAll(".*\\|",""),js("document.querySelector('.content').scrollTop+'|'+innerWidth+'x'+innerHeight").replaceAll(".*\\|",""));assertTrue(js("document.getElementById('rir-ask').classList.contains('on')").equals("true"));
    js("chooseRir(2);toggleDone(0,2);0");Thread.sleep(1000);d.pressHome();Thread.sleep(3500);assertTrue(pip());
    js("restAdd(-Math.round((restEndTs-Date.now())/1000)+28);0");Thread.sleep(800);d.sleep();Thread.sleep(31000);d.wakeUp();Thread.sleep(800);d.executeShellCommand("wm dismiss-keyguard");Thread.sleep(2500);log("pantalla apagada: "+alog()+" pip="+pip());shot("8b_tras_bloqueo");
    js("startRest(90);0");Thread.sleep(1500);Rect w=win();d.click(w.centerX(),w.centerY());UiObject2 x=d.wait(Until.findObject(By.res("com.android.systemui","dismiss")),3000);if(x==null){d.click(w.centerX(),w.centerY());x=d.wait(Until.findObject(By.res("com.android.systemui","dismiss")),3000);}
    log("boton cerrar="+(x!=null));if(x!=null){x.click();Thread.sleep(2500);shot("9_cerrada");log("cerrada pip="+pip()+" destruida="+a.isDestroyed()+" servicio="+d.executeShellCommand("dumpsys activity services es.peakphysique.app/.RestTimerService").contains("isForeground=true"));
      launch();log("reabrir destruida="+a.isDestroyed()+" sesion="+js("typeof activeSess!=='undefined'&&activeSess?activeSess.exercises[0].sets.filter(s=>s.done).length:'sin sesion'")+" descanso="+end());shot("10_reabierta");}
    js("if(activeSess){clearInterval(timerIv);activeSess=null;clearActiveStash();stopRest();hideRirAsk();navHome();}0");Thread.sleep(800);if(!a.isDestroyed()){d.pressHome();Thread.sleep(2500);log("sin entreno pip="+pip());assertFalse("no debe salir sin entreno",pip());}
    log("FIN OK");
  }
}
