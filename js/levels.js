// levels.js — Niveles musculares: figura que crece por músculo, detalle, misión, racha, evolución y resumen al terminar.
// El cálculo de puntos y niveles está en core.js (PPCore.muscleLevels); el dibujo base, en figlv.js.

// ─── Figura que crece ──────────────────────────────────────────────
// Qué músculos de la app mueven cada zona del dibujo (frente 'f' y espalda 'b')
const LV_ZONE={
  f:{trapezius:['Trapecio'],deltoids:['Deltoides anterior','Deltoides lateral'],chest:['Pectoral'],biceps:['Bíceps'],forearm:['Antebrazo'],
     abs:['Abdomen'],obliques:['Abdomen'],quadriceps:['Cuádriceps'],adductors:['Aductores'],calves:['Gemelo/Sóleo']},
  b:{trapezius:['Trapecio'],deltoids:['Deltoides posterior','Deltoides lateral'],'upper-back':['Espalda'],triceps:['Tríceps'],forearm:['Antebrazo'],
     'lower-back':['Lumbar'],gluteal:['Glúteos'],hamstring:['Isquiosurales'],calves:['Gemelo/Sóleo']},
};
const LV_ARM=['Pectoral','Espalda','Deltoides lateral','Deltoides anterior','Bíceps','Tríceps'], LV_LEG=['Cuádriceps','Glúteos','Isquiosurales','Aductores'];
const lvAvg=(levels,ms)=>ms.reduce((a,m)=>a+((levels[m]||1)-1)/4,0)/ms.length; // 0 = nivel 1 · 1 = nivel 5

// Spline de placa fina: interpola el crecimiento de los puntos de control al resto del dibujo
const lvK=(dx,dy)=>{const r=dx*dx+dy*dy;return r?r*Math.log(r)/2:0;};
function lvSolve(P,V,smooth){
  const n=P.length,N=n+3,A=[];
  for(let i=0;i<N;i++){A.push(new Float64Array(N+2));}
  for(let i=0;i<n;i++){
    for(let j=0;j<n;j++)A[i][j]=lvK(P[i][0]-P[j][0],P[i][1]-P[j][1])+(i===j?smooth:0);
    A[i][n]=A[n][i]=1;A[i][n+1]=A[n+1][i]=P[i][0];A[i][n+2]=A[n+2][i]=P[i][1];
    A[i][N]=V[i][0];A[i][N+1]=V[i][1];
  }
  for(let c=0;c<N;c++){ // Gauss con pivote
    let p=c;for(let r=c+1;r<N;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;
    const t=A[c];A[c]=A[p];A[p]=t;
    const d=A[c][c]||1e-9;
    for(let r=c+1;r<N;r++){const f=A[r][c]/d;if(!f)continue;for(let k=c;k<N+2;k++)A[r][k]-=f*A[c][k];}
  }
  const X=Array.from({length:N},()=>[0,0]);
  for(let r=N-1;r>=0;r--)for(let s=0;s<2;s++){let v=A[r][N+s];for(let k=r+1;k<N;k++)v-=A[r][k]*X[k][s];X[r][s]=v/(A[r][r]||1e-9);}
  return X;
}
const lvCache=new Map();
function lvPaths(view,levels){
  const D=FIG_LV[view],Z=LV_ZONE[view];
  const t={};Object.entries(Z).forEach(([z,ms])=>t[z]=lvAvg(levels,ms));
  const axis={A:lvAvg(levels,LV_ARM),L:lvAvg(levels,LV_LEG),S:lvAvg(levels,LV_ARM)};
  const key=view+JSON.stringify([t,axis]);if(lvCache.has(key))return lvCache.get(key);
  const P=D.cp.map(c=>[c[0],c[1]]);
  const V=D.cp.map(([,,gx,gy,m,ax,a])=>{const zs=m.split('+'),k=zs.reduce((s,z)=>s+(t[z]||0),0)/zs.length;return [gx*k+(a?ax*axis[a]:0),gy*k];});
  const grows=V.some(v=>v[0]||v[1]);
  const W=grows?lvSolve(P,V,40):null,n=P.length;
  const warp=poly=>{let d='';for(let i=0;i<poly.length;i+=2){let x=poly[i]/10,y=poly[i+1]/10;
    if(W){let dx=W[n][0]+W[n+1][0]*x+W[n+2][0]*y,dy=W[n][1]+W[n+1][1]*x+W[n+2][1]*y;
      for(let j=0;j<n;j++){const u=lvK(x-P[j][0],y-P[j][1]);dx+=W[j][0]*u;dy+=W[j][1]*u;}
      x+=dx;y+=dy;}
    d+=(i?'L':'M')+Math.round(x*10)/10+' '+Math.round(y*10)/10;}
    return d+'Z';};
  const out={lines:D.lines.map(warp).join(''),reg:D.reg.map(([z,p])=>[z,warp(p)])};
  if(lvCache.size>40)lvCache.clear();
  lvCache.set(key,out);return out;
}
// levels: {músculo: 1..5}. Las zonas con músculo llevan la clase body-m y data-id como la figura clásica.
function lvFigureSvg(view,levels){
  const o=lvPaths(view,levels);
  const zones={};let rest='';
  o.reg.forEach(([z,d])=>{if(z)zones[z]=(zones[z]||'')+d;else rest+=d;});
  const m=Object.entries(zones).map(([z,d])=>`<path class="body-m" data-id="${view}-${z}" data-l="${(typeof BODY_LABELS!=='undefined'&&BODY_LABELS[z])||z}" d="${d}"/>`).join('');
  return `<svg class="lv-fig" viewBox="-146 12 292 470" xmlns="http://www.w3.org/2000/svg"><path class="body-n" d="${rest}"/>${m}<path class="lv-line" fill-rule="evenodd" d="${o.lines}"/></svg>`;
}
// ─── Pantallas ─────────────────────────────────────────────────────
const LV_MAIN=['Pectoral','Espalda','Deltoides lateral','Bíceps','Tríceps','Cuádriceps','Isquiosurales','Glúteos'];
let lvSel=[],lvOpenRow=null,lvEvo=null;
const lvData=(sessions)=>PPCore.muscleLevels(db.profile,sessions||db.sessions||[],todayStr());
const lvNow=R=>Object.fromEntries(Object.entries(R.muscles).map(([m,o])=>[m,o.level]));
const lvN=v=>String(Math.round(v*10)/10).replace('.',',');
const lvPct=(o,pts)=>o.next==null?100:Math.max(0,Math.min(100,(pts-o.floor)/(o.next-o.floor)*100));
const lvGoal=()=>Math.max(1,Math.min(7,+db.profile?.weekGoal||3));
const lvSeries=n=>`${n} serie${n===1?'':'s'}`;
function lvFocus(R){
  const f=db.profile?.lvFocus;if(f&&R.muscles[f])return f;
  return LV_MAIN.filter(m=>R.muscles[m]).sort((a,b)=>(R.muscles[a].level-R.muscles[b].level)||(R.muscles[a].pts-R.muscles[b].pts))[0];
}
function lvSet(k,v){if(!db.profile)db.profile={};if(v)db.profile[k]=v;else delete db.profile[k];saveDB();renderLevels();}
function lvBar(pct,cls){return `<div class="lv-bar ${cls||''}"><i style="width:${pct.toFixed(1)}%"></i></div>`;}

function lvDetailHtml(m,R){
  const o=R.muscles[m];if(!o)return '';
  const w=o.week;
  let h=`<div class="lv-det"><div class="lv-det-h"><b>${m}</b><span>Nivel ${o.level} de 5</span></div>`;
  h+=lvBar(lvPct(o,o.pts),o.blocked?'lock':'');
  h+=`<div class="lv-sub">${o.next==null?`${lvN(o.pts)} puntos · nivel máximo`:`${lvN(o.pts)} de ${o.next} puntos para el nivel ${o.level+1}`}</div>`;
  if(o.follows)return h+`<p>Sin ejercicios propios: sigue el nivel de ${o.follows}.</p></div>`;
  h+=`<p>Esta semana: <b>${lvN(w.eff)} de ${w.mav}</b> series efectivas${w.gain?` · +${lvN(w.gain)} puntos`:''}. `;
  h+=w.eff>=w.mav?'Semana completa.':w.eff<w.mev/2?`Con ${lvSeries(w.minLeft)} más empieza a puntuar.`:`Con ${lvSeries(w.left)} más llegas a los 2 puntos.`;
  h+='</p>';
  if(o.next!=null){
    if(!o.direct)h+='<p class="lv-warn">Para subir de nivel necesitas un ejercicio directo de este músculo.</p>';
    else{
      h+=o.blocked?'<p class="lv-warn">🔒 Puntos completos. Falta mejorar marca en 2 sesiones de un ejercicio:</p>':'<p>Para subir hace falta además mejorar marca en 2 sesiones:</p>';
      h+='<ul>'+o.prog.map(x=>`<li><span>${esc(x.name)}</span><em>${x.hits>=2?'✓ conseguido':`supera ${x.kg?`${lvN(x.kg)} kg × ${x.reps}`:`${x.reps} reps`} · ${x.hits}/2`}</em></li>`).join('')+'</ul>';
    }
  }
  return h+'</div>';
}

// Figura del mapa muscular (la usa renderBodyHeat)
function lvMapFigure(wrap){
  const R=lvData(),snaps=lvSnapshots(R);
  if(lvEvo!=null&&lvEvo>=snaps.length-1)lvEvo=null;
  const levels=lvEvo==null?lvNow(R):snaps[lvEvo].levels;
  const sig=JSON.stringify(levels);
  if(wrap.dataset.sig!==sig){wrap.dataset.sig=sig;wrap.innerHTML=lvFigureSvg('f',levels)+lvFigureSvg('b',levels);}
  wrap.onclick=e=>{
    const el=e.target.closest('.body-m');if(!el)return;
    document.getElementById('body-tip').textContent=el.dataset.t||(el.dataset.l+' · sin series');
    const [side,...z]=el.dataset.id.split('-');lvSel=(LV_ZONE[side][z.join('-')]||[]);lvShowSel();
  };
}
function lvShowSel(){const box=document.getElementById('lv-sel');if(!box)return;const R=lvData();box.innerHTML=lvSel.map(m=>lvDetailHtml(m,R)).join('');}

// Una foto por mes (la última semana de cada uno) y la semana actual
function lvSnapshots(R){
  const out=[];R.weeks.forEach((w,i)=>{const n=R.weeks[i+1];if(!n||n.week.slice(0,7)!==w.week.slice(0,7))out.push(w);});
  return out;
}
const LV_MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const lvMonth=ds=>`${LV_MES[+ds.slice(5,7)-1]} ${ds.slice(0,4)}`;
function lvEvoMove(v){
  const snaps=lvSnapshots(lvData());lvEvo=+v>=snaps.length-1?null:+v;
  document.getElementById('lv-evo-lbl').textContent=lvEvo==null?'Hoy':lvMonth(snaps[lvEvo].week);
  const wrap=document.getElementById('body-wrap');lvMapFigure(wrap);
  if(lvEvo==null)renderVolScr();else wrap.querySelectorAll('.body-m').forEach(el=>{el.style.fill='#3a3266';el.dataset.t='';});
}

function renderLevels(){
  const box=document.getElementById('lv-card');if(!box)return;
  const R=lvData(),snaps=lvSnapshots(R),f=lvFocus(R),o=R.muscles[f],st=PPCore.weekStreak(db.sessions||[],todayStr(),lvGoal());
  const evo=document.getElementById('lv-evo');
  if(evo){
    const n=snaps.length-1,val=lvEvo==null?n:lvEvo;
    evo.innerHTML=n>0?`<div class="lv-evo"><span>Evolución</span><input type="range" min="0" max="${n}" value="${val}" oninput="lvEvoMove(this.value)" aria-label="Evolución por meses"><em id="lv-evo-lbl">${lvEvo==null?'Hoy':lvMonth(snaps[lvEvo].week)}</em></div>`:'';
  }
  let h='';
  if(o){
    const done=o.week.eff>=o.week.mav;
    h+=`<div class="lv-mission"><div class="lv-det-h"><b>Misión: ${f}</b><select onchange="lvSet('lvFocus',this.value)" aria-label="Músculo de la misión"><option value="">Automática</option>${Object.keys(R.muscles).filter(m=>!R.muscles[m].follows).map(m=>`<option${db.profile?.lvFocus===m?' selected':''}>${m}</option>`).join('')}</select></div>
      ${lvBar(Math.min(100,o.week.eff/(o.week.mav||1)*100),done?'done':'')}<div class="lv-sub">${done?'✓ Cumplida esta semana':`${lvN(o.week.eff)} de ${o.week.mav} series efectivas esta semana`}</div></div>`;
  }
  h+=`<div class="lv-streak"><span>🔥 <b>${st.streak}</b> semana${st.streak===1?'':'s'} seguida${st.streak===1?'':'s'} · esta ${st.done}/${st.goal}</span><select onchange="lvSet('weekGoal',+this.value)" aria-label="Entrenos por semana">${[2,3,4,5,6].map(n=>`<option value="${n}"${n===st.goal?' selected':''}>${n} por semana</option>`).join('')}</select></div>`;
  h+=Object.entries(R.muscles).sort((a,b)=>(b[1].level-a[1].level)||(b[1].pts-a[1].pts)).map(([m,x])=>`<button class="lv-row" onclick="lvToggle('${m}')"><span>${m}</span>${lvBar(lvPct(x,x.pts),x.blocked?'lock':'')}<em>${x.blocked?'🔒 ':''}N${x.level}</em></button>${lvOpenRow===m?lvDetailHtml(m,R):''}`).join('');
  box.innerHTML=h;
}
function lvToggle(m){lvOpenRow=lvOpenRow===m?null:m;renderLevels();}

function lvHomeCard(){
  const box=document.getElementById('lv-mini');if(!box)return;
  const R=lvData(),f=lvFocus(R),o=R.muscles[f],st=PPCore.weekStreak(db.sessions||[],todayStr(),lvGoal());
  box.innerHTML=o?`<div class="lv-det-h"><b>Misión: ${f}</b><span>${lvN(o.week.eff)}/${o.week.mav} series</span></div>${lvBar(Math.min(100,o.week.eff/(o.week.mav||1)*100),o.week.eff>=o.week.mav?'done':'')}<div class="lv-sub">🔥 ${st.streak} semana${st.streak===1?'':'s'} de racha · ${st.done}/${st.goal} entrenos</div>`:'';
}

// ─── Resumen al terminar un entreno ────────────────────────────────
function lvSummary(before,sess){
  const after=lvData(),trained=new Set();
  (sess.exercises||[]).forEach(e=>{if((e.sets||[]).some(PPCore.isWorkSet))PPCore.credits(db.profile,e).forEach(c=>trained.add(c.m));});
  if(trained.has('Bíceps'))trained.add('Antebrazo');
  const rows=Object.keys(after.muscles).filter(m=>trained.has(m)&&before.muscles[m]).map(m=>({m,a:before.muscles[m],b:after.muscles[m]}))
    .sort((x,y)=>((y.b.level-y.a.level)-(x.b.level-x.a.level))||((y.b.pts-y.a.pts)-(x.b.pts-x.a.pts))||(y.b.week.eff-x.b.week.eff));
  const ov=document.getElementById('ov-lvl');if(!ov||!rows.length)return;
  const ups=rows.filter(r=>r.b.level>r.a.level);
  document.getElementById('lvl-title').textContent=ups.length?'¡Subes de nivel!':'Así han crecido hoy';
  document.getElementById('lvl-body').innerHTML=(ups.length?'<div class="body-wrap lv-anim" id="lvl-fig"></div>':'')+rows.map(({m,a,b})=>{
    const up=b.level>a.level,gain=Math.round((b.pts-a.pts)*10)/10,from=up?0:lvPct(b,a.pts);
    return `<div class="lv-sum${up?' up':''}"><div class="lv-det-h"><b>${m}</b><span>${up?`Nivel ${a.level} → ${b.level}`:`Nivel ${b.level}`}${gain>0?` · +${lvN(gain)}`:''}</span></div>
      <div class="lv-bar${b.blocked?' lock':''}"><i style="width:${from.toFixed(1)}%" data-to="${lvPct(b,b.pts).toFixed(1)}"></i></div>
      <div class="lv-sub">${b.follows?`Sigue a ${b.follows}`:`${lvN(b.week.eff)} de ${b.week.mav} series esta semana`}${b.blocked?' · 🔒 falta mejorar marca':''}</div></div>`;}).join('');
  ov.classList.add('on');
  setTimeout(()=>ov.querySelectorAll('.lv-bar i[data-to]').forEach(i=>i.style.width=i.dataset.to+'%'),60);
  if(ups.length)lvAnimate(document.getElementById('lvl-fig'),lvNow(before),lvNow(after),new Set(ups.map(r=>r.m)));
}
function lvAnimate(el,a,b,ups){
  const STEPS=10;let i=0;
  const draw=()=>{
    if(!el.isConnected)return;
    const k=i/STEPS,lv=Object.fromEntries(Object.keys(b).map(m=>[m,(a[m]||1)+(b[m]-(a[m]||1))*k]));
    el.innerHTML=lvFigureSvg('f',lv)+lvFigureSvg('b',lv);
    el.querySelectorAll('.body-m').forEach(p=>{const[side,...z]=p.dataset.id.split('-');p.style.fill=(LV_ZONE[side][z.join('-')]||[]).some(m=>ups.has(m))?'#34d399':'#2a2547';});
    if(i++<STEPS)setTimeout(draw,90);
  };
  draw();
}
function closeLvSummary(e){const ov=document.getElementById('ov-lvl');if(!e||e.target===ov)ov.classList.remove('on');}
if(typeof module!=='undefined'&&module.exports)module.exports={lvPaths,lvFigureSvg,lvSolve,LV_ZONE};
