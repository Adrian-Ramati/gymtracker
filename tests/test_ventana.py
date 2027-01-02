"""Ventana flotante del entreno (plugin RestPip simulado): qué enseña en cada momento y qué hacen sus botones.
Ejecutar: python tests/test_ventana.py [-v]"""
import os, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
VERBOSE = '-v' in sys.argv
src = open(os.path.join(HERE, 'test_app.py'), encoding='utf-8').read()
ns = {'__file__': os.path.join(HERE, 'test_app.py')}
_argv = sys.argv; sys.argv = [sys.argv[0]]; exec(src[:src.index('def run():')], ns); sys.argv = _argv  # MOCK, SEED, IMG
res = []
def check(name, cond, extra=''):
    res.append(bool(cond))
    if VERBOSE or not cond: print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if not cond else ''))

NATIVE = """window.PIP=[];window.ALARM=[];window.PL={};window.Capacitor={isNativePlatform:()=>true,Plugins:{
  RestPip:{update:async o=>{PIP.push(o)},info:async()=>({allowed:true}),addListener:(n,f)=>{PL[n]=f}},
  RestAlarm:{schedule:async o=>{ALARM.push(o)},cancel:async()=>{},info:async()=>({version:'1',notifications:true,exact:true,alarmVolume:5,alarmVolumeMax:7,batteryUnrestricted:true})}}}"""
EX = lambda n, m, sets, **k: {'name': n, 'muscle': m, 'notes': '', 'sets': [dict({'kg': None, 'reps': None, 'rpe': None, 'done': False}, **(s or {})) for s in sets], **k}

def open_app(p, init=None):
    ctx = p.chromium.launch().new_context(viewport={'width': 390, 'height': 844})
    ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    ctx.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=ns['IMG']))
    if init: ctx.add_init_script(init)
    page = ctx.new_page(); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('file://' + os.path.join(ROOT, 'index.html')); page.wait_for_timeout(1200)
    page.click('#btn-local'); page.wait_for_timeout(800)
    page.evaluate(ns['MOCK']); page.evaluate(ns['SEED']); page.wait_for_timeout(300)
    return ctx, page, errors

with sync_playwright() as p:
    ctx, page, errors = open_app(p); ev = page.evaluate
    ev("()=>startBlank()"); page.wait_for_timeout(200)
    check('V1. En el navegador no hace nada', ev("()=>restPip()===null&&pipSent===''") and not errors, errors[:2]); ctx.close()

    ctx, page, errors = open_app(p, NATIVE); ev = page.evaluate
    last = lambda: (page.wait_for_timeout(150), ev("()=>PIP[PIP.length-1]||null"))[1]
    act = lambda a: (ev("a=>PL.action({a})", a), page.wait_for_timeout(150))
    def start(exs):
        ev("()=>{if(activeSess){clearInterval(timerIv);activeSess=null;clearActiveStash();stopRest();hideRirAsk();}pipPend=[];db.sessions=[];db.profile.mesoLog=[];invalidateExCache()}")
        ev("x=>{startSess('Torso',x,90)}", exs); page.wait_for_timeout(150)
    check('V2. Sin entreno, la ventana está desactivada', not (last() or {}).get('active'))
    T = [EX('Press banca', 'Pectoral', [{'kg': 80, 'reps': 8}, None, None]), EX('Curl bíceps', 'Bíceps', [{'kg': 12.5, 'reps': 10}])]
    start(T); s = last()
    check('V3. Al empezar: ejercicio, carga y serie', s['active'] and s['ex'] == 'Press banca' and s['big'] == '80 kg × 8' and s['sub'].startswith('Serie 1 de 3') and s['end'] == 0 and s['done'], s)
    act('done'); s = last()
    check('V4. ✓ guarda la serie con lo que enseñaba', ev("()=>{const s=activeSess.exercises[0].sets[0];return s.done&&s.kg===80&&s.reps===8&&s.rpe==null}"))
    check('V5. …y empieza el descanso, con lo que toca después', s['end'] == ev("()=>restEndTs") and s['next'] == 'Luego serie 2 de 3 · 80 kg × 8', s)
    e0 = s['end']; act('plus'); check('V6. +30 alarga el descanso y mueve la alarma', last()['end'] == e0 + 30000 and ev("()=>ALARM[ALARM.length-1].at") == e0 + 30000)
    act('minus'); check('V7. −30 lo acorta', last()['end'] == e0)
    act('done'); check('V8. ✓ no cuenta durante el descanso (un toque tardío no apunta otra serie)', ev("()=>activeSess.exercises[0].sets.filter(s=>s.done).length") == 1)
    act('skip'); s = last(); check('V9. Saltar: vuelve a la serie, con el objetivo de hoy', s['end'] == 0 and s['big'] == '80 kg × 8' and s['sub'].startswith('Serie 2 de 3'), s)
    ev("()=>{const k=document.getElementById('kg_0_1');k.value='82.5';onSetInput(0,1)}"); check('V10. Si cambias el peso en la app, la ventana lo enseña', last()['big'] == '82,5 kg × 8', last())
    act('done'); act('skip')
    check('V11. …y guarda ese peso con las repeticiones objetivo', ev("()=>{const s=activeSess.exercises[0].sets[1];return s.kg===82.5&&s.reps===8}"))
    act('done'); s = last()
    check('V12. Acabado un ejercicio, anuncia el siguiente', s['ex'] == 'Ahora: Curl bíceps' and s['next'] == 'Luego serie 1 de 1 · 12,5 kg × 10', s)
    # RIR al volver: las tres series, de una en una
    ev("()=>{PL.mode({pip:true});navHome()}"); page.wait_for_timeout(100); ev("()=>PL.mode({pip:false})"); page.wait_for_timeout(200)
    q = lambda: ev("()=>document.getElementById('rir-ask').classList.contains('on')?document.getElementById('rir-ask-ex').textContent:''")
    a = q(); scr = ev("()=>curScr()"); ev("()=>chooseRir(2)"); b = q(); ev("()=>chooseRir(1)"); c = q(); ev("()=>chooseRir(0)"); d = q()
    check('V13. Al volver abre el entreno y pregunta el RIR de cada serie', scr == 'sess' and [x[-1:] for x in (a, b, c, d)] == ['1', '2', '3', ''], (scr, a, b, c, d))
    check('V14. …y lo apunta en su serie', ev("()=>activeSess.exercises[0].sets.map(s=>s.rpe)") == [8, 9, 10])
    act('skip'); act('done'); s = last()
    check('V15. Última serie hecha: avisa de que puedes finalizar, sin ✓', s['big'] == 'Hecho' and s['done'] is False and s['next'] == 'Última serie hecha', s)
    start([EX('Press banca', 'Pectoral', [{'kg': 80, 'reps': 8}] * 3)]); ev("()=>toggleDone(0,0)"); act('skip'); act('done'); ev("()=>{PL.mode({pip:true});PL.mode({pip:false})}"); a = q(); ev("()=>chooseRir(2)"); b = q(); ev("()=>chooseRir(2)")
    check('V14b. Si te fuiste sin contestar el RIR de una serie, también se pregunta al volver', a.endswith('1') and b.endswith('2') and q() == '', (a, b))
    # casos especiales
    start([EX('Press banca', 'Pectoral', [None, None])]); s = last()
    check('V16. Sin peso conocido no ofrece ✓', s['done'] is False and s['big'] == 'Serie 1 de 2' and 'Ábrela' in s['sub'], s)
    start([EX('Dominadas', 'Espalda', [{'reps': 10}])]); check('V17. Sin kilos enseña solo repeticiones', last()['big'] == '10 reps', last())
    start([EX('Curl bíceps', 'Bíceps', [{'kg': 12, 'reps': 10}, {'kg': 12, 'reps': 10}], ss='A'), EX('Extensión de tríceps', 'Tríceps', [{'kg': 20, 'reps': 12}, {'kg': 20, 'reps': 12}], ss='A')])
    act('done'); s1 = last(); act('done'); s2 = last()
    check('V18. Superserie: pasa a la pareja sin descanso y descansa al cerrar la vuelta', s1['ex'] == 'Extensión de tríceps' and s1['end'] == 0 and s2['end'] > 0 and 'Curl' in s2['ex'], (s1, s2))
    start([EX('Press banca', 'Pectoral', [{'kg': 80, 'reps': 8}, None], split=True)]); s0 = last(); act('done'); s1 = last(); act('skip'); act('done')
    check('V19. Descanso dividido: lado A y lado B', 'lado A' in s0['sub'] and 'lado B' in s1['next'] and ev("()=>activeSess.exercises[0].sets[0].done"), (s0, s1))
    start([EX('Press banca', 'Pectoral', [{'kg': 40, 'reps': 8, 'type': 'warmup'}, {'kg': 80, 'reps': 8}])]); s0 = last(); act('done')
    check('V20. El calentamiento se llama calentamiento y no pregunta RIR', s0['sub'].startswith('Calentamiento 1 de 1') and last()['next'].startswith('Luego serie 1 de 1') and ev("()=>pipPend.length") == 0, (s0, last()))
    n = ev("()=>PIP.length"); ev("()=>{persistActive();persistActive()}"); page.wait_for_timeout(150)
    check('V21. Si nada cambia no se envía nada', ev("()=>PIP.length") == n)
    ev("()=>{clearInterval(timerIv);activeSess=null;clearActiveStash();stopRest()}"); check('V22. Al terminar o cancelar se desactiva', last()['active'] is False)
    ev("()=>{activeSess={name:'x',exercises:[],editing:true};persistActive()}"); check('V23. Editando una sesión antigua no aparece', last()['active'] is False)
    check('Z1. Sin errores de JavaScript', not errors, errors[:3]); ctx.close()

print(f"\n{sum(res)}/{len(res)} OK"); sys.exit(0 if all(res) else 1)
