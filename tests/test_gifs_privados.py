"""Copia privada de las animaciones (Supabase Storage simulado).
Ejecutar: python tests/test_gifs_privados.py [-v]"""
import os, sys, threading, functools, http.server, socketserver, base64
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
VERBOSE = '-v' in sys.argv
res = []
def check(name, cond, extra=''):
    res.append(bool(cond))
    if VERBOSE or not cond: print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_address[1]}'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwH4QZYAwAR8oH+bv8XRsAAAAASUVORK5CYII=')

# Espacio de Supabase en memoria
MOCK = """()=>{window.F={};window.UP=[];window.DOWN=[];window.FAIL=null;
  const api={list:async(dir,o)=>({data:Object.keys(F).filter(k=>k.startsWith(dir+'/')).sort().slice(o.offset,o.offset+Math.min(o.limit,3)).map(k=>({name:k.slice(dir.length+1)})),error:null}),
    upload:async(p,b,o)=>{if(FAIL)return{error:{message:FAIL}};UP.push([p,b.type,o.upsert]);F[p]=b;return{error:null}},
    download:async p=>{DOWN.push(p);return F[p]?{data:F[p],error:null}:{data:null,error:{message:'not found'}}}};
  sbClient={storage:{from:n=>{window.BUCKET=n;return api}}};useSupabase=true;supabaseUser={id:'u1'};dlgConfirm=async()=>true;}"""
SEED = """()=>{GIF_DB=[1,2,3,4,5,6,7,8,9,10,11,12].map(i=>({i:String(i).padStart(4,'0'),n:'ex '+i,t:'abs',e:'cable',m:'m'+i}));GIF_AUTO={};
  db.templates=[{id:'t',name:'T',exercises:[{name:'X',muscle:'Abdominales',sets:3}]}];db.sessions=[];db.profile.gifMap={X:'0001',Y:'0002'};}"""

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        github = {'up': True, 'hits': []}
        def gh(r):
            github['hits'].append(r.request.url)
            if github['up']: r.fulfill(status=200, content_type='image/png', body=PNG, headers={'Access-Control-Allow-Origin': '*'})
            else: r.fulfill(status=404, body='', headers={'Access-Control-Allow-Origin': '*'})
        ctx.route('**/*.supabase.co/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
        ctx.route('**/raw.githubusercontent.com/**', gh)
        page = ctx.new_page(); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        ev = page.evaluate
        page.goto(BASE + '/index.html'); page.wait_for_timeout(1500)
        page.click('#btn-local'); page.wait_for_function("()=>!!GIF_DB"); page.wait_for_timeout(400)
        status = lambda: ev("()=>document.getElementById('gifcopy-status').textContent")
        ev(SEED); ev("()=>navTo('perfil')")
        page.click('#gifcopy-btn')
        check('P1. Sin cuenta, el botón lo explica y no copia nada', 'Inicia sesión' in status(), status())

        ev(MOCK); page.click('#gifcopy-btn'); page.wait_for_function("()=>!gifCopying")
        up = ev("()=>UP")
        check('P2. Copia todas las animaciones y miniaturas al espacio privado', len(up) == 24 and ev("()=>BUCKET") == 'animaciones' and len({u[0] for u in up}) == 24, len(up))
        check('P3. Cada archivo con su ruta y su tipo', ['videos/0001-m1.gif', 'image/gif', True] in up and ['images/0001-m1.jpg', 'image/jpeg', True] in up, up[:4])
        check('P4. Se pide con «?copia» (el service worker no la guarda en el móvil)', sum('?copia' in u for u in github['hits']) == 24)
        check('P5. Avisa al terminar', '12 animaciones están en tu copia' in status(), status())
        page.click('#gifcopy-btn'); page.wait_for_function("()=>!gifCopying")
        check('P6. Volver a pulsar no sube nada (aunque la lista venga por páginas)', len(ev("()=>UP")) == 24 and 'Ya tienes' in status(), status())

        ev("()=>{delete F['videos/0003-m3.gif'];UP.length=0}"); page.click('#gifcopy-btn'); page.wait_for_function("()=>!gifCopying")
        check('P7. Si falta alguna, solo sube la que falta', ev("()=>UP.map(u=>u[0])") == ['videos/0003-m3.gif'])

        ev("()=>{F={};UP.length=0;FAIL='new row violates row-level security policy'}"); github['hits'].clear()
        page.click('#gifcopy-btn'); page.wait_for_function("()=>!gifCopying")
        check('P8. Sin el SQL se para enseguida y dice qué falta', 'animaciones-privadas.sql' in status() and len(github['hits']) <= 8, (status(), len(github['hits'])))

        # GitHub deja de servirlas: se usa la copia
        ev("()=>{FAIL=null}"); page.click('#gifcopy-btn'); page.wait_for_function("()=>!gifCopying")
        ev("async()=>{await caches.delete('pp-gifs-v1');DOWN.length=0}"); github['up'] = False
        ev("()=>{const i=new Image();i.id='probe';document.body.appendChild(i);i.src=gifUrl(GIF_DB[4]);}")
        page.wait_for_function("()=>document.getElementById('probe').naturalWidth>0", timeout=5000)
        check('P9. Si GitHub falla, la imagen sale de tu copia', ev("()=>document.getElementById('probe').src.startsWith('blob:')&&DOWN.includes('videos/0005-m5.gif')"))
        check('P10. Y queda guardada en el móvil con la misma dirección', ev("async()=>!!await (await caches.open('pp-gifs-v1')).match(gifUrl(GIF_DB[4]))"))

        github['up'] = True; github['hits'].clear()
        ev("async()=>{await caches.delete('pp-gifs-v1');DOWN.length=0;await prefetchGifs(['X','Y'])}")
        check('P11. La precarga usa primero tu copia', ev("()=>DOWN.length") == 4 and not github['hits'], (ev("()=>DOWN"), github['hits']))
        ev("async()=>{await caches.delete('pp-gifs-v1');F={};await prefetchGifs(['X'])}")
        check('P12. Sin copia todavía, la precarga sigue usando GitHub', len(github['hits']) == 2, github['hits'])
        sw = open(os.path.join(ROOT, 'sw.js'), encoding='utf-8').read()
        check('P13. El service worker incluye el archivo nuevo y deja pasar «?copia»', "'./js/gifcopy.js'" in sw and "has('copia')" in sw)
        check('Z1. Sin errores de JavaScript', not errors, errors[:5])
        b.close()
finally:
    srv.shutdown()

print(f'\n{sum(res)}/{len(res)} OK'); sys.exit(0 if all(res) else 1)
