// desbloqueo.js — Estancamientos (detectar, proponer un cambio, probarlo y juzgarlo) y sustitutos de un ejercicio.
// El cálculo vive en js/core.js (perfHistory, stallCheck, stallProposals, stepEval, substitutes). Aquí, la interfaz y qué hace
// cada cambio en la sesión. Se guarda en db.profile.stall[ejercicio] = {step:{id,from,base,range?,undo?}, tried:[{id,from,to,ok}], until}
// y viaja a Supabase con los demás ajustes. Un solo cambio a la vez por ejercicio: si no, no se sabe cuál ha funcionado.
let stallCache=null;
const stallKey=n=>normExName(n);
function stallSaved(name){return db.profile?.stall?.[stallKey(name)]||{};}
function stallStore(name,o){db.profile=db.profile||{};db.profile.stall=db.profile.stall||{};if(o)db.profile.stall[stallKey(name)]=o;else delete db.profile.stall[stallKey(name)];saveDB();}

// Estado de todos los ejercicios en uso (última vez hace ≤ 21 días). Se recalcula al cambiar el historial.
function stallAll(){
  if(stallCache&&stallCache.day===todayStr())return stallCache.map;
  const end=todayStr(),map=new Map();
  (db.sessions||[]).forEach(s=>{if(s.date>=addDays(end,-PPCore.STALL.fresh))(s.exercises||[]).forEach(e=>{const k=stallKey(e.name);if(!map.has(k))map.set(k,{name:e.name,muscle:e.muscle});});});
  map.forEach(x=>{x.hist=PPCore.perfHistory(db.sessions,db.profile,x.name,end).h;x.check=PPCore.stallCheck(x.hist,end);x.kind=PPCore.exKind(x);});
  const judged=[...map.values()].filter(x=>['ok','flat','down'].includes(x.check.st)),down=judged.filter(x=>x.check.st==='down').length;
  map.forEach((x,k)=>{
    const S=db.profile?.stall?.[k]||{};let step=S.step||null,ev=step?PPCore.stepEval(x.hist,step):null;
    if(step&&!ev.n&&daysBetween(step.from,end)>45){step=null;ev=null;} // se dejó a medias hace mucho
    x.tried=(S.tried||[]).filter(t=>daysBetween(t.to,end)<=180);
    if(step&&(ev.st==='fail'||ev.st==='worn')){x.tried=[...x.tried,{id:step.id,from:step.from,to:end,ok:ev.st==='worn'}];x.ended={...step,...ev};step=null;}
    x.step=step;x.ev=step?ev:null;
    const bad=x.check.st==='flat'||x.check.st==='down';
    x.mode=step?ev.st:bad||(x.ended&&x.ended.st==='fail')?(S.until&&S.until>=end?'snooze':'stalled'):null;
    if(x.mode){
      x.M=PPCore.stallMetrics({hi:parseRepRange(ALL_EX.find(e=>stallKey(e.name)===k)?.reps)?.hi,hist:x.hist,check:x.check,sessions:db.sessions,profile:db.profile,biometrics:db.biometrics||[],end,muscle:x.muscle,kind:x.kind,down,active:judged.length});
      x.props=PPCore.stallProposals(x.M,{muscle:x.muscle,kind:x.kind,tried:x.tried});
    }
  });
  stallCache={day:end,map};return map;
}
function stallInfo(name){return stallAll().get(stallKey(name))||null;}

// ═══ QUÉ HACE CADA CAMBIO EN LA SESIÓN ═══
function stepOf(name){const s=stallInfo(name);return s?.step||null;}
const stepLightDone=(name,step)=>(db.sessions||[]).some(s=>s.date>=step.from&&(s.exercises||[]).some(e=>e.step==='deload'&&stallKey(e.name)===stallKey(name)));
// Al empezar (o al aplicarlo a media sesión): marca el ejercicio con el cambio y ajusta sus series
function stepOnStart(ex){
  const st=stepOf(ex.name);if(!st||ex.adj)return; // si hoy ese músculo llega tocado, manda el check-in
  if(st.id==='deload'){if(stepLightDone(ex.name,st))return;ex.sets=ex.sets.slice(0,Math.max(1,Math.ceil(ex.sets.length/2)));}
  else if(st.id==='vol_up')ex.sets.push(newSet());
  else if(st.id==='vol_down'&&ex.sets.length>1)ex.sets.pop();
  else if(st.id==='cluster'||st.id==='partials')ex.sets[ex.sets.length-1].type=st.id;
  ex.step=st.id;
}
function stepRest(ex,r){return Math.min(300,Math.max(r+45,PPCore.REST_TARGET[PPCore.exKind(ex)][0]+15));}
function stepRange(name){const st=stepOf(name);return st?.id==='reps'&&st.range?{lo:st.range[0],hi:st.range[1]}:null;}
const roundKg=kg=>{const s=kg>=20?2.5:1.25;return Math.round(kg/s)*s;};
// Primer día con el rango nuevo: peso para hacer el mínimo del rango +1 dejando 2 en reserva, a partir de tu nivel actual
function stepRangeStart(name,last){
  const r=stepRange(name);if(!r||last?.step==='reps')return null;
  const x=stallInfo(name),e1=x?.step?.base,reps=Math.min(r.hi,r.lo+1),pct=PPCore.RTS_PCT[Math.min(14,reps+2)];
  if(!e1||!pct||!(last.sets||[]).some(s=>s.kg>0))return null;
  const kg=roundKg(e1*pct/100);
  return{action:'weight',kg,reps,msg:`Rango nuevo ${r.lo}–${r.hi}: ${kg} kg × ${reps}`};
}
function stepDeloadKg(name){const ws=(getLastEx(name)?.sets||[]).filter(s=>s.kg>0&&!isWarm(s));return ws.length?Math.round(Math.max(...ws.map(s=>s.kg))*.9*2)/2:null;}
const STEP_LIVE={load:'siguiente peso, aunque salgan menos repeticiones',effort_up:'acaba cada serie a RIR 1–2',effort_down:'deja 1–2 en reserva; el fallo, solo en la última',rest:'descanso más largo',order:'antes en la sesión',vol_up:'una serie más',vol_down:'una serie menos',
  partials:'última serie: 4–6 parciales en estiramiento al llegar al fallo',cluster:'última serie: 3–4 bloques de 3–4 reps con 20 s',deload:'hoy ligero: −10 % de peso, RIR 4'};
function stepLiveTxt(x){const s=x.step;return s.id==='reps'?`rango ${s.range[0]}–${s.range[1]}`:s.id==='deload'&&stepLightDone(x.name,s)?'descarga hecha: vuelve a tu peso':STEP_LIVE[s.id]||'';}

// Fila en la tarjeta del ejercicio durante el entrenamiento
function stallRowHtml(ex){
  if(!activeSess||activeSess.isTmplEdit||activeSess.editing)return '';
  let x=null;try{x=stallInfo(ex.name);}catch(e){console.warn('estancamiento',e);}
  if(!x||!x.mode||x.mode==='snooze')return '';
  const go=`data-n="${esc(ex.name)}" onclick="openStall(this.dataset.n)"`;
  if(x.mode==='run'){if(!ex.step&&x.step.id!=='deload')return '';return `<button class="stall-row run" ${go}><b>🧪 ${esc(PPCore.STEP_NAMES[x.step.id])} · ${Math.min(x.ev.n+1,x.ev.need)} de ${x.ev.need}</b><span>${esc(stepLiveTxt(x))}</span></button>`;}
  if(x.mode==='ok')return `<button class="stall-row ok" ${go}><b>✅ Vuelve a subir (+${PPCore.f1(x.ev.pct).replace('.',',')} %)</b><span>${esc(stepLiveTxt(x))}</span></button>`;
  return `<button class="stall-row" ${go}><b>${x.check.st==='down'?'📉 Retrocede':'⏸ Estancado'}${x.check.weeks?` · ${x.check.weeks} sem`:''}</b><span>Prueba: ${esc(x.props[0].name.toLowerCase())} ›</span></button>`;
}

// ═══ HOJA DE ESTANCAMIENTO ═══
let stallName=null,stallPick=0;
function openStall(name){stallName=name;stallPick=0;renderStall();document.getElementById('ov-stall').classList.add('on');const sc=document.querySelector('#ov-stall .mscroll');if(sc)sc.scrollTop=0;}
function closeStall(e){if(e&&e.target!==document.getElementById('ov-stall'))return;document.getElementById('ov-stall').classList.remove('on');stallName=null;}
function stallSpark(h){
  const v=h.slice(-14).map(x=>x.v);if(v.length<2)return '';
  const mn=Math.min(...v),mx=Math.max(...v),r=mx-mn,W=300,H=54,P=v.map((y,i)=>[6+i*(W-12)/(v.length-1),r?H-7-(y-mn)/r*(H-14):H/2]);
  return `<svg class="st-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rendimiento de las últimas ${v.length} sesiones"><polyline points="${P.map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#c084fc" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${P.map(p=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" fill="#e9d5ff"/>`).join('')}</svg>`;
}
function stallChecks(x){
  const M=x.M,pc=v=>Math.round(v*100),f=v=>PPCore.f1(v).replace('.',','),row=(l,v,bad)=>`<div class="st-chk"><span>${l}</span><b class="${v==null?'na':bad?'bad':'ok'}">${v??'sin datos'}</b></div>`,m=PPCore.normMuscle(x.muscle);
  return row('Readiness al entrenarlo',M.rd==null?null:pc(M.rd)+'/100',M.rd<.5)
    +row(`Recuperación de ${esc(m)} al llegar`,M.rec==null?null:Math.round(M.rec)+' %',M.rec<65)
    +row('Esfuerzo medio',M.rir==null?null:'RIR '+f(M.rir),M.rir>=Math.max(3,(M.rirPlan??0)+1)||M.fail>=.6)
    +row('Descanso entre series',M.rest==null?null:fmtRest(Math.round(M.rest)),M.rest<M.restLo)
    +row(`Series/semana de ${esc(m)}`,M.lm?`${f(M.vol)} <small>(${M.lm.mev}–${M.lm.mrv})</small>`:f(M.vol),!!M.lm&&(M.vol<M.lm.mev||M.vol>M.lm.mrv))
    +row('Series previas del músculo ese día',f(M.prior||0),M.prior>=3)
    +(M.active>=4?row('Otros ejercicios que también bajan',`${M.down} de ${M.active}`,M.systemic>=.4):'');
}
function renderStall(){
  const b=document.getElementById('stall-body');if(!b||!stallName)return;
  const x=stallInfo(stallName);document.getElementById('stall-title').textContent=stallName;
  if(!x||!x.mode){b.innerHTML='<div class="empty">Este ejercicio no está estancado.</div>';return;}
  const c=x.check,f=v=>PPCore.f1(v).replace('.',','),dn=esc(x.name);
  let h=stallSpark(x.hist.filter(q=>!q.light));
  h+=`<div class="st-sum">${c.pct==null?'':Math.abs(c.pct)<.05?`Sin cambios en ${c.n} sesiones. `:`${c.pct<0?'Baja':'Sube solo'} un <b>${f(Math.abs(c.pct))} %</b> al mes en ${c.n} sesiones. `}${c.bestDate?`Tu mejor marca es del ${fmtDate(c.bestDate)}.`:''}</div>`;
  if(x.step){
    const s=x.step,ev=x.ev;
    h+=`<div class="st-prop ${ev.st}"><small>${ev.st==='ok'?'Está funcionando':`En prueba · ${ev.n} de ${ev.need} sesiones`}</small><b>${esc(PPCore.STEP_NAMES[s.id])}</b><p>${esc(stepLiveTxt(x))}${ev.pct!=null&&ev.n?` · de momento ${ev.pct>=0?'+':'−'}${f(Math.abs(ev.pct))} %`:''}</p></div>
      <div class="st-btns"><button data-n="${dn}" onclick="stallStop(this.dataset.n,${ev.st==='ok'})">${ev.st==='ok'?'Dar por resuelto':s.undo?'Dejarlo y deshacer':'Dejar de probarlo'}</button></div>`;
  }else{
    if(x.ended)h+=`<div class="st-note">${x.ended.st==='worn'?`«${esc(PPCore.STEP_NAMES[x.ended.id])}» funcionó, pero se ha vuelto a parar.`:`«${esc(PPCore.STEP_NAMES[x.ended.id])}» no ha servido (${x.ended.pct>=0?'+':'−'}${f(Math.abs(x.ended.pct||0))} %). Toca probar otra cosa.`}</div>`;
    const P=x.props,p=P[stallPick%P.length];
    h+=`<div class="st-prop"><small>${stallPick?`Opción ${stallPick%P.length+1} de ${P.length}`:p.cause?'Causa más probable':'Siguiente cambio'}</small><b>${esc(p.name)}</b><p>${esc(p.why)}</p><p class="how">${esc(p.how)}</p>${p.systemic?`<p class="how">Como te pasa en varios, valora mejor una semana de descarga completa (Perfil → Mesociclo).</p>`:''}</div>
      <div class="st-btns"><button class="go" data-n="${dn}" onclick="stallApply(this.dataset.n,'${p.id}')">${p.id==='swap'?'Ver alternativas':'Probarlo'}</button>${P.length>1?`<button onclick="stallPick++;renderStall()">Otra opción</button>`:''}<button data-n="${dn}" onclick="stallSnooze(this.dataset.n)">Ahora no</button></div>`;
  }
  h+=`<div class="exv-sec st-h">Qué he mirado <small>(últimas 3 sesiones)</small></div>${stallChecks(x)}`;
  if(x.tried.length)h+=`<div class="exv-sec">Ya probado</div>${x.tried.map(t=>`<div class="st-chk"><span>${esc(PPCore.STEP_NAMES[t.id]||t.id)} <small>${fmtDate(t.from)}</small></span><b class="${t.ok?'ok':'bad'}">${t.ok?'funcionó':'sin efecto'}</b></div>`).join('')}`;
  h+='<div class="st-foot">Un cambio cada vez, y se juzga a las 3–4 sesiones. Ninguna técnica avanzada ha demostrado ser claramente mejor que las series normales: por eso van después de corregir cansancio, esfuerzo, descanso, volumen y orden.</div>';
  b.innerHTML=h;
}
// Sube el ejercicio por delante del primero que comparte músculo con él (o al principio, si ninguno). Devuelve de dónde venía.
function moveEarlier(exs,i){
  let j=exs.slice(0,i).findIndex(e=>PPCore.sharesMuscle(db.profile,e,exs[i]));if(j<0)j=0;
  if(j>=i)return false;
  const[m]=exs.splice(i,1);exs.splice(j,0,m);return true;
}
const exIdx=(exs,name)=>(exs||[]).findIndex(e=>stallKey(e.name)===stallKey(name));
function stallApply(name,id){
  const x=stallInfo(name);if(!x)return;
  if(id==='swap'){openSubs(null,{name:x.name,muscle:x.muscle});return;}
  const p=x.props?.find(q=>q.id===id);if(!p)return;
  const ai=activeSess&&!activeSess.isTmplEdit&&!activeSess.editing?exIdx(activeSess.exercises,name):-1,live=ai>=0&&!workDone(activeSess.exercises[ai]);
  const h=x.hist.filter(q=>!q.light).slice(-3).map(q=>q.v),today=todayStr();
  const step={id,from:x.hist.some(q=>q.d===today)?addDays(today,1):today,base:h.length?Math.round(h.reduce((a,b)=>a+b,0)/h.length*10)/10:null};
  if(p.range)step.range=p.range;
  if(id==='order'){
    step.undo=[];
    (db.templates||[]).forEach(t=>{const i=exIdx(t.exercises,name);if(i>0&&moveEarlier(t.exercises,i))step.undo.push([t.id,i]);});
  }
  stallStore(name,{tried:x.tried,step});
  if(live){
    collectInputs();const ex=activeSess.exercises[ai],ramp=ex.sets.filter(isWarm);
    ex.sets=ex.sets.filter(s=>!isWarm(s));stepOnStart(ex);ex.sets.unshift(...ramp);
    if(id==='order')moveEarlier(activeSess.exercises,ai);
  }
  closeStall();
  if(activeSess)renderSessExs();else renderCurrentStall();
  toast(live?`${PPCore.STEP_NAMES[id]}: aplicado`:`${PPCore.STEP_NAMES[id]}: desde la próxima sesión`);
}
function stallStop(name,ok){
  const x=stallInfo(name),s=x?.step;if(!s)return;
  if(!ok&&s.undo)s.undo.forEach(([tid,i])=>{const t=(db.templates||[]).find(q=>q.id===tid),k=exIdx(t?.exercises,name);if(k>=0){const[m]=t.exercises.splice(k,1);t.exercises.splice(i,0,m);}});
  const tried=ok?[...x.tried,{id:s.id,from:s.from,to:todayStr(),ok:true}]:x.tried;
  stallStore(name,tried.length?{tried}:null);
  if(activeSess&&!activeSess.isTmplEdit){const e=activeSess.exercises[exIdx(activeSess.exercises,name)];if(e&&!workDone(e)){delete e.step;e.sets.forEach(q=>{if(q.type==='cluster'||q.type==='partials')delete q.type;});}renderSessExs();}
  closeStall();renderCurrentStall();toast(ok?'Resuelto 💪':'Cambio retirado');
}
function stallSnooze(name){const x=stallInfo(name);if(!x)return;stallStore(name,{tried:x.tried,until:addDays(todayStr(),14)});closeStall();if(activeSess)renderSessExs();renderCurrentStall();toast('No te lo recuerdo en 2 semanas');}
function renderCurrentStall(){if(curScr()==='hyper')renderHyperScr();else if(curScr()==='home')renderHome();}
// Tarjeta en la pantalla del Índice
function stallCardHtml(){
  const L=[...stallAll().values()].filter(x=>x.mode),ord={stalled:0,run:1,ok:2,snooze:3};
  L.sort((a,b)=>ord[a.mode]-ord[b.mode]||(a.check.pct??0)-(b.check.pct??0));
  const rows=L.map(x=>{
    const[t,c]=x.mode==='run'?[`🧪 ${PPCore.STEP_NAMES[x.step.id]} · ${x.ev.n}/${x.ev.need}`,'var(--blue)']:x.mode==='ok'?[`✅ ${PPCore.STEP_NAMES[x.step.id]} funciona`,'var(--green)']:x.mode==='snooze'?['Pospuesto','var(--t3)']:[`${x.check.st==='down'?'Retrocede':'Estancado'} · prueba: ${x.props[0].name.toLowerCase()}`,x.check.st==='down'?'var(--red)':'var(--amber)'];
    return `<button class="st-li" data-n="${esc(x.name)}" onclick="openStall(this.dataset.n)"><span>${esc(x.name)}<small style="color:${c}">${esc(t)}</small></span><i>›</i></button>`;}).join('');
  return `<div class="card" id="stall-card"><div class="card-title">Estancamientos <span>tendencia de 8 semanas</span></div>${rows||'<div class="hs-empty">Ningún ejercicio estancado. Hacen falta 5 sesiones en 4 semanas para juzgarlo.</div>'}</div>`;
}

// ═══ SUSTITUTOS ═══
// ei = ejercicio de la sesión (máquina ocupada: solo hoy) · swap = {name,muscle}: cambio en las rutinas por estancamiento
let subsCtx=null;
function openSubs(ei,swap){
  const ex=swap||activeSess?.exercises?.[ei];if(!ex)return;
  const cat=ALL_EX.find(e=>normExName(e.name)===normExName(ex.name)),inS=(activeSess?.exercises||[]).map(e=>e.name);
  const list=PPCore.substitutes({catalog:ALL_EX,ex:{name:ex.name,muscle:ex.muscle||cat?.muscle,equipment:cat?.equipment},profile:db.profile,sessions:db.sessions,mode:swap?'swap':'busy',
    exclude:swap?[...inS,...(db.templates||[]).flatMap(t=>(t.exercises||[]).map(e=>e.name))]:inS});
  subsCtx={ei,swap,name:ex.name,list};
  document.getElementById('subs-title').textContent=swap?'Cambiar de ejercicio':'Máquina ocupada';
  const later=!swap&&ei<activeSess.exercises.length-1?`<button class="st-li later" onclick="subsLater()"><span>⏭ Dejarlo para después<small>Pasa al siguiente ejercicio y vuelve luego a este</small></span><i>›</i></button>`:'';
  document.getElementById('subs-body').innerHTML=`<div class="st-sum">${swap?`En lugar de <b>${esc(ex.name)}</b>, en todas tus rutinas:`:`En lugar de <b>${esc(ex.name)}</b>, solo hoy:`}</div>${later}`
    +(list.length?list.map((s,i)=>`<button class="sub-li" onclick="subsPick(${i})">${thumbHtml(s.name,'exthumb sm').replace(/onclick="[^"]*"/,'')}<span><b>${esc(s.name)}</b><small>${esc(s.why.join(' · '))}</small>${s.last?.kg?`<small class="l">Última vez: ${s.last.kg} kg × ${s.last.reps??'–'} <i>${fmtDate(s.last.date)}</i></small>`:''}</span></button>`).join(''):'<div class="empty">No hay otro ejercicio de este músculo en la biblioteca.</div>')
    +(swap?'':`<button class="st-li" onclick="closeSubs();ctxReplace(${ei})"><span>Buscar en toda la biblioteca</span><i>›</i></button>`);
  closeStall();document.getElementById('ov-subs').classList.add('on');
}
function closeSubs(e){if(e&&e.target!==document.getElementById('ov-subs'))return;document.getElementById('ov-subs').classList.remove('on');subsCtx=null;}
function subsLater(){
  const i=subsCtx?.ei;if(i==null)return;closeSubs();collectInputs();
  const exs=activeSess.exercises,pi=ssPartner(i),j=exs.findIndex((e,k)=>k>i&&k!==pi&&workLeft(e));
  const[m]=exs.splice(i,1);exs.splice(j<0?exs.length:j,0,m);
  renderSessExs();toast('Lo dejas para después');
}
// Solo hoy: si ya habías hecho series en la máquina, se quedan con su ejercicio y el sustituto coge las que faltan
function subInSession(ei,s){
  const exs=activeSess.exercises,ex=exs[ei],did=workDone(ex)>0;
  const nx={name:s.name,muscle:s.muscle,notes:'',subFor:ex.subFor||ex.name,sets:Array.from({length:Math.max(1,workLeft(ex))},newSet)};
  ['adj','optional','ss'].forEach(k=>{if(ex[k]!=null)nx[k]=ex[k];});
  if(nx.ss)nx.sets.forEach(q=>{q.type='superset';});
  if(did){delete ex.ss;ex.sets=ex.sets.filter(q=>q.done);exs.splice(ei+1,0,nx);}else exs[ei]=addRamp(nx);
}
function subsPick(i){
  const c=subsCtx,s=c?.list[i];if(!s)return;closeSubs();
  if(!c.swap){collectInputs();hideRirAsk();subInSession(c.ei,s);prefetchGifs([s.name]);renderSessExs();toast('Hoy: '+s.name);return;}
  const x=stallInfo(c.name),today=todayStr();
  (db.templates||[]).forEach(t=>(t.exercises||[]).forEach(e=>{if(stallKey(e.name)===stallKey(c.name)){e.name=s.name;e.muscle=s.muscle;}}));
  stallStore(c.name,{tried:[...(x?.tried||[]),{id:'swap',from:today,to:today,ok:true}],until:addDays(today,60)});
  const ai=activeSess&&!activeSess.isTmplEdit&&!activeSess.editing?exIdx(activeSess.exercises,c.name):-1;
  if(ai>=0&&!workDone(activeSess.exercises[ai])){collectInputs();subInSession(ai,s);delete activeSess.exercises[ai].subFor;renderSessExs();}
  renderCurrentStall();toast(`${s.name} sustituye a ${c.name} en tus rutinas`);
}
