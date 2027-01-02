// ventana.js — Ventana flotante al minimizar la app en pleno entreno (imagen en imagen de Android).
// Aquí se decide QUÉ enseña (ejercicio, serie que toca, fin del descanso) y qué hace cada botón; la ventana la pinta
// el plugin nativo RestPipPlugin.java. En el navegador o con un APK antiguo no hace nada.
function restPip(){try{return window.Capacitor?.isNativePlatform?.()?(window.Capacitor.Plugins?.RestPip||null):null;}catch(e){return null;}}

// La serie que toca: la que está a medias (lado B) → pareja de la superserie → siguiente del mismo ejercicio →
// siguiente ejercicio sin acabar (los opcionales, al final). null = no queda ninguna.
function pipNext(){
  const exs=activeSess?.exercises||[],open=i=>exs[i]?exs[i].sets.findIndex(s=>!s.done):-1,at=i=>({ei:i,si:open(i)});
  for(let i=0;i<exs.length;i++){const si=exs[i].sets.findIndex(s=>s.half&&!s.done);if(si>=0)return{ei:i,si};}
  let last=-1,t=0;exs.forEach((e,i)=>e.sets.forEach(s=>{if(s.done&&s.doneAt>t){t=s.doneAt;last=i;}}));
  if(last>=0){
    // Superserie: el que lleve menos series; empatados (vuelta cerrada), el primero de la pareja
    const p=ssPartner(last);
    if(p>=0&&open(p)>=0){const d=workDone(exs[p])-workDone(exs[last]);if(open(last)<0||d<0||(!d&&p<last))return at(p);}
    if(open(last)>=0)return at(last);
  }
  const order=exs.map((_,k)=>(last+1+k)%exs.length).filter(i=>open(i)>=0),i=order.find(k=>!exs[k].optional)??order[0];
  return i==null?null:at(i);
}
// Lo que se guardaría con ✓: lo ya escrito en la fila o, si está vacía, el objetivo
function pipVals(n){
  const ex=activeSess.exercises[n.ei],s=ex.sets[n.si],tg=setTarget(ex,n.si);
  return{kg:s.kg??tg?.kg??null,reps:s.reps??tg?.reps??null};
}
function pipState(){
  if(!activeSess||activeSess.isTmplEdit||activeSess.editing)return{active:false};
  const end=restEndTs??0,n=pipNext();
  if(!n)return{active:true,ex:activeSess.name||'Entrenamiento',big:activeSess.exercises.length?'Hecho':'En marcha',sub:activeSess.exercises.length?'Ábrela para finalizar':'Ábrela para añadir ejercicios',next:'Última serie hecha',end,done:false};
  const ex=activeSess.exercises[n.ei],s=ex.sets[n.si],warm=isWarm(s),v=pipVals(n),num=x=>String(x).replace('.',',');
  const load=v.kg&&v.reps?`${num(v.kg)} kg × ${v.reps}`:v.reps?`${v.reps} reps`:v.kg?`${num(v.kg)} kg`:'';
  const same=ex.sets.filter(x=>isWarm(x)===warm),serie=`${warm?'calentamiento':'serie'} ${same.indexOf(s)+1} de ${same.length}`,Serie=serie[0].toUpperCase()+serie.slice(1);
  const side=ex.split&&canSplit(ex)?(s.half?' · lado B':' · lado A'):'',rir=warm?null:mesoNow(activeSess.date)?.rir;
  const started=s.half||ex.sets.some(x=>x.done)||!activeSess.exercises.some(e=>e.sets.some(x=>x.done));
  return{active:true,ex:(end&&!started?'Ahora: ':'')+ex.name,big:load||Serie,sub:load?Serie+(side||(rir!=null?` · RIR ${rir}`:'')):'Ábrela para apuntarla',
    next:`Luego ${serie}${side||(load?' · '+load:'')}`,end,done:!!v.reps};
}
// Se llama cada vez que cambia el entreno o el descanso; solo cruza al lado nativo si algo ha cambiado
let pipSent='',pipT=null,pipIn=false,pipPend=[];
function pipSync(){
  if(!restPip()||pipT)return;
  pipT=setTimeout(()=>{pipT=null;const P=restPip();if(!P)return;
    let st;try{st=pipState();}catch(e){console.warn('Ventana flotante:',e);st={active:false};}
    const j=JSON.stringify(st);if(j===pipSent)return;pipSent=j;
    P.update({...st,warn:REST_WARN_S*1000}).catch(e=>{pipSent='';console.warn('Ventana flotante:',e);});
  },60);
}
// ✓ de la ventana: la serie se guarda con lo que enseñaba; el RIR se pregunta al volver
function pipDone(){
  const n=activeSess?pipNext():null;if(!n)return;
  const v=pipVals(n);if(!v.reps)return;
  if(!document.getElementById(`kg_${n.ei}_${n.si}`))renderSessExs();
  const k=document.getElementById(`kg_${n.ei}_${n.si}`),r=document.getElementById(`rp_${n.ei}_${n.si}`);
  if(k&&k.value===''&&v.kg!=null)k.value=v.kg;if(r&&r.value==='')r.value=v.reps;
  const s=activeSess.exercises[n.ei].sets[n.si];
  // Si te fuiste con la pregunta del RIR abierta, esa serie también queda pendiente
  const q=rirTarget&&activeSess.exercises[rirTarget.ei]?.sets[rirTarget.si];if(q&&!pipPend.includes(q))pipPend.push(q);
  toggleDone(n.ei,n.si);
  if(s.done&&!isWarm(s)&&!hasRpe(s))pipPend.push(s);
}
// Series hechas desde la ventana que aún no tienen RIR: se preguntan de una en una
function pipAskRir(){
  pipPend=activeSess?pipPend.filter(s=>s.done&&!hasRpe(s)):[];
  if(!pipPend.length||pipIn)return;
  const s=pipPend[0],ei=activeSess.exercises.findIndex(e=>e.sets.includes(s));
  if(ei<0){pipPend.shift();pipAskRir();return;}
  askRir(ei,activeSess.exercises[ei].sets.indexOf(s));
}
function pipAction(a){
  if(!activeSess)return;
  if(a==='minus')restAdd(-30);else if(a==='plus')restAdd(30);else if(a==='skip')stopRest();else if(a==='done'&&restEndTs===null)pipDone();
}
function pipMode(on){
  pipIn=on;
  // En la ventana no se fuerza la pantalla encendida: estás usando otra app
  if(on){releaseWakeLock();return;}
  if(activeSess&&!document.hidden){acquireWakeLock();if(pipPend.length){if(curScr()!=='sess')resumeSession();pipAskRir();}}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!pipIn&&pipPend.length)pipMode(false);});
(()=>{const P=restPip();if(!P?.addListener)return;P.addListener('action',e=>pipAction(e?.a));P.addListener('mode',e=>pipMode(!!e?.pip));})();
