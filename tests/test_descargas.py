"""Descargar el historial (Excel y JSON) en el navegador y en la app Android (plugin FileSave simulado).
Ejecutar: python tests/test_descargas.py [-v]"""
import base64, io, json, os, sys, zipfile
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

NATIVE = "window.SAVED=[];window.Capacitor={isNativePlatform:()=>true,Plugins:{FileSave:{save:async o=>{if(window.FAIL)throw new Error('sin espacio');SAVED.push(o);return{name:o.name}}}}}"
XL, JS = 'Descargar historial en Excel (.xlsx)', 'Descargar historial en JSON'

def open_app(p, init=None):
    ctx = p.chromium.launch().new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True)
    ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    ctx.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=ns['IMG']))
    if init: ctx.add_init_script(init)
    page = ctx.new_page(); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('file://' + os.path.join(ROOT, 'index.html')); page.wait_for_timeout(1200)
    page.click('#btn-local'); page.wait_for_timeout(800)
    page.evaluate(ns['MOCK']); page.evaluate(ns['SEED']); page.wait_for_timeout(400)
    page.click('#bn-perfil'); page.wait_for_timeout(300)
    return ctx, page, errors
def ok_xlsx(b):
    z = zipfile.ZipFile(io.BytesIO(b)); return z.testzip() is None and all(f'name="{h}"' in z.read('xl/workbook.xml').decode() for h in ('Historial', 'Resumen')) and len(z.read('xl/worksheets/sheet1.xml')) > 1000

with sync_playwright() as p:
    ctx, page, errors = open_app(p); n = page.evaluate('()=>db.sessions.length')
    check('D1. Los nombres de los botones son los pedidos', page.get_by_role('button', name=XL, exact=True).is_visible() and page.get_by_role('button', name=JS, exact=True).is_visible())
    check('D2. Restaurar está oculto', not page.locator('button', has_text='Restaurar').first.is_visible())
    with page.expect_download() as d: page.get_by_role('button', name=XL, exact=True).click()
    check('D3. Navegador: baja un Excel válido', d.value.suggested_filename.endswith('.xlsx') and ok_xlsx(open(d.value.path(), 'rb').read()))
    with page.expect_download() as d: page.get_by_role('button', name=JS, exact=True).click()
    check('D4. Navegador: baja el JSON con todas las sesiones', d.value.suggested_filename.endswith('.json') and len(json.load(open(d.value.path(), encoding='utf-8'))['db']['sessions']) == n)
    check('Z1. Sin errores (navegador)', not errors, errors[:3]); ctx.close()

    ctx, page, errors = open_app(p, NATIVE); ev = page.evaluate
    page.get_by_role('button', name=XL, exact=True).click(); page.wait_for_timeout(500)
    page.get_by_role('button', name=JS, exact=True).click(); page.wait_for_timeout(500)
    S = ev('()=>SAVED')
    check('D5. App: el Excel llega entero al plugin nativo', len(S) == 2 and S[0]['name'].endswith('.xlsx') and ok_xlsx(base64.b64decode(S[0]['data'])))
    j = json.loads(base64.b64decode(S[1]['data']).decode('utf-8')) if len(S) == 2 else {}
    check('D6. App: el JSON también, con sus acentos', S[1]['mime'] == 'application/json' and j['db'] == ev('()=>JSON.parse(JSON.stringify(db))'))
    check('D7. App: dice dónde se ha guardado', 'Guardado en Descargas' in ev("()=>document.getElementById('toast')?.textContent||''"))
    ev('()=>{window.FAIL=true}'); page.get_by_role('button', name=JS, exact=True).click(); page.wait_for_timeout(400)
    check('D8. App: si falla, lo dice', 'No se pudo guardar: sin espacio' in ev("()=>document.getElementById('toast')?.textContent||''"))
    ev("()=>{delete Capacitor.Plugins.FileSave;dlgConfirm=async m=>{window.MSG=m;return false}}"); page.get_by_role('button', name=XL, exact=True).click(); page.wait_for_timeout(400)
    check('D9. App antigua, sin el plugin: avisa de que hay que actualizarla', 'actualizar la app' in (ev('()=>window.MSG') or ''))
    check('Z2. Sin errores (app)', not errors, errors[:3]); ctx.close()

print(f"\n{sum(res)}/{len(res)} OK"); sys.exit(0 if all(res) else 1)
