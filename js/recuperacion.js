// recuperacion.js — Mapa de recuperación muscular (pantalla Volumen) y relación entre tu sueño y tu rendimiento (Índice).
// El cálculo vive en js/core.js (muscleRecovery, sleepPerf).
let mapMode='vol';
function recNow(){return PPCore.muscleRecovery({sessions:db.sessions||[],profile:db.profile||{},biometrics:db.biometrics||[]});}
function setMapMode(m){mapMode=m;renderVolScr();}
const recWhen=h=>h<=0?'':h<24?`~${h} h`:`~${PPCore.f1(Math.round(h/12)/2).replace('.',',')} días`;
// Se llama después de renderBodyHeat: en modo «Recuperación» repinta la misma figura
function renderRecovery(){
  const tb=document.getElementById('map-mode'),li=document.getElementById('rec-list'),lg=document.getElementById('vol-legend');if(!tb||!li)return;
  tb.innerHTML=[['vol','Volumen de la semana'],['rec','Recuperación ahora']].map(([k,t])=>`<button class="rm-btn${mapMode===k?' on':''}" onclick="setMapMode('${k}')" aria-pressed="${mapMode===k}">${t}</button>`).join('');
  const rec=mapMode==='rec';
  document.getElementById('heat-sub').textContent=rec?'estimación según tus últimas sesiones':'series vs. Vol Mín/Óptimo/Máx';
  li.hidden=!rec;if(lg)lg.innerHTML=rec?Object.values(PPCore.REC_ST).map(z=>`<span><i style="background:${z.c}"></i>${z.t}</span>`).join('')+'<span><i style="background:#343c4f"></i>Sin datos</span>':volLegendHtml();
  if(!rec)return;
  const R=recNow(),reg={},S=PPCore.REC_ST;
  Object.entries(R).forEach(([m,x])=>(MUSCLE_REGIONS[m]||[]).forEach(r=>{if(!reg[r]||x.pct<reg[r].x.pct)reg[r]={m,x};})); // una región con varios músculos: manda el menos recuperado
  document.querySelectorAll('#body-wrap .body-m').forEach(el=>{const q=reg[el.dataset.id];el.style.fill=q?S[q.x.state].c:'#343c4f';el.dataset.t=q?`${q.m}: ${q.x.pct} % · ${S[q.x.state].t}`:'';});
  document.getElementById('body-tip').textContent=Object.keys(R).length?'Toca un músculo':'Sin entrenos recientes';
  const L=Object.entries(R).filter(([,x])=>x.days==null||x.days<=21).sort((a,b)=>a[1].pct-b[1].pct||(b[1].days??0)-(a[1].days??0));
  const nt=nextTemplate(),bad=nt?recTired(nt.exercises,R):[];
  li.innerHTML=(nt?`<div class="rec-next">${bad.length?`<b>${esc(nt.name)}</b>, tu siguiente rutina: aún recuperándose ${bad.map(([m,x])=>`${esc(m)} (${x.pct} %)`).join(', ')}.`:`<b>${esc(nt.name)}</b>, tu siguiente rutina: músculos listos.`}</div>`:'')
    +L.map(([m,x])=>`<div class="rec-row"><span>${esc(m)}</span><i><u style="width:${x.pct}%;background:${S[x.state].c}"></u></i><b>${x.pct} %</b><small>${x.subj?PPCore.MUSCLE_ST[x.subj].t:x.pct<90&&x.hLeft?'listo en '+recWhen(x.hLeft):x.days>=7?`${x.days} días sin entrenar`:'listo'}</small></div>`).join('')
    +'<div class="vol-note">Más series y más cerca del fallo → más horas (24–96 h); dormir mal lo alarga. Es una estimación: si hoy marcas agujetas o cansancio en el check-in, manda eso.</div>';
}
// Músculos principales de una rutina que aún no están listos
function recTired(exs,R){const seen=new Set((exs||[]).map(e=>PPCore.normMuscle(e.muscle)));return Object.entries(R||recNow()).filter(([m,x])=>seen.has(m)&&x.state==='tired').sort((a,b)=>a[1].pct-b[1].pct);}
// Línea en la hoja «Antes de empezar»
function preSessRecovery(){
  if(!preSess||preSess.day!==todayStr())return '';
  const bad=recTired(preSess.prev).filter(([,x])=>!x.subj);
  return bad.length?`<div class="ps-rec">⏳ Aún recuperándose: ${bad.map(([m,x])=>`<b>${esc(m)}</b> ${x.pct} %`).join(' · ')}. Si lo notas cansado, márcalo arriba.</div>`:'';
}

// ═══ SUEÑO × RENDIMIENTO ═══
function sleepCardHtml(){
  const R=PPCore.sleepPerf({sessions:db.sessions||[],profile:db.profile||{},biometrics:db.biometrics||[],end:todayStr()});
  const hh=v=>{const m=Math.round(v*60);return `${Math.floor(m/60)} h${m%60?` ${m%60} min`:''}`;},f=v=>`${v>=0?'+':'−'}${PPCore.f1(Math.abs(v)).replace('.',',')} %`;
  const head='<div class="card" id="sleep-card"><div class="card-title">Sueño y rendimiento <span>últimos 6 meses</span></div>';
  if(R.st==='few')return head+`<div class="hs-empty">Llevas ${R.n} de ${R.need} sesiones con el sueño de esa noche. Llega del reloj o de la pregunta antes de empezar.</div></div>`;
  if(R.st==='same')return head+`<div class="hs-empty">Duermes casi siempre lo mismo: no hay noches distintas que comparar (${R.n} sesiones).</div></div>`;
  const good=R.diff>0,txt=R.st==='none'?`Con ${hh(R.cut)} o más rindes <b>casi igual</b> que con menos (${f(R.diff)}).`
    :`Con ${hh(R.cut)} o más de sueño rindes un <b style="color:${good?'var(--green)':'var(--amber)'}">${PPCore.f1(Math.abs(R.diff)).replace('.',',')} % ${good?'más':'menos'}</b> que con menos.`;
  const sure=R.st==='clear'?'La diferencia es mayor que la variación normal entre sesiones.':R.st==='hint'?'Es un indicio: con más sesiones se verá si se mantiene.':'Entra en la variación normal entre sesiones.';
  // dispersión: horas de sueño (x) y rendimiento de la sesión frente a tu media (y)
  const W=320,H=170,L=34,B=24,xs=R.pts.map(p=>p.h),x0=Math.floor(Math.min(...xs,R.cut-.5)*2)/2,x1=Math.ceil(Math.max(...xs,R.cut+.5)*2)/2,ym=Math.max(2,Math.ceil(Math.max(...R.pts.map(p=>Math.abs(p.p)))));
  const X=v=>L+(v-x0)/(x1-x0)*(W-L-8),Y=v=>8+(ym-v)/(2*ym)*(H-B-8),st=x1-x0>4?1:.5,tk=[];for(let v=Math.ceil(x0);v<=x1;v+=Math.max(1,st))tk.push(v);
  const svg=`<svg class="sl-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rendimiento de ${R.n} sesiones según las horas de sueño">
    ${[ym,0,-ym].map(v=>`<line x1="${L}" x2="${W-8}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,${v?'.05':'.18'})"/><text x="${L-5}" y="${Y(v)+3}" text-anchor="end">${v>0?'+':v<0?'−':''}${Math.abs(v)} %</text>`).join('')}
    ${tk.map(v=>`<text x="${X(v)}" y="${H-8}" text-anchor="middle">${v} h</text>`).join('')}
    <line x1="${X(R.cut)}" x2="${X(R.cut)}" y1="8" y2="${H-B}" stroke="rgba(255,255,255,.25)" stroke-dasharray="3 4"/>
    ${R.pts.map(p=>`<circle cx="${X(p.h).toFixed(1)}" cy="${Y(p.p).toFixed(1)}" r="4" fill="${p.h<R.cut?'#4f7cff':'#c084fc'}" fill-opacity=".75"><title>${fmtDate(p.d)} · ${hh(p.h)} · ${f(p.p)}</title></circle>`).join('')}
    <line x1="${X(x0)}" x2="${X(R.cut)-3}" y1="${Y(R.lo.p)}" y2="${Y(R.lo.p)}" stroke="#8fb0ff" stroke-width="3" stroke-linecap="round"/><line x1="${X(R.cut)+3}" x2="${X(x1)}" y1="${Y(R.hi.p)}" y2="${Y(R.hi.p)}" stroke="#e9d5ff" stroke-width="3" stroke-linecap="round"/></svg>`;
  return head+`<div class="sl-txt">${txt} <span>${sure}</span></div>${svg}<div class="sl-leg"><span><i style="background:#4f7cff"></i>Menos de ${hh(R.cut)} · ${R.lo.n} ses. · ${f(R.lo.p)}</span><span><i style="background:#c084fc"></i>${hh(R.cut)} o más · ${R.hi.n} ses. · ${f(R.hi.p)}</span></div>
    <div class="vol-note">Cada punto es una sesión: sus ejercicios frente a tu nivel reciente en cada uno. Las rayas son la media de cada grupo.</div></div>`;
}
