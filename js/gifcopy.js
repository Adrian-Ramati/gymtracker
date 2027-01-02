// gifcopy.js — Copia privada de las animaciones en Supabase Storage (espacio «animaciones», solo tu usuario).
// Requiere sql/2027-01-02-animaciones-privadas.sql. La copia se lanza en Perfil → Datos y backup.
// Las URL no cambian: si GitHub deja de servir una imagen, se pide a tu copia y se guarda en la misma caché
// del móvil (pp-gifs-v1), con la misma clave.
const GIF_BUCKET='animaciones';
const GIF_BLOBS=new Map();
let gifCopying=false;
const gifPath=u=>String(u).startsWith(GIF_BASE)?String(u).slice(GIF_BASE.length).split('?')[0]:null;
const gifType=p=>p.endsWith('.gif')?'image/gif':'image/jpeg';
const gifSession=()=>!!(useSupabase&&supabaseUser&&sbClient?.storage);
const gifResponse=b=>new Response(b,{headers:{'Content-Type':b.type||'image/gif'}});

async function gifPrivate(url){
  const p=gifPath(url);if(!p||!gifSession())return null;
  try{const {data,error}=await sbClient.storage.from(GIF_BUCKET).download(p);return error?null:data;}catch(e){return null;}
}
// Para la precarga: primero tu copia y, si no la tienes, GitHub
async function gifFetch(url){
  const b=await gifPrivate(url);
  return b?gifResponse(b):fetch(url,{mode:'cors'});
}
// Una imagen que no carga: caché del móvil y, si no, tu copia
async function gifRescue(img){
  const url=img.src;if(!gifPath(url))return;
  let local=GIF_BLOBS.get(url);
  if(!local){
    let b=null,c=null;
    try{c=await caches.open(GIF_CACHE);const hit=await c.match(url);if(hit?.ok)b=await hit.blob();}catch(e){}
    if(!b){b=await gifPrivate(url);if(b&&c){try{await c.put(url,gifResponse(b));}catch(e){}}}
    if(!b)return;
    local=URL.createObjectURL(b);GIF_BLOBS.set(url,local);
  }
  if(img.src===url)img.src=local;
}
document.addEventListener('error',e=>{if(e.target?.tagName==='IMG')gifRescue(e.target);},true);

// ─── Copiar todas a tu espacio ──────────────────────────────────────
function gifCopyStatus(t){const el=document.getElementById('gifcopy-status');if(el)el.textContent=t;}
const gifNum=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
async function gifListed(dir){
  const have=[];
  for(;;){
    const {data,error}=await sbClient.storage.from(GIF_BUCKET).list(dir,{limit:1000,offset:have.length});
    if(error)throw error;
    if(!data?.length)return have.map(n=>`${dir}/${n}`);
    data.forEach(f=>have.push(f.name));
  }
}
async function gifCopyOne(url){
  // «?copia»: el service worker no la guarda en el móvil (si no, echaría de la caché las de tus rutinas)
  const r=await fetch(url+'?copia',{mode:'cors',cache:'no-store'});
  if(!r.ok)throw new Error('GitHub respondió '+r.status);
  const p=gifPath(url);
  // El tipo se fija en el propio Blob: es el que usa Supabase al subirlo
  const body=new Blob([await r.arrayBuffer()],{type:gifType(p)});
  const {error}=await sbClient.storage.from(GIF_BUCKET).upload(p,body,{contentType:body.type,upsert:true});
  if(error)throw error;
}
async function gifCopyAll(){
  if(gifCopying)return;
  if(!gifSession()){gifCopyStatus('Inicia sesión con tu cuenta para guardar tu copia.');return;}
  if(!GIF_DB){gifCopyStatus('Las animaciones aún se están cargando. Prueba en unos segundos.');return;}
  gifCopying=true;
  const btn=document.getElementById('gifcopy-btn');if(btn)btn.disabled=true;
  let lock=null;
  try{
    gifCopyStatus('Comprobando qué tienes ya…');
    const have=new Set([...await gifListed('videos'),...await gifListed('images')]);
    const all=GIF_DB.flatMap(e=>[gifThumb(e),gifUrl(e)]);
    const todo=all.filter(u=>!have.has(gifPath(u)));
    const total=GIF_DB.length,count=()=>GIF_DB.filter(e=>have.has(gifPath(gifUrl(e)))).length;
    if(!todo.length){gifCopyStatus(`✓ Ya tienes las ${gifNum(total)} animaciones en tu copia privada.`);return;}
    if(!await dlgConfirm('Se copian las animaciones a tu espacio privado (hasta unos 140 MB de bajada y otros tantos de subida). Mejor con wifi y dejando la app abierta.')){gifCopyStatus('');return;}
    try{lock=await navigator.wakeLock?.request('screen');}catch(e){}
    let next=0,fails=0,streak=0,stop=null,gifs=count();
    const worker=async()=>{
      while(next<todo.length&&!stop){
        const u=todo[next++];
        try{await gifCopyOne(u);have.add(gifPath(u));streak=0;if(u.endsWith('.gif'))gifs++;}
        catch(e){fails++;if(++streak>=8||/row-level security|bucket not found/i.test(e?.message||''))stop=e;}
        gifCopyStatus(`Copiando… ${gifNum(gifs)} de ${gifNum(total)}`);
      }
    };
    await Promise.all([worker(),worker(),worker(),worker()]);
    if(stop&&/row-level security|bucket not found/i.test(stop.message||''))gifCopyStatus('Falta preparar Supabase: ejecuta sql/2027-01-02-animaciones-privadas.sql y vuelve a pulsar.');
    else if(stop)gifCopyStatus(`Se ha parado (${stop.message||'sin conexión'}). Llevas ${gifNum(count())} de ${gifNum(total)}; vuelve a pulsar para seguir.`);
    else if(fails)gifCopyStatus(`Copiadas ${gifNum(count())} de ${gifNum(total)}. Vuelve a pulsar para reintentar lo que falta.`);
    else gifCopyStatus(`✓ Las ${gifNum(total)} animaciones están en tu copia privada.`);
  }catch(e){
    gifCopyStatus('No se ha podido copiar: '+(e?.message||'sin conexión'));
  }finally{
    gifCopying=false;if(btn)btn.disabled=false;
    try{lock?.release();}catch(e){}
  }
}
