"""Niveles musculares: figura que crece por músculo, detalle al tocar, misión, racha, evolución y resumen al
terminar el entreno. Ejecutar: python tests/test_niveles.py [-v]"""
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
    if VERBOSE or not cond: print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    ctx.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=ns['IMG']))
    page = ctx.new_page(); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    ev = page.evaluate
    page.goto('file://' + os.path.join(ROOT, 'index.html')); page.wait_for_timeout(1200)
    page.click('#btn-local'); page.wait_for_timeout(800)
    # 7 semanas de press banca con las mismas marcas y una de mejora: a una sesión de subir
    ev('''()=>{db.sessions=[];db.profile.landmarks={Pectoral:{mev:8,mav:10,mrv:20}};
      const mk=(w,reps)=>({id:1000+w,date:PPCore.addDays(PPCore.mondayOf(todayStr()),-7*w),name:'Empuje',exercises:[{name:'Press banca',muscle:'Pectoral',sets:Array.from({length:10},()=>({kg:80,reps,rpe:9,done:true}))}]});
      for(let w=8;w>=2;w--)db.sessions.push(mk(w,8));db.sessions.push(mk(1,9));saveDB();navHome();}''')
    page.wait_for_timeout(300)
    check('N1. La portada enseña la misión y la racha', 'Misión' in page.inner_text('#lv-mini') and 'racha' in page.inner_text('#lv-mini'))
    page.click('#bn-vol'); page.wait_for_timeout(700)
    check('N2. Mapa con la figura nueva, frente y espalda', ev("()=>document.querySelectorAll('#body-wrap svg.lv-fig').length") == 2)
    check('N3. Pectoral en nivel 1 y bloqueado', 'N1' in page.inner_text('#lv-card .lv-row:has-text("Pectoral")') and '🔒' in page.inner_text('#lv-card .lv-row:has-text("Pectoral")'))
    ev("()=>document.querySelector('#body-wrap [data-id=\"f-chest\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))"); page.wait_for_timeout(200)
    t = page.inner_text('#lv-sel')
    check('N4. Al tocar el pecho dice qué falta', 'Pectoral' in t and 'Press banca' in t and '1/2' in t, t)
    d1 = ev("()=>document.querySelector('#body-wrap [data-id=\"f-chest\"]').getAttribute('d')")
    check('N5. La figura se colorea por el volumen de la semana', ev("()=>!!document.querySelector('#body-wrap [data-id=\"f-chest\"]').style.fill"))
    ev("()=>{startBlank();activeSess.exercises.push({name:'Press banca',muscle:'Pectoral',notes:'',sets:Array.from({length:10},()=>({kg:80,reps:9,rpe:9,done:true}))});renderSessExs();}")
    page.wait_for_timeout(300); ev("()=>finishSession()"); page.wait_for_timeout(2500)
    check('N6. Al terminar sale el resumen con la subida de nivel', ev("()=>document.getElementById('ov-lvl').classList.contains('on')") and 'Nivel 1 → 2' in page.inner_text('#lvl-body'), page.inner_text('#ov-lvl'))
    os.makedirs(os.path.join(HERE, 'shots'), exist_ok=True); page.screenshot(path=os.path.join(HERE, 'shots', 'niveles_resumen.png'))
    page.click('#ov-lvl button'); page.click('#bn-vol'); page.wait_for_timeout(700)
    d2 = ev("()=>document.querySelector('#body-wrap [data-id=\"f-chest\"]').getAttribute('d')")
    check('N7. El pecho dibujado ha crecido', d1 != d2)
    ev("()=>{const r=document.querySelector('#lv-evo input');r.value=0;r.dispatchEvent(new Event('input'))}"); page.wait_for_timeout(300)
    check('N8. La barra de evolución vuelve a la figura antigua', ev("()=>document.querySelector('#body-wrap [data-id=\"f-chest\"]').getAttribute('d')") != d2 and page.inner_text('#lv-evo-lbl') != 'Hoy')
    ev("()=>{const r=document.querySelector('#lv-evo input');r.value=r.max;r.dispatchEvent(new Event('input'))}"); page.wait_for_timeout(300)
    page.select_option('#lv-card .lv-mission select', 'Glúteos'); page.select_option('#lv-card .lv-streak select', '2'); page.wait_for_timeout(300)
    check('N9. La misión y el objetivo semanal se guardan', ev("()=>db.profile.lvFocus+'|'+db.profile.weekGoal") == 'Glúteos|2' and 'Glúteos' in page.inner_text('#lv-card .lv-mission'))
    ev('''()=>{db.sessions.push({id:1,date:todayStr(),name:'x',exercises:[{name:'<img src=x onerror=window.pwn=1>',muscle:'Pectoral',sets:[{kg:10,reps:10,done:true}]}]});lvToggle('Pectoral')}''')
    page.wait_for_timeout(400)
    check('N10. Un nombre con código no se ejecuta', not ev("()=>window.pwn"))
    page.click('#lv-card .lv-row:has-text("Glúteos")'); page.wait_for_timeout(200)
    page.screenshot(path=os.path.join(HERE, 'shots', 'niveles_volumen.png'), full_page=True)
    check('N11. Sin errores de JavaScript', not errors, errors[:3])
    b.close()
print(f'\n{sum(res)}/{len(res)} OK'); sys.exit(0 if all(res) else 1)
