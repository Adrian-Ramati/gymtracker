"""26-dic: superseries automáticas con el tiempo justo, rampa de calentamiento, estancamientos (detectar → proponer → probar → juzgar),
sustitutos con la máquina ocupada, mapa de recuperación y sueño × rendimiento.
Ejecutar: python tests/test_desbloqueo.py [-v] [--shots]"""
import os, sys, re
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
VERBOSE = '-v' in sys.argv; SHOTS = '--shots' in sys.argv; SD = os.environ.get('SHOT_DIR', os.path.join(HERE, 'shots'))
src = open(os.path.join(HERE, 'test_app.py'), encoding='utf-8').read()
ns = {'__file__': os.path.join(HERE, 'test_app.py')}
_argv = sys.argv; sys.argv = [sys.argv[0]]; exec(src[:src.index('def run():')], ns); sys.argv = _argv
res = []
def check(name, cond, extra=''):
    res.append(bool(cond))
    if VERBOSE or not cond: print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))

MOCK = """()=>{
  const E=(id,name,muscle,equipment,reps)=>({id,name,muscle,equipment,reps,description:'',execution:'',cues:[]});
  ALL_EX=[E(1,'Press Inclinado en Máquina','Pectoral','Máquina','8-12'),E(2,'Press Inclinado con Mancuernas','Pectoral','Peso libre','8-12'),E(3,'Press Inclinado en Multipower','Pectoral','Máquina','8-12'),E(4,'Aperturas en Polea','Pectoral','Poleas','12-15'),E(5,'Fondos','Pectoral','Peso libre','8-12'),
    E(6,'Remo en Máquina','Espalda','Máquina','8-12'),E(7,'Jalón al Pecho','Espalda','Poleas','8-12'),E(8,'Curl Bayesian','Bíceps','Poleas','10-15'),E(9,'Curl Banco Inclinado','Bíceps','Peso libre','10-15'),E(10,'Curl Martillo','Bíceps','Peso libre','10-15'),
    E(11,'Extensión de Tríceps en Polea','Tríceps','Poleas','10-15'),E(12,'Elevaciones Laterales en Polea','Deltoides lateral','Poleas','12-15'),E(13,'Sentadilla Hack','Cuádriceps','Máquina','6-10'),E(14,'Prensa 45º','Cuádriceps','Máquina','8-12')];
  MUSCLES=[...new Set(ALL_EX.map(e=>e.muscle))]; GIF_DB=[]; GIF_AUTO={};
  sbClient=null; db.profile={username:'a',sex:'male',age:30,height:180};
  const X=(name,muscle,sets)=>({name,muscle,sets});
  db.templates=[{id:'up',name:'Upper',rest:120,exercises:[X('Press Inclinado en Máquina','Pectoral',4),X('Remo en Máquina','Espalda',4),X('Jalón al Pecho','Espalda',3),X('Elevaciones Laterales en Polea','Deltoides lateral',4),X('Curl Bayesian','Bíceps',3),X('Extensión de Tríceps en Polea','Tríceps',3)]},
    {id:'lo',name:'Lower',rest:120,exercises:[X('Sentadilla Hack','Cuádriceps',4),X('Prensa 45º','Cuádriceps',3)]}];
}"""
# 8 semanas: el Curl Bayesian se queda clavado; el resto sube ~3 % al mes. Duerme 6 h o 8 h en semanas alternas y rinde peor con 6 h
SEED = """(o)=>{ o=o||{};
  const d=n=>addDays(todayStr(),-n), S=[]; db.biometrics=[]; let id=1;
  const mk=(name,muscle,kg,reps,rpe,n,t0)=>({name,muscle,notes:'',sets:Array.from({length:n},(_,i)=>({kg,reps:reps-(i===2?1:0),rpe,done:true,effortSrc:'logged',restS:i?(o.rest||110):null,doneAt:t0+i*150000}))});
  for(let k=17;k>=0;k--){ const day=d(k*3+2), t0=new Date(day+'T18:00').getTime(), g=(17-k)*3/28*.03, bad=k%4<2, q=bad?.975:1;
    const up=(b)=>Math.round(b*(1+g)*q*2)/2;
    S.push({id:id++,date:day,name:'Upper',durationMin:70,exercises:[mk('Press Inclinado en Máquina','Pectoral',up(80),10,8,4,t0),mk('Remo en Máquina','Espalda',up(90),10,8,4,t0+9e5),mk('Jalón al Pecho','Espalda',up(70),10,8,3,t0+18e5),
      mk('Elevaciones Laterales en Polea','Deltoides lateral',up(40),10,8,4,t0+24e5),mk('Curl Bayesian','Bíceps',20,o.curlReps||10,o.curlRpe||9,3,t0+30e5),mk('Extensión de Tríceps en Polea','Tríceps',up(50),10,8,3,t0+36e5)]});
    db.biometrics.push({date:day,sleepMin:bad?350:490}); }
  db.sessions=S; recalcAllE1RM(); saveDB(); navHome();
}"""
RESET = "()=>{clearInterval(timerIv);activeSess=null;clearActiveStash();stopRest();hideRirAsk();document.querySelectorAll('.overlay.on').forEach(o=>o.classList.remove('on'));navHome();}"

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2, timezone_id='Europe/Madrid')
    ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    ctx.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=ns['IMG']))
    page = ctx.new_page(); errors = []; page.on('pageerror', lambda e: errors.append(str(e))); ev = page.evaluate
    def shot(n, sel=None):
        if not SHOTS: return
        os.makedirs(SD, exist_ok=True); page.wait_for_timeout(350); (page.locator(sel) if sel else page).screenshot(path=f'{SD}/{n}.png')
    page.goto('file://' + os.path.join(ROOT, 'index.html')); page.wait_for_timeout(1000); page.click('#btn-local'); page.wait_for_timeout(600)
    ev(MOCK); ev(SEED)

    # ── 1 · Rampa de calentamiento ──
    ev("()=>{startFromTmpl('up');preSessGo(true)}"); page.wait_for_timeout(200)
    n0 = ev("()=>activeSess.exercises[0].sets.length")
    page.click('#ec_0 .ec-warm'); page.wait_for_timeout(150)
    r = ev("()=>({n:activeSess.exercises[0].sets.length,t:activeSess.exercises[0].sets.map(s=>s.type||'n'),ph:[0,1,2,3].map(i=>[document.getElementById('kg_0_'+i).placeholder,document.getElementById('rp_0_'+i).placeholder]),lbl:[...document.querySelectorAll('#ec_0 .set-num')].map(b=>b.textContent),prev:document.querySelector('#sr_0_3 .prev-cell').textContent})")
    w = float(r['ph'][3][0])
    check('W1. 🔥 añade 3 series de calentamiento delante de las de trabajo', r['n'] == n0 + 3 and r['t'][:4] == ['warmup'] * 3 + ['n'], r)
    check('W2. Pesos al 50/70/85 % del objetivo de hoy y 8/5/3 reps', all(abs(float(r['ph'][i][0]) - w * q) <= 1.26 for i, q in enumerate([.5, .7, .85])) and [x[1] for x in r['ph'][:3]] == ['8', '5', '3'], r['ph'])
    check('W3. Las series de trabajo se numeran desde 1 y «ant.» sigue siendo su serie anterior', r['lbl'][:4] == ['W', 'W', 'W', '1'] and 'x10' in r['prev'], r)
    page.fill('#kg_0_3', '100'); page.wait_for_timeout(80)
    check('W4. Si cambias el peso de trabajo, la rampa lo sigue', ev("()=>[0,1,2].map(i=>document.getElementById('kg_0_'+i).placeholder)") == ['50', '70', '85'])
    page.fill('#kg_0_3', '')
    ev("()=>toggleDone(0,0)"); page.wait_for_timeout(80)
    st = ev("()=>({kg:activeSess.exercises[0].sets[0].kg,left:Math.round((restEndTs-Date.now())/1000),rir:document.getElementById('rir-ask').classList.contains('on')})")
    check('W5. Tras un calentamiento: 60 s de descanso y sin preguntar el RIR', 55 <= st['left'] <= 60 and not st['rir'] and st['kg'], st)
    ev("()=>{toggleDone(0,1);toggleDone(0,2);toggleDone(0,3)}")
    check('W6. El descanso tras el calentamiento no se mide como descanso entre series', ev("()=>activeSess.exercises[0].sets[3].restS") is None)
    shot('rampa')
    ev("()=>finishSession()"); page.wait_for_timeout(200)
    x = ev("()=>{const s=db.sessions.find(q=>q.date===todayStr()),st=weekStats([todayStr()]);return{sets:st.sets,pec:st.by['Pectoral'],e1:s.exercises[0].best_e1rm,mine:calcE1RM(s.exercises[0].sets[3].kg,s.exercises[0].sets[3].reps,null)}}")
    check('W7. No cuentan en las series de la semana ni en el e1RM', x['sets'] == 1 and x['pec'] == 1 and x['e1'] == x['mine'], x)
    ev(SEED); ev("()=>{startFromTmpl('up');preSessGo(true)}")
    check('W8. Se recuerda para ese ejercicio (y solo para ese)', ev("()=>activeSess.exercises.map(e=>e.sets.filter(s=>s.ramp).length)") == [3, 0, 0, 0, 0, 0] and ev("()=>!!settingsObj(db.profile).warmEx['press inclinado en maquina']"))
    ev("()=>{toggleWarm(0)}"); check('W9. Al quitarla desaparecen las no hechas', ev("()=>activeSess.exercises[0].sets.filter(s=>s.ramp).length") == 0); ev(RESET)

    # ── 2 · Superseries automáticas ──
    ev("()=>startFromTmpl('up')"); page.wait_for_timeout(150)
    check('S1. Sin tiempo elegido no propone superseries', ev("()=>document.getElementById('presess-ss').innerHTML") == '')
    page.click('#presess-time button:has-text("45")'); page.wait_for_timeout(150); t = ev("()=>document.getElementById('presess-ss').innerText")
    check('S2. Con el tiempo justo enseña las parejas y los minutos antes de empezar', '🔗' in t and '→' in t and 'Superseries' in t, t); shot('antes-de-empezar')
    ev("()=>preSessGo()"); page.wait_for_timeout(200)
    s = ev("()=>({ex:activeSess.exercises.map(e=>({n:e.name,ss:e.ss,o:!!e.optional,k:PPCore.exKind(e)})),plan:activeSess.timePlan})")
    ss = [e for e in s['ex'] if e.get('ss')]
    check('S3. Empieza con las parejas ya hechas, seguidas y sin compartir músculo', len(ss) >= 2 and len(ss) % 2 == 0 and all(any(abs(i - j) == 1 and a.get('ss') == c.get('ss') for j, c in enumerate(s['ex']) if j != i) for i, a in enumerate(s['ex']) if a.get('ss')), s)
    i = next(k for k, e in enumerate(s['ex']) if e.get('ss')); 
    ev(f"()=>toggleDone({i},0)"); page.wait_for_timeout(80)
    a1 = ev("()=>({rest:restEndTs,toast:document.getElementById('toast').textContent})")
    check('S4. Al acabar la serie A no hay descanso: manda al compañero', a1['rest'] is None and 'Sin descanso' in a1['toast'], a1)
    ev(f"()=>toggleDone({i+1},0)"); page.wait_for_timeout(80)
    a2 = ev(f"()=>({{left:Math.round((restEndTs-Date.now())/1000),full:Math.max(exRestNow(activeSess.exercises[{i}]),exRestNow(activeSess.exercises[{i+1}]))}})")
    check('S5. Al acabar la B, un solo descanso más corto que el normal', 55 <= a2['left'] < a2['full'], a2); ev("()=>{window.scrollTo(0,0)}"); shot('superserie')
    ev(f"()=>ssUndo({i})"); check('S6. «Separar» las devuelve a series normales', not ev(f"()=>activeSess.exercises[{i}].ss||activeSess.exercises[{i+1}].ss")); ev(RESET)
    c = ev("""()=>{const L=db.templates[0].exercises.map(e=>({...e,sets:Array(e.sets).fill({})})),q=b=>PPCore.planTime(L,120,b,'auto',{ss:true,profile:{}});return [200,50,45,30].map(b=>{const p=q(b);return{b,pairs:p.pairs.length,cut:p.cut.length,est:p.estMin,full:p.fullMin}})}""")
    check('S7. Si cabe, ninguna; cuanto menos tiempo, más; y solo después recorta', c[0]['pairs'] == 0 and c[0]['cut'] == 0 and c[1]['cut'] == 0 and c[1]['pairs'] >= 1 and c[3]['cut'] >= c[2]['cut'], c)
    hv = ev("()=>PPCore.ssPairs([{name:'Sentadilla Hack',muscle:'Cuádriceps',sets:[]},{name:'Curl Femoral',muscle:'Isquiosurales',sets:[]},{name:'Press Plano en Máquina',muscle:'Pectoral',sets:[]},{name:'Extensión de Tríceps',muscle:'Tríceps',sets:[]}],{}).map(p=>[p.i,p.j])")
    check('S8. Nunca con un multiarticular pesado ni entre ejercicios que comparten músculo', all(0 not in q for q in hv) and [2, 3] not in hv and [1, 3] in hv, hv)
    ev("()=>{startFromTmpl('up');preSessSet('budget',45);preSess.superset=false;preSessGo()}")
    check('S9. Se pueden desactivar', not ev("()=>activeSess.exercises.some(e=>e.ss)")); ev(RESET)

    # ── 3 · Estancamientos ──
    m = ev("()=>[...stallAll().values()].map(x=>[x.name,x.check.st,x.mode])")
    check('E1. Detecta el que está clavado y no marca los que suben', [q[0] for q in m if q[2]] == ['Curl Bayesian'], m)
    ev("()=>navTo('hyper')"); page.wait_for_timeout(150)
    check('E2. Tarjeta «Estancamientos» en el Índice', 'Curl Bayesian' in ev("()=>document.getElementById('stall-card').innerText"))
    page.click('#stall-card .st-li'); page.wait_for_timeout(200); t = ev("()=>document.getElementById('stall-body').innerText")
    check('E3. La hoja explica qué ha mirado y por qué propone eso', all(k in t for k in ['Qué he mirado', 'Esfuerzo medio', 'Descanso entre series', 'Probarlo']) or 'QUÉ HE MIRADO' in t.upper(), t[:400]); shot('estancado')
    ids = ev("()=>stallInfo('Curl Bayesian').props.map(q=>q.id)")
    check('E4. Primero orden (lleva 7 remos y jalones encima) y el cambio de ejercicio, lo último', ids[0] == 'order' and ids[-1] == 'swap' and 'partials' in ids and 'reps' in ids, ids)
    ev("()=>{closeStall();stallApply('Curl Bayesian','order')}")
    tp = ev("()=>db.templates[0].exercises.map(e=>e.name)")
    check('E5. Probar «antes en la sesión» lo mueve en la rutina', tp.index('Curl Bayesian') < tp.index('Remo en Máquina'), tp)
    ev("()=>{startFromTmpl('up');preSessGo(true)}"); t = ev("()=>[...document.querySelectorAll('#sess-exs .stall-row')].map(e=>e.innerText)")
    check('E6. En la sesión se ve lo que estás probando (1 de 3)', len(t) == 1 and '1 de 3' in t[0], t)
    check('E7. El ejercicio queda marcado para poder juzgarlo', ev("()=>activeSess.exercises.find(e=>e.name==='Curl Bayesian').step") == 'order'); ev(RESET)
    ev("()=>stallStop('Curl Bayesian',false)")
    check('E8. Retirarlo devuelve la rutina a su orden', ev("()=>db.templates[0].exercises.map(e=>e.name).indexOf('Curl Bayesian')") == 4 and ev("()=>stallInfo('Curl Bayesian').mode") == 'stalled')
    # juicio: 4 sesiones con parciales sin mejora → fallo y siguiente opción · con mejora → funciona
    J = """([id,kg])=>{const x=stallInfo('Curl Bayesian');db.profile.stall={'curl bayesian':{tried:[],step:{id,from:addDays(todayStr(),-12),base:x.hist.slice(-7,-4).reduce((a,q)=>a+q.v,0)/3}}};
      db.sessions.filter(s=>s.date>=addDays(todayStr(),-12)).forEach(s=>{const e=s.exercises.find(q=>q.name==='Curl Bayesian');e.step=id;e.sets.forEach(q=>{q.kg=kg});});recalcAllE1RM();saveDB();const y=stallInfo('Curl Bayesian');return{mode:y.mode,ended:y.ended&&y.ended.id,tried:y.tried.map(t=>[t.id,t.ok]),props:(y.props||[]).map(q=>q.id)}}"""
    f = ev(J, ['partials', 20]); check('E9. Sin mejora tras 4 sesiones: no ha servido y no lo vuelve a proponer', f['mode'] == 'stalled' and f['ended'] == 'partials' and 'partials' not in f['props'], f)
    g = ev(J, ['partials', 21]); check('E10. Si sube, lo da por bueno', g['mode'] == 'ok', g); ev(SEED)
    ev("()=>{db.profile.stall={'curl bayesian':{tried:['order','partials','reps'].map(id=>({id,from:addDays(todayStr(),-60),to:addDays(todayStr(),-20),ok:false}))}};saveDB()}")
    check('E11. Tras 3 cambios fallidos propone cambiar de ejercicio', ev("()=>stallInfo('Curl Bayesian').props[0].id") == 'swap')
    ev("()=>{openStall('Curl Bayesian');stallApply('Curl Bayesian','swap')}"); page.wait_for_timeout(150)
    L = ev("()=>subsCtx.list.map(s=>s.name)"); check('E12. Ofrece variantes del mismo músculo que no están en tus rutinas; primero la más parecida', L[0] == 'Curl Banco Inclinado' and all('Curl' in n for n in L), L)
    ev("()=>subsPick(0)"); check('E13. Al elegirla se cambia en la rutina y el historial antiguo se conserva', ev("()=>db.templates[0].exercises.some(e=>e.name==='Curl Banco Inclinado')&&!db.templates[0].exercises.some(e=>e.name==='Curl Bayesian')&&db.sessions[0].exercises.some(e=>e.name==='Curl Bayesian')"))
    ev(MOCK); ev(SEED, {'curlRpe': 6}); check('E14. Lejos del fallo (RIR 4) → «más cerca del fallo»', ev("()=>stallInfo('Curl Bayesian').props[0].id") == 'effort_up', ev("()=>stallInfo('Curl Bayesian').props.map(q=>q.id)"))
    ev(SEED, {'rest': 40}); check('E15. Descanso corto → «más descanso», y sube el temporizador', ev("()=>stallInfo('Curl Bayesian').props[0].id") == 'rest')
    ev("()=>{stallApply('Curl Bayesian','rest');startFromTmpl('up');preSessGo(true)}")
    check('E16. …de verdad', ev("()=>{const e=activeSess.exercises.find(q=>q.name==='Curl Bayesian');return exRestNow(e)-exRestNow({...e,step:null})}") >= 45); ev(RESET)
    ev(MOCK); ev(SEED, {'curlReps': 14, 'curlRpe': 8}); check('E15b. Repite peso cuando ya tocaba subir → «subir ya el peso»', ev("()=>stallInfo('Curl Bayesian').props[0].id") == 'load', ev("()=>stallInfo('Curl Bayesian').props.map(q=>q.id)"))
    ev(MOCK); ev(SEED, {'curlRpe': 7}); ev("()=>{db.profile.mesoLog=[{from:'2020-01-01',start:PPCore.mondayOf(addDays(todayStr(),-9)),weeks:6,deload:false,progress:false,on:true}];saveDB()}")
    check('E15c. Si el mesociclo pedía RIR alto, no lo cuenta como quedarse corto', 'effort_up' not in ev("()=>stallInfo('Curl Bayesian').props.map(q=>q.id)"), ev("()=>stallInfo('Curl Bayesian').M"))
    ev(MOCK); ev(SEED); ev("()=>{stallApply('Curl Bayesian','reps');startFromTmpl('up');preSessGo(true)}")
    r = ev("()=>{const i=activeSess.exercises.findIndex(q=>q.name==='Curl Bayesian');return{h:document.querySelector('#ec_'+i+' .prog-hint').innerText,kg:+document.getElementById('kg_'+i+'_0').placeholder,rp:+document.getElementById('rp_'+i+'_0').placeholder}}")
    check('E17. Cambio de rango: calcula el peso de partida', 'Rango nuevo 12–15' in r['h'] and 15 <= r['kg'] < 20 and r['rp'] == 13, r); ev(RESET)
    ev(MOCK); ev(SEED); ev("()=>{startFromTmpl('up');preSessGo(true);stallApply('Curl Bayesian','partials')}")
    check('E18. A media sesión se aplica al momento: última serie «con parciales»', ev("()=>activeSess.exercises.find(q=>q.name==='Curl Bayesian').sets.map(s=>s.type||'n')") == ['n', 'n', 'partials']); shot('sesion-estancado', '#ec_4'); ev(RESET)
    ev(MOCK); ev(SEED); ev("()=>{stallApply('Curl Bayesian','order');stallStop('Curl Bayesian',false);stallSnooze('Curl Bayesian');startFromTmpl('up');preSessGo(true)}")
    check('E19. «Ahora no» lo silencia en la sesión', ev("()=>document.querySelectorAll('#sess-exs .stall-row').length") == 0); ev(RESET)
    check('E20. Se sincroniza con los demás ajustes', 'stall' in ev("()=>Object.keys(settingsObj(db.profile))"))
    check('E21. Un cluster no infla el e1RM', ev("()=>PPCore.isE1Set({type:'cluster'})") is False and ev("()=>isWorkSet({type:'cluster',done:true,kg:20})") is True)

    # ── 4 · Sustitutos ──
    ev(MOCK); ev(SEED); ev("()=>{startFromTmpl('up');preSessGo(true)}"); page.click('#ec_0 .ec-menu-btn'); page.wait_for_timeout(150)
    page.click('#ctx-menu button:has-text("Máquina ocupada")'); page.wait_for_timeout(200)
    L = ev("()=>subsCtx.list.map(s=>s.name)")
    check('U1. Propone el mismo movimiento con otro material y mismo músculo', L[0] == 'Press Inclinado con Mancuernas' and L[1] == 'Press Inclinado en Multipower' and 'Remo en Máquina' not in L, L); shot('sustitutos')
    ev("()=>closeSubs()"); ev("()=>{document.getElementById('kg_0_0').value=80;document.getElementById('rp_0_0').value=10;toggleDone(0,0);openSubs(0);subsPick(0)}")
    q = ev("()=>activeSess.exercises.slice(0,2).map(e=>[e.name,e.sets.length,e.sets.filter(s=>s.done).length,e.subFor||null])")
    check('U2. Con series ya hechas: se quedan en su ejercicio y el sustituto coge las que faltan', q == [['Press Inclinado en Máquina', 1, 1, None], ['Press Inclinado con Mancuernas', 3, 0, 'Press Inclinado en Máquina']], q)
    check('U3. La rutina no cambia', ev("()=>db.templates[0].exercises[0].name") == 'Press Inclinado en Máquina')
    ev("()=>{openSubs(2);subsLater()}"); check('U4. «Dejarlo para después» lo pasa detrás del siguiente', ev("()=>activeSess.exercises.map(e=>e.name).slice(2,4)") == ['Jalón al Pecho', 'Remo en Máquina'], ev("()=>activeSess.exercises.map(e=>e.name)")); ev(RESET)

    # ── 5 · Recuperación ──
    k = ev("""()=>{const D=todayStr(),mk=(n,rpe,h)=>[{id:1,date:PPCore.isoDate(new Date(Date.now()-h*36e5)),exercises:[{name:'Press plano',muscle:'Pectoral',sets:Array.from({length:n},()=>({kg:80,reps:8,rpe,done:true,doneAt:Date.now()-h*36e5}))}]}],R=(s,b)=>PPCore.muscleRecovery({sessions:s,profile:{},biometrics:b||[]}).Pectoral.pct;
      return{h2:R(mk(6,8,2)),h48:R(mk(6,8,48)),h96:R(mk(6,8,97)),more:R(mk(10,8,48)),fail:R(mk(6,10,48)),sleep:R(mk(6,8,48),[0,1,2,3].map(i=>({date:addDays(D,-i),sleepMin:300}))),doms:R(mk(6,8,97),[{date:D,subj:{v:2,muscles:{Pectoral:'doms'}}}])}}""")
    check('R1. Se recupera con las horas; más series, fallo o mal sueño lo retrasan', k['h2'] < 15 < k['h48'] < k['h96'] == 100 and k['more'] < k['h48'] and k['fail'] < k['h48'] and k['sleep'] < k['h48'], k)
    check('R2. El check-in de hoy manda', k['doms'] == 45, k)
    ev("()=>{const s=JSON.parse(JSON.stringify(db.sessions[db.sessions.length-1]));s.id=999;s.date=todayStr();s.exercises.forEach(e=>e.sets.forEach(q=>{q.doneAt=Date.now()-3*36e5}));db.sessions.push(s);saveDB();tabGo('vol')}"); page.wait_for_timeout(300)
    v0 = ev("()=>({hid:document.getElementById('rec-list').hidden,fill:document.querySelector('#body-wrap [data-id=\"f-chest\"]').style.fill})")
    page.click('#map-mode button:nth-child(2)'); page.wait_for_timeout(200)
    v = ev("()=>({txt:document.getElementById('rec-list').innerText,fill:document.querySelector('#body-wrap [data-id=\"f-chest\"]').style.fill,lg:document.getElementById('vol-legend').innerText})")
    check('R3. Botón «Recuperación ahora»: repinta la figura y da horas por músculo', v0['hid'] and v['fill'] == 'rgb(244, 63, 94)' and 'listo en' in v['txt'] and 'Recuperándose' in v['lg'], v); shot('recuperacion')
    page.click('#map-mode button:nth-child(1)'); page.wait_for_timeout(200)
    v2 = ev("()=>({hid:document.getElementById('rec-list').hidden,lg:document.getElementById('vol-legend').innerText})")
    check('R4. Al volver a «Volumen» todo queda como estaba', v2['hid'] and 'Vol Insuficiente' in v2['lg'], v2)
    ev("()=>{navHome();startFromTmpl('up')}"); page.wait_for_timeout(150)
    check('R5. Avisa antes de empezar si un músculo aún no está listo', 'Aún recuperándose' in ev("()=>document.getElementById('presess-ready').innerText")); ev("()=>closePreSess()")

    # ── 6 · Sueño × rendimiento ──
    ev(SEED); z = ev("()=>{const R=PPCore.sleepPerf({sessions:db.sessions,profile:db.profile,biometrics:db.biometrics,end:todayStr()});return{st:R.st,cut:R.cut,diff:R.diff,n:R.n}}")
    check('Z1. Encuentra que con 7 h o más rindes mejor', z['st'] == 'clear' and z['cut'] == 7 and 1 < z['diff'] < 4, z)
    n = ev("()=>{const b=db.biometrics.map((x,i)=>({...x,sleepMin:[350,490,360,480,500][i*7%5]}));const R=PPCore.sleepPerf({sessions:db.sessions,profile:db.profile,biometrics:b,end:todayStr()});return R.st}")
    check('Z2. Con el sueño barajado no afirma nada claro', n != 'clear', n)
    check('Z3. Con pocas sesiones lo dice', ev("()=>PPCore.sleepPerf({sessions:db.sessions.slice(-6),profile:{},biometrics:db.biometrics,end:todayStr()}).st") == 'few')
    ev("()=>navTo('hyper')"); page.wait_for_timeout(200); t = ev("()=>document.getElementById('sleep-card').innerText")
    check('Z4. Tarjeta con gráfica en el Índice', '7 h' in t and '% más' in t and ev("()=>document.querySelectorAll('#sleep-card circle').length") >= 10, t); shot('sueno', '#sleep-card'); shot('indice-estancados', '#stall-card')

    # ── 7 · Tiempo estimado (27-dic): descansos, cambio de máquina, ejercicios a un lado y tu ritmo real ──
    ev(MOCK); ev(SEED)
    t = ev("""()=>{const S=(n,x)=>({name:'Remo en Máquina',muscle:'Espalda',sets:Array.from({length:n},()=>({})),...x}),E=(L,o)=>PPCore.estMinutes(L,120,'same',o);
      return{one:E([S(3)]),two:E([S(3),S(3)]),split:E([S(3,{split:true})]),bad:PPCore.estMinutes([S(3)],120,'auto',{readiness:.3})-PPCore.estMinutes([S(3)],120,'auto'),warm:E([{...S(3),sets:[{type:'warmup'},{},{},{}]}])}}""")
    check('T1. 3 series con 2 min de descanso = 5 + 3×(40 s + 2 min)', abs(t['one'] - 13) < .01, t)
    check('T2. Suma el cambio de máquina, el segundo lado, los calentamientos y el descanso extra de un mal día', abs(t['two'] - t['one'] - 9.5) < .01 and abs(t['split'] - t['one'] - 2) < .01 and t['warm'] > t['one'] and abs(t['bad'] - 1.5) < .01, t)
    f = ev("""()=>{const F=q=>PPCore.timeFactor(db.sessions.map((s,i)=>({...s,durationMin:q(s,i)})),()=>({rest:120,mode:'auto'})),est=s=>PPCore.estMinutes(s.exercises,120,'auto');
      return{slow:F(s=>Math.round(est(s)*1.25)),out:F((s,i)=>i%6===0?175:Math.round(est(s)*1.25)),few:PPCore.timeFactor(db.sessions.slice(0,3).map(s=>({...s,durationMin:90})),()=>({}))}}""")
    check('T3. Aprende tu ritmo: si tardas un 25 % más, lo suma; un día sin finalizar no lo estropea', abs(f['slow']['f'] - 1.25) < .03 and abs(f['out']['f'] - 1.25) < .05 and f['few'] == {'f': 1, 'n': 3}, f)
    ev("()=>{db.sessions.forEach(s=>s.durationMin=95);saveDB();startFromTmpl('up');preSessSet('budget',90)}"); page.wait_for_timeout(150); s95 = ev("()=>document.getElementById('presess-ss').innerText")
    check('T4. La hoja usa tu ritmo y lo dice', '~95 min' in s95 and 'últimas 12 sesiones' in s95, s95); shot('tiempo'); ev("()=>closePreSess()")

    # ── 8 · Ejercicios nuevos ──
    sql = open(os.path.join(ROOT, 'sql', '2026-12-27-ejercicios-nuevos.sql'), encoding='utf-8').read()
    N = re.findall(r"^  \(\d+, \$q\$(.+?)\$q\$, \d+, \$q\$(.+?)\$q\$", sql, re.M); gifs = open(os.path.join(ROOT, 'exgifs.json'), encoding='utf-8').read()
    g = ev("([N,G])=>{GIF_DB=JSON.parse(G);GIF_AUTO={};return N.map(([n,m])=>[n,getGif(n)?.i===GIF_FIX[normExName(n)]&&!!getGif(n),PPCore.credits({},{name:n,muscle:m}).map(c=>[c.m,c.w])])}", [N, gifs])
    check('N1. Los 49 tienen su animación', len(g) == 49 and all(x[1] for x in g), [x for x in g if not x[1]])
    bad = [n for n, _, cr in g for m, w in cr if not re.search(re.escape(f'($q${n}$q$,$q${m}$q$,') + str(w).replace('.', r'\.') + r'\)', sql)]
    check('N2. El reparto por músculo del SQL es el mismo que usa la app', not bad, bad)

    tm = ev("""()=>{const S=db.sessions,o=[];for(let i=0;i<10;i++)S.forEach(s=>o.push({...s,id:s.id+1000*i,date:addDays(s.date,-51*i)}));db.sessions=o;const t=performance.now();stallCache=null;stallAll();const a=performance.now();sleepCardHtml();recNow();return[o.length,Math.round(a-t),Math.round(performance.now()-a)]}""")
    check('Q0. Rápido con un historial largo (180 sesiones)', tm[1] < 250 and tm[2] < 400, tm)
    if VERBOSE: print(tm)
    dup = ev("()=>{const c={};document.querySelectorAll('[id]').forEach(e=>c[e.id]=(c[e.id]||0)+1);return Object.keys(c).filter(k=>c[k]>1)}")
    check('Q1. Sin IDs duplicados', not dup, dup); check('Q2. Sin errores de JavaScript', not errors, errors[:3])
    b.close()
print(f'\n{sum(res)}/{len(res)} OK'); sys.exit(0 if all(res) else 1)
