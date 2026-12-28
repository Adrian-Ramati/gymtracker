"""Seguridad: un dato malicioso (catálogo compartido o copia restaurada) nunca ejecuta código, y los datos buenos no cambian.
Rellena TODOS los textos y números con código, recorre las pantallas y falla si algo se ejecuta.
Ejecutar: python tests/test_seguridad.py [-v]"""
import os, sys, json, re
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
VERBOSE = '-v' in sys.argv
src = open(os.path.join(HERE, 'test_app.py'), encoding='utf-8').read()
ns = {'__file__': os.path.join(HERE, 'test_app.py')}
_argv = sys.argv; sys.argv = [sys.argv[0]]; exec(src[:src.index('def run():')], ns); sys.argv = _argv
res = []
def check(name, cond, extra=''):
    res.append(bool(cond))
    if VERBOSE or not cond: print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))

# Tres formas de colarse: etiqueta HTML, salir de un atributo y salir de una cadena dentro de un onclick
PAY = ["<img src=x onerror='window.__x=(window.__x||0)+1'>", "\"><img src=x onerror=\"window.__x=(window.__x||0)+1\">", "x');window.__x=(window.__x||0)+1;//"]

# Recorre pantallas y ventanas y pulsa los onclick que llevan datos. Los errores de datos absurdos no importan aquí: solo si se ejecuta el código
TOUR = """async(P)=>{
  window.__err=[];const t=f=>{try{const r=f();if(r&&r.catch)r.catch(()=>{});}catch(e){window.__err.push(String(f).slice(0,50)+' → '+e.message);}}, w=ms=>new Promise(r=>setTimeout(r,ms));
  const nm=ALL_EX[0]?.name??db.templates?.[0]?.exercises?.[0]?.name??P;
  for(const s of ['home','train','vol','stats','profile','activity','perfil','hyper'])t(()=>navTo(s));
  [()=>navHome(),()=>renderHome(),()=>renderCal(),()=>renderDayPanel(),()=>renderProfileScr(),()=>renderMeasuresHistory(),()=>openMeasuresEdit(),()=>openWeightEdit(),()=>openNeatEdit(),
   ()=>{bibOpen=true;renderBibliotecaInit();renderBiblioteca()},()=>openExView(nm),()=>openGifPick(nm),()=>openStall(nm),()=>openSecAudit(),()=>openLandmarks(),()=>openExEditor(0),()=>openPicker('tmpl'),()=>openQuickStart(),
   ()=>openEditTmpl(db.templates[0].id),()=>openSessionDetail(db.sessions[0].id),()=>selectDate(db.sessions[0].date),()=>{startFromTmpl(db.templates[0].id);preSessGo(true)},()=>openSubs(0),()=>openCtx(0)].forEach(t);
  await w(150);
  document.querySelectorAll('[onclick]').forEach(e=>{const c=e.getAttribute('onclick');if(/__x|dataset/.test(c))t(()=>e.click());});
  await w(250);
  return window.__x||0;
}"""
IMPORT = """async(txt)=>{const f=new File([txt],'b.json',{type:'application/json'});dlgConfirm=async m=>{window.__msg=m;return true};
  await importJSON({target:{files:[f]}});await new Promise(r=>setTimeout(r,400));}"""

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 400, 'height': 860}, timezone_id='Europe/Madrid')
    ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    ctx.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=ns['IMG']))
    def fresh():
        pg = ctx.new_page(); pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_timeout(900); pg.click('#btn-local'); pg.wait_for_timeout(400)
        pg.evaluate(ns['MOCK']); pg.evaluate(ns['SEED']); return pg

    # ── 1 · Catálogo ──
    CAT = """(P)=>[{id:1,name:P,muscle:'Pectoral',equipment:'Máquina',reps:'8',description:P,execution:P,cues:[P]},{id:2,name:'Bueno',muscle:P,equipment:P,reps:P,description:P,execution:P,cues:[P]}]"""
    for i, P in enumerate(PAY):
        pg = fresh()
        pg.evaluate(f"""(P)=>{{const R=({CAT})(P);ALL_EX=R;MUSCLES=[...new Set(R.map(e=>e.muscle))];document.getElementById('bib-muscle-filters').innerHTML='';
          db.templates=[{{id:'t1',name:P,rest:90,exercises:[{{name:P,muscle:'Pectoral',sets:3}}]}}];db.sessions[0].name=P;db.sessions[0].exercises[0].name=P;db.sessions[0].exercises[0].notes=P;}}""", P)
        check(f'S1.{i+1} Aunque llegue a la app, un ejercicio con código no se ejecuta en ninguna pantalla', pg.evaluate(TOUR, P) == 0)
        if VERBOSE: print('   ', pg.evaluate('()=>window.__err'))
        pg.close()
    pg = fresh(); ev = pg.evaluate
    r = ev(f"""async(PAY)=>{{const good=[{{id:9,name:"Curl d'Arc 45º",muscle:'Deltoides Lateral',equipment:'Poleas',reps:'10-15',description:'a < b',execution:'',cues:['x']}},{{id:8,name:'Gemelo',muscle:'Gemelo/Sóleo',equipment:null,reps:null,cues:null}}];
      const rows=[...good,...PAY.slice(0,2).flatMap({CAT}),{{id:3,name:'Raro',muscle:'Inventado'}},{{id:4,name:null,muscle:'Bíceps'}},{{id:5,name:{{a:1}},muscle:'Bíceps'}},null];
      const q={{select:()=>q,order:()=>q,then:f=>f({{data:rows,error:null}})}};sbClient={{from:()=>q}};await loadExercisesDB();return ALL_EX.map(e=>[e.name,e.muscle,e.description,e.cues.length])}}""", PAY)
    check('S2. Al cargar el catálogo se descartan los ejercicios sospechosos y los buenos quedan igual', r == [["Curl d'Arc 45º", 'Deltoides Lateral', 'a < b', 1], ['Gemelo', 'Gemelo/Sóleo', '', 0]], r)

    # ── 2 · Copia restaurada ──
    fx = json.load(open(os.path.join(HERE, 'fixtures', 'report.json'), encoding='utf-8'))
    base = ev("()=>JSON.parse(JSON.stringify(db))")
    base['biometrics'] = [{'date': '2026-10-01', 'sleepMin': 420, 'src': {'sleep': 'com.mi.health'}, 'subj': {'v': 2, 'muscles': {'Pectoral': 'doms'}}}]
    base['profile'].update({'restDays': ['2026-10-02'], 'gifMap': {"Curl d'Arc": '0003'}, 'secMap': {'press banca': ['Tríceps']}, 'landmarks': {'Pectoral': {'mev': 8, 'mav': 16, 'mrv': 22}}})
    base['sessions'][0].update({'durationMin': 62, 'readiness': {'score': .7, 't': 'Día normal'}, 'timePlan': {'estMin': 50, 'cut': ["Curl d'Arc"]}})
    base['sessions'] += [s for s in fx['sessions'] if isinstance(s.get('exercises'), list)]
    c = ev("(d)=>PPCore.cleanBackup(d)", base)
    check('S3. Una copia buena entra idéntica, sin perder nada', c['db'] == base and c['dropped'] == 0, c['dropped'])
    ev(IMPORT, json.dumps({'db': base})); check('S4. Restaurar sigue funcionando', ev("()=>db.sessions.length") == len(base['sessions']) and 'descartan' not in ev("()=>window.__msg"), ev("()=>window.__msg"))
    pg.close()
    small = {**base, 'sessions': base['sessions'][:8]}
    def poison(v, P, k=None):   # todo dato, texto o número, pasa a ser código; las fechas se respetan para que el registro no se descarte
        if isinstance(v, dict): return {**{kk: poison(x, P, kk) for kk, x in v.items()}, P: P}
        if isinstance(v, list): return [poison(x, P, k) for x in v]
        return v if k == 'date' or (k == 'id' and isinstance(v, (int, float))) or isinstance(v, bool) else P
    for i, P in enumerate(PAY):
        pg = fresh(); pg.evaluate(IMPORT, json.dumps({'db': poison(small, P)}))
        n = pg.evaluate("()=>db.sessions.length")
        check(f'S5.{i+1} Una copia con código en todos los campos se restaura sin ejecutar nada', n == 8 and pg.evaluate(TOUR, P) == 0, n); pg.close()
    pg = fresh(); ev = pg.evaluate
    bad = json.dumps({'db': {'sessions': [{'id': 'alert(1)', 'date': '2026-10-01', 'exercises': []}, {'id': 1, 'date': PAY[0]}, {'id': 2, 'date': '2026-10-01', 'exercises': 'x'}, None], 'weights': [{'date': '2026-10-01', 'kg': PAY[0]}]}}).replace('"weights"', '"__proto__":{"pwn":1},"weights"')
    ev(IMPORT, bad); check('S6. Los registros imposibles se descartan y se avisa', ev("()=>[db.sessions.map(s=>s.id),db.weights.length,({}).pwn??null,db.pwn??null]") == [[2], 0, None, None] and 'descartan 4 registros' in ev("()=>window.__msg"), ev("()=>window.__msg"))

    # ── 3 · Librerías y conexiones ──
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read(); sw = open(os.path.join(ROOT, 'sw.js'), encoding='utf-8').read()
    tags = re.findall(r'<script src="([^"]+)"', html)
    check('S7. Ningún script viene de fuera y todos están en la copia sin conexión', tags and all(not t.startswith('http') and f"'./{t}'" in sw for t in tags), [t for t in tags if t.startswith('http') or f"'./{t}'" not in sw])
    blocked = ev("()=>Promise.all(['https://example.com/a','https://evil.supabase.co/a'].map(u=>new Promise(r=>{document.addEventListener('securitypolicyviolation',e=>{if(e.blockedURI.startsWith(new URL(u).origin))r(true)});fetch(u).catch(()=>{});setTimeout(()=>r(false),1500)})))")
    check('S8. La app no puede conectarse a servidores que no usa', blocked == [True, True], blocked)
    check('S9. Sí puede con Supabase y las animaciones', ev("()=>Promise.all([SUPABASE_URL+'/rest/v1/x',GIF_BASE+'x'].map(u=>new Promise(r=>{document.addEventListener('securitypolicyviolation',()=>r(false));fetch(u).catch(()=>{});setTimeout(()=>r(true),500)})))") == [True, True])
    b.close()

print(f'\n{sum(res)}/{len(res)} OK'); sys.exit(0 if all(res) else 1)
