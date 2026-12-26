// scripts/weekly-report.mjs
// Informe semanal Peak Physique — PDF (tema oscuro, logo, badges, tablas con píldoras,
// gráfico con línea de media, ranking de e1RM) + análisis IA en el email.
// Se ejecuta desde GitHub Actions (ver .github/workflows/weekly-report.yml).

import { createClient } from '@supabase/supabase-js';
import PDFDocument from 'pdfkit';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { LOGO_BASE64 } from './logo.js';
import PPCore from '../js/core.js'; // misma lógica que la app: e1RM, músculos, secundarios, mesociclos, índice

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Paleta (tema oscuro de la app) ──────────────────────────────────────────
const C = {
  bg: '#0a0a0a', card: '#141414', card2: '#1a1a1a', line: '#262626', text: '#f2f2f2',
  dim: '#9ca3af', faint: '#6b7280', blue: '#4f8ef7', green: '#34d399',
  red: '#f87171', amber: '#fbbf24',
};
const MUSCLE_COLOR = {
  'Pectoral':'#4f8ef7','Espalda':'#22d3ee','Tríceps':'#ef4444','Bíceps':'#f472b6',
  'Glúteos':'#14b8a6','Isquiosurales':'#86efac','Cuádriceps':'#4ade80','Gemelos':'#a78bfa',
  'Deltoides anterior':'#fbbf24','Deltoides lateral':'#fb923c','Deltoides posterior':'#d946ef',
  'Sóleo':'#7c6ee6','Aductores':'#9ca3af','Abductores':'#6b7280','Trapecio':'#22d3ee',
  'Antebrazo':'#f472b6','Abdomen':'#86efac','Gemelo/Sóleo':'#a78bfa',
};
const mColor = (m) => MUSCLE_COLOR[m] || C.blue;

// ─── Landmarks MEV/MAV/MRV (mismos valores por defecto que la app) ──────────
// Landmarks de Israetel (MEV/MAV, series/semana) — grupos agregados según tabla del usuario.
const ISRAETEL_LANDMARKS = {
  'Cuádriceps':       { mevLo: 8,  mevHi: 12, mavLo: 12, mavHi: 18 },
  'Isquios':          { mevLo: 6,  mevHi: 10, mavLo: 10, mavHi: 16 },
  'Glúteos':          { mevLo: 0,  mevHi: 4,  mavLo: 4,  mavHi: 12 },
  'Pectoral':         { mevLo: 10, mevHi: 12, mavLo: 12, mavHi: 20 },
  'Espalda':          { mevLo: 10, mevHi: 14, mavLo: 14, mavHi: 22 },
  'Deltoides':        { mevLo: 6,  mevHi: 8,  mavLo: 16, mavHi: 22 },
  'Bíceps':           { mevLo: 8,  mevHi: 14, mavLo: 14, mavHi: 20 },
  'Tríceps':          { mevLo: 6,  mevHi: 10, mavLo: 10, mavHi: 14 },
  'Trapecio':         { mevLo: 1,  mevHi: 12, mavLo: 12, mavHi: 20 },
  'Gemelos y Sóleo':  { mevLo: 8,  mevHi: 12, mavLo: 12, mavHi: 16 },
  'Core':             { mevLo: 1,  mevHi: 15, mavLo: 16, mavHi: 20 },
};
// Mapa de los nombres de músculo de la app -> grupo agregado de Israetel
function israetelGroup(m) {
  const map = {
    'Cuádriceps':'Cuádriceps', 'Isquiosurales':'Isquios', 'Isquiotibiales':'Isquios',
    'Glúteos':'Glúteos', 'Pectoral':'Pectoral', 'Espalda':'Espalda', 'Trapecio':'Trapecio',
    'Deltoides anterior':'Deltoides', 'Deltoides lateral':'Deltoides', 'Deltoides posterior':'Deltoides',
    'Hombro posterior':'Deltoides', 'Bíceps':'Bíceps', 'Tríceps':'Tríceps',
    'Gemelos':'Gemelos y Sóleo', 'Sóleo':'Gemelos y Sóleo', 'Gemelo/Sóleo':'Gemelos y Sóleo',
    'Abdomen':'Core',
  };
  return map[m] || null; // Aductores/Abductores/Antebrazo no están en la tabla de Israetel -> se omiten
}
function volumenEstado(series, lm) {
  if (series < lm.mevLo) return { estado: 'Bajo MEV', color: 'rojo', emoji: '🔴' };
  if (series < lm.mavLo) return { estado: 'En MEV', color: 'naranja', emoji: '🟠' };
  return { estado: 'En MAV', color: 'verde', emoji: '🟢' };
}

// ─── 2. Env + cliente Supabase ───────────────────────────────────────────────
const {
  SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_USER_ID,
  RESEND_API_KEY, REPORT_EMAIL_TO, REPORT_EMAIL_FROM,
  ANTHROPIC_API_KEY,
} = process.env;

// Modo prueba: REPORT_DRY_RUN=1 + REPORT_FIXTURE=datos.json → no lee Supabase, no llama a la IA ni envía
// el email; deja el HTML y el PDF en scripts/out/. REPORT_NOW fija la fecha (para pruebas).
const DRY = process.env.REPORT_DRY_RUN === '1';
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY, REPORT_EMAIL_TO, REPORT_EMAIL_FROM, ANTHROPIC_API_KEY }))
  if (!v && !DRY) { console.error(`Falta la variable ${k}`); process.exit(1); }

const supabase = DRY ? null : createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

// ─── 3. Semanas lunes→domingo (hora Madrid), con offset opcional ────────────
function madridYMD(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
// El cron (domingo 23:30 UTC) se ejecuta ya en lunes en Madrid: restando 6 h se informa de la
// semana que acaba de terminar y no de la nueva, que aún está vacía.
const NOW = process.env.REPORT_NOW ? new Date(process.env.REPORT_NOW) : new Date();
const todayYMD = madridYMD(new Date(NOW.getTime() - 6 * 3600 * 1000));
const [ty, tm, td] = todayYMD.split('-').map(Number);
const todayMid = new Date(Date.UTC(ty, tm - 1, td));
const dow = todayMid.getUTCDay();
const daysSinceMonday = (dow + 6) % 7;
const weekOffset = Number(process.env.WEEK_OFFSET || 0);

const monThis = new Date(todayMid); monThis.setUTCDate(todayMid.getUTCDate() - daysSinceMonday + weekOffset * 7);
const sunThis = new Date(monThis); sunThis.setUTCDate(monThis.getUTCDate() + 6);
const monPrev = new Date(monThis); monPrev.setUTCDate(monThis.getUTCDate() - 7);
const sunPrev = new Date(monPrev); sunPrev.setUTCDate(monPrev.getUTCDate() + 6);
const mon4 = new Date(monThis); mon4.setUTCDate(monThis.getUTCDate() - 28);

const ymd = (d) => d.toISOString().slice(0, 10);
const wkThis = { start: ymd(monThis), end: ymd(sunThis) };
const wkPrev = { start: ymd(monPrev), end: ymd(sunPrev) };
const win4 = { start: ymd(mon4), end: ymd(sunPrev) };

// ─── 4. Cargar sesiones ──────────────────────────────────────────────────────
let sessions = [], profileRow = null, biometrics = [];
if (DRY) {
  const fx = JSON.parse(readFileSync(process.env.REPORT_FIXTURE, 'utf8'));
  sessions = fx.sessions || []; profileRow = fx.profile || null; biometrics = fx.biometrics || [];
} else {
  let query = supabase.from('sessions').select('*').order('date', { ascending: true });
  if (SUPABASE_USER_ID) query = query.eq('user_id', SUPABASE_USER_ID);
  const { data: allSessions, error } = await query;
  if (error) { console.error('Error Supabase:', error.message); process.exit(1); }
  sessions = allSessions || [];
  // Rutinas y ajustes (landmarks, músculos secundarios, mesociclos) para el índice de hipertrofia
  if (SUPABASE_USER_ID) {
    let r = await supabase.from('profiles').select('templates,settings').eq('id', SUPABASE_USER_ID).single();
    if (r.error) r = await supabase.from('profiles').select('templates').eq('id', SUPABASE_USER_ID).single(); // sin columna settings
    if (!r.error) profileRow = r.data;
    else console.warn('No se pudo leer el perfil (el índice usará valores por defecto):', r.error.message);
    // Biometría diaria (sueño, pulso en reposo, HRV, check-in) para la modulación β del IHO; la tabla puede no existir aún
    const b = await supabase.from('biometric_daily').select('*').eq('user_id', SUPABASE_USER_ID).gte('day', new Date(Date.now() - 100 * 864e5).toISOString().slice(0, 10));
    if (!b.error) biometrics = (b.data || []).map(x => ({ date: x.day, hrv: x.hrv_rmssd_ms, rhr: x.resting_hr_bpm, sleepMin: x.sleep_min,
      subj: x.checkin?.v === 2 ? x.checkin : (x.subj_sleep || x.subj_soreness || x.subj_energy) ? { sleep: x.subj_sleep, soreness: x.subj_soreness, energy: x.subj_energy } : null }));
  }
}
sessions.forEach(s => { if (typeof s.exercises === 'string') s.exercises = JSON.parse(s.exercises); if (s.meta?.plannedSets) s.plannedSets = s.meta.plannedSets; });
PPCore.canonExList(sessions); // ejercicios renombrados: historial antiguo y nuevo se cuentan juntos
const profile = { ...(profileRow?.settings || {}) };
if (profile.secMap) profile.secMap = PPCore.canonExKeys(profile.secMap, true);
const templates = profileRow?.templates || [];
PPCore.canonExList(templates);
// e1RM con la misma tabla que la app (los best_e1rm antiguos se guardaron con Epley)
sessions.forEach(s => (s.exercises || []).forEach(ex => {
  const rms = (ex.sets || []).filter(x => x.kg && x.reps && PPCore.isE1Set(x)).map(x => PPCore.calcE1RM(x.kg, x.reps, x.rpe)).filter(Boolean);
  ex.best_e1rm = rms.length ? Math.max(...rms) : null;
}));

const inRange = (s, r) => s.date >= r.start && s.date <= r.end;
const sThis = sessions.filter(s => inRange(s, wkThis));
const sPrev = sessions.filter(s => inRange(s, wkPrev));
const s4 = sessions.filter(s => inRange(s, win4));

// ─── 5. e1RM ─────────────────────────────────────────────────────────────────
const calcE1RM = PPCore.calcE1RM; // tabla RTS, igual que en la app
function normMuscle(m) { return PPCore.normMuscle(m) || 'Otro'; }

// ─── 6. Volumen por músculo ──────────────────────────────────────────────────
// Series de trabajo (sin calentamientos); los músculos secundarios suman 0,5 por serie, como en la app.
function volByMuscle(list) {
  const v = {};
  list.forEach(s => (s.exercises || []).forEach(ex => {
    const n = (ex.sets || []).filter(PPCore.isWorkSet).length;
    PPCore.credits(profile, ex).forEach(({ m, w }) => { v[m] = (v[m] || 0) + n * w; });
  }));
  Object.keys(v).forEach(k => { v[k] = Math.round(v[k] * 10) / 10; });
  return v;
}
const workSets = list => list.reduce((a, s) => a + (s.exercises || []).reduce((b, ex) => b + (ex.sets || []).filter(PPCore.isWorkSet).length, 0), 0);
const volThis = volByMuscle(sThis);
const volPrev = volByMuscle(sPrev);
const vol4raw = volByMuscle(s4);
const vol4avg = {}; Object.keys(vol4raw).forEach(m => vol4avg[m] = Math.round((vol4raw[m] / 4) * 10) / 10);
const allMuscles = [...new Set([...Object.keys(volThis), ...Object.keys(volPrev), ...Object.keys(vol4avg)])]
  .sort((a, b) => (volThis[b] || 0) - (volThis[a] || 0));
const totalThis = workSets(sThis);
const totalPrev = workSets(sPrev);
const total4avg = Math.round(workSets(s4) / 4 * 10) / 10;

// (trendGlyphs definida más abajo junto a las utilidades de dibujo)

// ─── 7. Mejor set por ejercicio en una semana ────────────────────────────────
function bestPerExercise(list) {
  const out = {};
  list.forEach(s => (s.exercises || []).forEach(ex => {
    (ex.sets || []).filter(PPCore.isE1Set).forEach(st => {
      const rm = calcE1RM(st.kg, st.reps, st.rpe);
      if (!rm) return;
      if (!out[ex.name] || rm > out[ex.name].e1rm) out[ex.name] = { e1rm: rm, kg: st.kg, reps: st.reps, rpe: st.rpe, muscle: normMuscle(ex.muscle) };
    });
  }));
  return out;
}
const exThis = bestPerExercise(sThis);
const exPrev = bestPerExercise(sPrev);

// ─── 8. PRs de la semana ──────────────────────────────────────────────────────
const bestBefore = {};
sessions.filter(s => s.date < wkThis.start).forEach(s => (s.exercises || []).forEach(ex => {
  (ex.sets || []).filter(PPCore.isE1Set).forEach(st => { const rm = calcE1RM(st.kg, st.reps, st.rpe); if (rm && rm > (bestBefore[ex.name] || 0)) bestBefore[ex.name] = rm; });
}));
const prs = [];
Object.entries(exThis).forEach(([name, d]) => {
  const prev = bestBefore[name] || 0;
  if (d.e1rm > prev) prs.push({ name, prev, val: d.e1rm, diff: Math.round((d.e1rm - prev) * 10) / 10, muscle: d.muscle });
});
prs.sort((a, b) => b.diff - a.diff);

// ─── 9. Comparativa de ejercicios (esta semana) ──────────────────────────────
const exNames = Object.keys(exThis).sort((a, b) => a.localeCompare(b, 'es'));
const exCompare = exNames.map(name => {
  const t = exThis[name], p = exPrev[name] || null;
  const diff = p ? Math.round((t.e1rm - p.e1rm) * 10) / 10 : null;
  return { name, muscle: t.muscle, thisW: t, prevW: p, diff };
});
const ranked = exCompare.filter(e => e.diff !== null).sort((a, b) => b.diff - a.diff);

// ─── 10. Historial reciente por ejercicio (contexto para la IA) ─────────────
function recentHistory(name, n = 6) {
  return sessions
    .filter(s => (s.exercises || []).some(e => e.name === name))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, n)
    .reverse()
    .map(s => {
      const ex = s.exercises.find(e => e.name === name);
      const best = (ex.sets || []).filter(PPCore.isE1Set).reduce((acc, st) => {
        const rm = calcE1RM(st.kg, st.reps, st.rpe);
        return rm && (!acc || rm > acc.rm) ? { rm, kg: st.kg, reps: st.reps, rpe: st.rpe } : acc;
      }, null);
      return { date: s.date, ...best };
    })
    .filter(h => h.rm);
}

// ─── 10b. Índice de hipertrofia (misma fórmula que la app) ──────────────────
const hiEnd = wkThis.end < todayYMD ? wkThis.end : todayYMD;
const HI = PPCore.computeHyperIndex({ sessions, templates, profile, biometrics, end: hiEnd });
const HIprev = PPCore.computeHyperIndex({ sessions, templates, profile, biometrics, end: PPCore.addDays(hiEnd, -7) });
// Historial del IHO (tabla iho_snapshots del modelo v2; si aún no existe, se ignora)
if (!DRY && SUPABASE_USER_ID && HI.score != null) {
  const comps = Object.fromEntries(Object.entries(HI.comp).map(([k, c]) => [k, c.score == null ? null : Math.round(c.score * 10) / 10]));
  const { error } = await supabase.from('iho_snapshots').upsert({ user_id: SUPABASE_USER_ID, window_end: hiEnd, model_version: PPCore.IHO_VERSION,
    score: HI.score, label: HI.label, risk: HI.risk, components: { ...comps, beta: HI.beta, phi: HI.phi, readiness: HI.readiness } });
  if (error) console.warn('No se guardó el historial del IHO (¿falta sql/2026-10-25-modelo-v2.sql?):', error.message);
}
const stripTags = t => t.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function hyperIndexHtml() {
  if (HI.score == null) return `<p style="color:#9ca3af">Índice de hipertrofia: hacen falta al menos 2 sesiones en las últimas 4 semanas.</p>`;
  const L = PPCore.hiLabel(HI.score, HI.risk), d = HIprev.score != null ? HI.score - HIprev.score : null;
  const bars = Object.keys(PPCore.HI_W).map(k => {
    const c = HI.comp[k], s = c?.score, w = s == null ? 0 : Math.round(s), col = s == null ? '#6b7280' : PPCore.hiLabel(s).c;
    return `<tr><td style="padding:3px 8px 3px 0;color:#d1d5db;font-size:12px;white-space:nowrap">${PPCore.HI_NAMES[k]}</td>
      <td style="padding:3px 0;width:100%"><div style="background:#262626;border-radius:3px;height:6px"><div style="width:${w}%;background:${col};height:6px;border-radius:3px"></div></div></td>
      <td style="padding:3px 0 3px 8px;color:${col};font-size:12px;font-weight:700;text-align:right">${s == null ? '—' : w}</td></tr>`;
  }).join('');
  return `<h2 style="color:#a855f7;margin:0 0 8px;font-size:17px">Índice de hipertrofia optimizado (IHO)</h2>
    <table style="border-collapse:collapse;margin-bottom:6px"><tr>
      <td style="font-size:42px;font-weight:800;color:${L.c};padding-right:14px;line-height:1">${HI.score}</td>
      <td style="font-size:13px;color:#f2f2f2"><strong style="color:${L.c}">${L.t}</strong>${d == null ? '' : d === 0 ? ' · igual que la semana anterior' : ` · <span style="color:${d > 0 ? '#34d399' : '#f87171'}">${d > 0 ? '▲ +' : '▼ '}${d}</span> vs semana anterior`}<br>
        <span style="color:#9ca3af;font-size:12px">Últimos 28 días (${fmtDate(HI.start)} — ${fmtDate(HI.end)}) · ${HI.sessions} sesiones${HI.deloadSessions ? ` · ${HI.deloadSessions} de descarga excluidas` : ''}</span></td></tr></table>
    <table style="width:100%;border-collapse:collapse;margin:6px 0 10px">${bars}</table>
    <p style="margin:8px 0 4px;color:#9ca3af;font-size:12px;text-transform:uppercase">Qué cambiar</p>
    <ol style="margin:0;padding-left:20px;line-height:1.5;font-size:13px">${HI.recs.slice(0, 3).map(r => `<li style="margin-bottom:6px">${r.t}</li>`).join('')}</ol>`;
}

// ─── 11. Leer notas de feedback del usuario ──────────────────────────────────
let coachNotes = '';
try { coachNotes = readFileSync(join(__dirname, 'coach-notes.md'), 'utf8'); }
catch { coachNotes = '(sin notas)'; }

// ─── 12. Payload de datos para la IA ─────────────────────────────────────────
const volumenIsraetel = Object.keys(ISRAETEL_LANDMARKS).map(grupo => {
  // Suma el volumen de esta semana de todos los músculos de la app que caen en este grupo agregado
  let series = 0;
  allMuscles.forEach(m => { if (israetelGroup(m) === grupo) series += (volThis[m] || 0); });
  const lm = ISRAETEL_LANDMARKS[grupo];
  const est = volumenEstado(series, lm);
  return { grupo, series, mev: `${lm.mevLo}-${lm.mevHi}`, mav: `${lm.mavLo}-${lm.mavHi}`, estado: est.estado, emoji: est.emoji };
}).filter(v => v.series > 0 || true); // incluye todos los grupos de la tabla, aunque estén a 0

const aiPayload = {
  semana: `${wkThis.start} a ${wkThis.end}`,
  volumen_semanal_israetel: volumenIsraetel,
  ejercicios_esta_semana: exNames.map(name => ({ nombre: name, musculo: exThis[name].muscle, historial_reciente: recentHistory(name) })),
  prs_esta_semana: prs,
  indice_hipertrofia: HI.score == null ? null : {
    puntuacion: HI.score, etiqueta: HI.label, beta: Math.round(HI.beta * 1000) / 1000, fatiga_phi: Math.round(HI.phi * 10) / 10, riesgo: HI.risk,
    componentes: Object.fromEntries(Object.entries(HI.comp).map(([k, c]) => [PPCore.HI_NAMES[k], c.score == null ? null : Math.round(c.score)])),
    recomendaciones: HI.recs.slice(0, 3).map(r => stripTags(r.t)),
  },
};

// ─── 13. Prompt del entrenador (3 secciones) ─────────────────────────────────
const SYSTEM_PROMPT = `Eres un entrenador personal y especialista en hipertrofia. Analiza el entrenamiento de la semana y responde en el formato EXACTO de abajo. Sé extremadamente breve: prioriza tablas markdown compactas sobre texto corrido, no repitas números que ya están en la tabla, sin frases de relleno ni ánimo genérico. Cada celda de comentario: máximo 8-10 palabras. Responde en español.

MARCO — Double Progression: la meta es llegar al techo del rango de reps en todas las series manteniendo la carga y RIR 1-2; al lograrlo, sube el peso la próxima sesión. Si un ejercicio no progresa en reps ni peso en 3-4 sesiones, o la progresión es errática, marca CAMBIAR.

FORMATO DE SALIDA (usa exactamente esta estructura, con ## para cada título):

## 1. Análisis de Progresión (Double Progression)
Tabla markdown con columnas: Ejercicio | Tendencia e1RM | Comentario
- "Tendencia e1RM": el cambio en kg (ej. "+3.2 kg", "-1 kg", "0 kg") a partir del historial reciente dado.
- "Comentario": empieza con **MANTENER**, **VIGILAR** o **CAMBIAR** en negrita. Si es VIGILAR o CAMBIAR, añade la razón en 5-8 palabras tras dos puntos. Si es MANTENER, no hace falta razón.
Una fila por ejercicio trabajado esta semana.

## 2. Volumen Semanal
Tabla markdown con columnas: Grupo | Series | MEV | MAV | Estado
Usa directamente los datos de "volumen_semanal_israetel" del JSON (grupo, series, mev, mav, emoji+estado ya calculados) — no recalcules ni reinterpretes el estado, cópialo tal cual viene.

## 3. Notas de sustitución
SOLO incluye esta sección si al menos un ejercicio en la sección 1 recibió **CAMBIAR**. Si no hay ninguno, omite la sección 3 por completo (no escribas el título ni nada). Si hay alguno, para cada ejercicio a cambiar: 1-2 frases con qué tipo de ejercicio sustituto buscar y por qué (variación de ángulo/agarre/perfil de resistencia), sin necesidad de nombrar un ejercicio concreto de una base de datos.

NOTAS DEL USUARIO (prioridad sobre el enfoque por defecto):
${coachNotes}`;

// ─── 14. Llamar a la API de Claude ───────────────────────────────────────────
let aiAnalysisMarkdown = DRY ? '_(Modo prueba: sin análisis de la IA.)_' : null;
let aiErrorDetail = null;
if (!DRY) try {
  const aiResp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-5',
      max_tokens: 4500,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Datos de la semana (JSON):\n${JSON.stringify(aiPayload, null, 2)}` }],
    }),
  });
  const rawText = await aiResp.text();
  if (!aiResp.ok) {
    aiErrorDetail = `HTTP ${aiResp.status}: ${rawText.slice(0, 300)}`;
    console.error('Error API Anthropic:', aiErrorDetail);
  } else {
    const aiData = JSON.parse(rawText);
    const textBlock = (aiData.content || []).find(b => b.type === 'text');
    aiAnalysisMarkdown = textBlock?.text || null;
    if (!aiAnalysisMarkdown) { aiErrorDetail = `Sin bloque de texto (stop_reason: ${aiData.stop_reason}): ${rawText.slice(0, 300)}`; }
  }
} catch (e) {
  aiErrorDetail = `Excepción: ${e.message}`;
  console.error('Fallo llamando a la API de Anthropic:', e);
}
if (!aiAnalysisMarkdown) {
  console.error('DETALLE DEL FALLO DE IA (revisar):', aiErrorDetail);
  aiAnalysisMarkdown = `_(No se pudo generar el análisis de la IA esta semana. Detalle técnico: ${aiErrorDetail || 'desconocido'}. El resto del informe sigue disponible en el PDF adjunto.)_`;
}

function mdToHtml(md) {
  const lines = md.split('\n');
  let html = '', inList = false, i = 0;
  const isTableRow = (l) => l.trim().startsWith('|') && l.trim().endsWith('|');
  const isSepRow = (l) => /^\|[\s:|-]+\|$/.test(l.trim());
  while (i < lines.length) {
    let line = lines[i].trim();
    if (!line) { if (inList) { html += '</ul>'; inList = false; } i++; continue; }
    if (line.startsWith('## ')) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<h3 style="color:#4f8ef7;margin:18px 0 8px;font-size:14px">${line.slice(3)}</h3>`;
      i++; continue;
    }
    // Tabla markdown: fila de cabecera + fila separadora (---|---) + filas de datos
    if (isTableRow(line) && lines[i + 1] && isSepRow(lines[i + 1])) {
      const headerCells = line.split('|').slice(1, -1).map(c => c.trim());
      i += 2;
      const bodyRows = [];
      while (i < lines.length && isTableRow(lines[i])) {
        bodyRows.push(lines[i].split('|').slice(1, -1).map(c => c.trim()));
        i++;
      }
      html += '<table style="width:100%;border-collapse:collapse;margin:8px 0;font-size:12px">';
      html += '<tr>' + headerCells.map(h => `<th style="text-align:left;padding:5px 8px;border-bottom:1px solid #262626;color:#9ca3af;font-size:10px;text-transform:uppercase">${h}</th>`).join('') + '</tr>';
      bodyRows.forEach(row => {
        html += '<tr>' + row.map(c => `<td style="padding:5px 8px;border-bottom:1px solid #1a1a1a;vertical-align:top">${boldify(c)}</td>`).join('') + '</tr>';
      });
      html += '</table>';
      continue;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) { html += '<ul style="margin:4px 0;padding-left:20px">'; inList = true; }
      html += `<li style="margin-bottom:4px">${boldify(line.slice(2))}</li>`;
      i++; continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    html += `<p style="margin:6px 0;line-height:1.5">${boldify(line)}</p>`;
    i++;
  }
  if (inList) html += '</ul>';
  return html;
}
function boldify(t) { return t.replace(/\*\*(.+?)\*\*/g, '<strong style="color:#f2f2f2">$1</strong>'); }

// ─── 15. Utilidades de dibujo PDF ────────────────────────────────────────────
function fmtDate(str) { const [y, m, d] = str.split('-'); return `${d}/${m}/${y}`; }
const logoBuffer = Buffer.from(LOGO_BASE64, 'base64');

const doc = new PDFDocument({ size: 'A4', margin: 40 });
const chunks = [];
const pdfDone = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
doc.on('data', c => chunks.push(c));

const PW = doc.page.width, PH = doc.page.height, M = 40;
const CW = PW - M * 2;

function paintBg() { doc.save().rect(0, 0, PW, PH).fill(C.bg).restore(); }
paintBg();

function pill(x, y, txt, color, fontSize = 6.5) {
  doc.font('Helvetica-Bold').fontSize(fontSize);
  const w = doc.widthOfString(txt) + 10;
  doc.save().roundedRect(x, y, w, 12, 6).fillOpacity(0.18).fill(color).restore();
  doc.fillOpacity(1).fillColor(color).text(txt, x + 5, y + 3, { width: w - 10, align: 'center' });
  return w;
}
function triArrow(x, y, dir, color, size = 3.5) {
  doc.save();
  if (dir === 'up') { doc.moveTo(x, y - size).lineTo(x - size, y + size).lineTo(x + size, y + size); }
  else { doc.moveTo(x, y + size).lineTo(x - size, y - size).lineTo(x + size, y - size); }
  doc.closePath().fill(color).restore();
}
function trendGlyphs(curr, prev) {
  if (prev === 0 && curr > 0) return { dir: 'up', double: true, c: C.green };
  if (curr === 0 && prev > 0) return { dir: 'down', double: true, c: C.red };
  if (curr > prev) return { dir: 'up', double: false, c: C.green };
  if (curr < prev) return { dir: 'down', double: false, c: C.red };
  return { dir: 'flat', double: false, c: C.dim };
}
function iconCalendar(cx, cy, r, color) {
  doc.save().roundedRect(cx - r, cy - r * 0.85, r * 2, r * 1.8, 2.5).lineWidth(1.4).strokeColor(color).stroke().restore();
  doc.save().moveTo(cx - r, cy - r * 0.35).lineTo(cx + r, cy - r * 0.35).lineWidth(1).strokeColor(color).stroke().restore();
  doc.save().moveTo(cx - r * 0.5, cy - r * 1.1).lineTo(cx - r * 0.5, cy - r * 0.6).lineWidth(1.2).strokeColor(color).stroke().restore();
  doc.save().moveTo(cx + r * 0.5, cy - r * 1.1).lineTo(cx + r * 0.5, cy - r * 0.6).lineWidth(1.2).strokeColor(color).stroke().restore();
}
function iconDumbbell(cx, cy, r, color) {
  doc.save().rect(cx - r * 0.9, cy - 1.3, r * 1.8, 2.6).fill(color).restore();
  [-1, 1].forEach(side => doc.save().circle(cx + side * r * 0.95, cy, r * 0.45).fill(color).restore());
}
function iconStar(cx, cy, r, color) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.45;
    pts.push([cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)]);
  }
  doc.save().moveTo(...pts[0]);
  pts.slice(1).forEach(p => doc.lineTo(...p));
  doc.closePath().fill(color).restore();
}
function iconTrophy(cx, cy, r, color) {
  doc.save().roundedRect(cx - r * 0.55, cy - r * 0.5, r * 1.1, r * 0.9, 1.5).fill(color).restore();
  doc.save().moveTo(cx - r * 0.55, cy - r * 0.35).bezierCurveTo(cx - r * 1.2, cy - r * 0.35, cx - r * 1.2, cy + r * 0.15, cx - r * 0.55, cy + r * 0.05).lineWidth(1.1).strokeColor(color).stroke().restore();
  doc.save().moveTo(cx + r * 0.55, cy - r * 0.35).bezierCurveTo(cx + r * 1.2, cy - r * 0.35, cx + r * 1.2, cy + r * 0.15, cx + r * 0.55, cy + r * 0.05).lineWidth(1.1).strokeColor(color).stroke().restore();
  doc.save().rect(cx - r * 0.15, cy + r * 0.4, r * 0.3, r * 0.35).fill(color).restore();
  doc.save().rect(cx - r * 0.4, cy + r * 0.72, r * 0.8, r * 0.16).fill(color).restore();
}

// ═══════════════════════════════════════════════════════════════════════════
// CABECERA
// ═══════════════════════════════════════════════════════════════════════════
doc.image(logoBuffer, M, M, { width: 46, height: 46 });
doc.fillColor(C.text).fontSize(18).font('Helvetica-Bold').text('Informe semanal', M + 58, M + 3);
doc.fillColor(C.blue).fontSize(10).font('Helvetica').text('Peak Physique', M + 58, M + 24);
doc.fillColor(C.dim).fontSize(8.5).text(`Semana ${fmtDate(wkThis.start)} — ${fmtDate(wkThis.end)}  (lun-dom)`, M + 58, M + 37);
let y = M + 58;
doc.save().moveTo(M, y).lineTo(PW - M, y).lineWidth(1).strokeColor(C.line).stroke().restore();
y += 14;

// ═══════════════════════════════════════════════════════════════════════════
// FILA 1 — Highlights (izq) + PRs de la semana (der)
// ═══════════════════════════════════════════════════════════════════════════
const colGap = 16;
const colW = (CW - colGap) / 2;
const row1Y = y;
const row1H = 186;

// --- Highlights: 3 tarjetas apiladas ---
{
  const cardGap = 8;
  const cardH = (row1H - cardGap * 2) / 3;
  const cards = [
    [iconCalendar, 'Sesiones', sThis.length, `Sem. pasada: ${sPrev.length}`, C.blue],
    [iconDumbbell, 'Series totales', totalThis, `${totalThis - totalPrev >= 0 ? '+' : ''}${totalThis - totalPrev} vs pasada`, (totalThis - totalPrev) >= 0 ? C.green : C.red],
    [iconStar, 'PRs', prs.length, prs.length ? '¡Nuevos récords!' : 'Sin PRs', prs.length ? C.amber : C.dim],
  ];
  cards.forEach(([icon, label, value, sub2, col], i) => {
    const cy0 = row1Y + i * (cardH + cardGap);
    doc.save().roundedRect(M, cy0, colW, cardH, 8).fill(C.card).restore();
    const iconCx = M + 28, iconCy = cy0 + cardH / 2;
    doc.save().circle(iconCx, iconCy, 15).fillOpacity(0.15).fill(col).restore();
    doc.fillOpacity(1);
    icon(iconCx, iconCy, 8, col);
    doc.fillColor(C.faint).fontSize(7).font('Helvetica-Bold').text(label.toUpperCase(), M + 54, cy0 + 9, { width: colW - 64 });
    doc.fillColor(col).fontSize(17).font('Helvetica-Bold').text(String(value), M + 54, cy0 + 19, { width: colW - 64 });
    doc.fillColor(C.dim).fontSize(6.8).font('Helvetica').text(sub2, M + 54, cy0 + cardH - 15, { width: colW - 64 });
  });
}

// --- PRs de la semana (tabla, hasta 9) ---
{
  const px = M + colW + colGap;
  doc.save().roundedRect(px, row1Y, colW, row1H, 8).fill(C.card).restore();
  let py = row1Y + 12;
  iconTrophy(px + 16, py + 4, 8, C.amber);
  doc.fillColor(C.amber).fontSize(11).font('Helvetica-Bold').text('PRs de la semana', px + 30, py - 3);
  py += 20;
  doc.save().moveTo(px + 12, py).lineTo(px + colW - 12, py).lineWidth(0.5).strokeColor(C.line).stroke().restore();
  py += 6;
  if (prs.length) {
    const maxRows = 9;
    const rowH = (row1H - 38) / maxRows;
    prs.slice(0, maxRows).forEach(p => {
      doc.fillColor(C.text).fontSize(7.6).font('Helvetica-Bold').text(p.name, px + 12, py, { width: colW * 0.4, height: 10, ellipsis: true });
      const prevTxt = p.prev ? `${p.prev} -> ${p.val} kg e1RM` : `nuevo: ${p.val} kg e1RM`;
      doc.fillColor(C.dim).fontSize(7).font('Helvetica').text(prevTxt, px + 12 + colW * 0.4, py, { width: colW * 0.36, height: 10, ellipsis: true });
      doc.fillColor(C.green).fontSize(7.2).font('Helvetica-Bold').text(`(+${p.diff})`, px + colW - 44, py, { width: 38, align: 'right', height: 10, ellipsis: true });
      py += rowH;
    });
  } else {
    doc.fillColor(C.dim).fontSize(9).font('Helvetica').text('Sin PRs esta semana.', px + 12, py);
  }
}
y = row1Y + row1H + 12;

// ═══════════════════════════════════════════════════════════════════════════
// FILA 2 — Volumen por músculo: tabla (izq) + gráfico (der)
// ═══════════════════════════════════════════════════════════════════════════
const row2Y = y;
const row2H = 195;

// --- Tabla de volumen ---
{
  doc.fillColor(C.text).fontSize(11).font('Helvetica-Bold').text('Volumen por músculo', M, row2Y);
  doc.fillColor(C.dim).fontSize(7).font('Helvetica').text('Series esta semana', M, row2Y + 14);
  let ty = row2Y + 28;
  const colX = { dot: M, m: M + 12, t: M + 108, p: M + 145, a: M + 178, tr: M + 214 };
  doc.fillColor(C.faint).fontSize(6.8).font('Helvetica-Bold');
  doc.text('MÚSCULO', colX.m, ty);
  doc.text('ESTA', colX.t, ty);
  doc.text('PAS.', colX.p, ty);
  doc.text('~4SEM', colX.a, ty);
  doc.text('TEND.', colX.tr, ty);
  ty += 11;
  doc.save().moveTo(M, ty).lineTo(M + colW, ty).lineWidth(0.4).strokeColor(C.line).stroke().restore();
  ty += 4;
  const maxMuscleRows = Math.min(allMuscles.length, 11);
  const mRowH = (row2H - 44) / maxMuscleRows;
  allMuscles.slice(0, maxMuscleRows).forEach(m => {
    doc.save().circle(colX.dot + 2.5, ty + 5, 2.8).fill(mColor(m)).restore();
    doc.fillColor(C.text).fontSize(7.3).font('Helvetica').text(m, colX.m, ty + 1, { width: 90, ellipsis: true });
    doc.fillColor(C.text).font('Helvetica-Bold').fontSize(7.3).text(String(volThis[m] || 0), colX.t, ty + 1);
    doc.fillColor(C.dim).font('Helvetica').text(String(volPrev[m] || 0), colX.p, ty + 1);
    doc.fillColor(C.dim).text(String(vol4avg[m] || 0), colX.a, ty + 1);
    const tr = trendGlyphs(volThis[m] || 0, volPrev[m] || 0);
    if (tr.dir === 'flat') { doc.save().rect(colX.tr, ty + 5, 7, 1.2).fill(tr.c).restore(); }
    else {
      triArrow(colX.tr + 3, ty + 4, tr.dir, tr.c, 3.2);
      if (tr.double) triArrow(colX.tr + 11, ty + 4, tr.dir, tr.c, 3.2);
    }
    ty += mRowH;
  });
}

// --- Gráfico de barras con línea de media ---
{
  const px = M + colW + colGap;
  doc.fillColor(C.text).fontSize(11).font('Helvetica-Bold').text('Volumen — esta vs pasada', px, row2Y);
  doc.fillColor(C.dim).fontSize(6.8).font('Helvetica').text('Barra: esta semana / pasada · línea: media 4 sem.', px, row2Y + 14);
  const chartH = 130;
  const baseY = row2Y + 30 + chartH;
  const chartX = px + 22;
  const chartW = colW - 26;
  const groups = allMuscles.slice(0, 9);
  const maxV = Math.max(1, ...groups.map(m => volThis[m] || 0));
  [0, 0.25, 0.5, 0.75, 1].forEach(f => {
    const gy = baseY - f * chartH;
    doc.save().moveTo(chartX, gy).lineTo(chartX + chartW, gy).lineWidth(0.35).strokeColor(C.line).stroke().restore();
    doc.fillColor(C.faint).fontSize(5.8).font('Helvetica').text(`${Math.round(f * 100)}%`, chartX - 22, gy - 2.5, { width: 18, align: 'right' });
  });
  const slot = chartW / groups.length;
  const linePts = [];
  groups.forEach((m, i) => {
    const cx = chartX + slot * i + slot / 2;
    const bw = Math.min(10, slot * 0.32);
    const hT = ((volThis[m] || 0) / maxV) * chartH;
    const hP = ((volPrev[m] || 0) / maxV) * chartH;
    doc.save().rect(cx - bw - 1, baseY - hP, bw, hP).fillOpacity(0.55).fill(C.faint).restore();
    doc.fillOpacity(1);
    doc.save().rect(cx + 1, baseY - hT, bw, hT).fill(mColor(m)).restore();
    doc.fillColor(C.dim).fontSize(5.3).font('Helvetica').text(m, cx - slot / 2, baseY + 4, { width: slot, align: 'center', ellipsis: true });
    const hA = ((vol4avg[m] || 0) / maxV) * chartH;
    linePts.push([cx, baseY - hA]);
  });
  doc.save().dash(2.5, { space: 1.8 }).lineWidth(1.1).strokeColor(C.text);
  doc.moveTo(...linePts[0]);
  linePts.slice(1).forEach(p => doc.lineTo(...p));
  doc.stroke().undash().restore();
  linePts.forEach(p => doc.save().circle(p[0], p[1], 1.6).fill(C.text).restore());

  const legY = baseY + 14;
  const legItems = [['esta semana', C.blue, 'sq'], ['semana pasada', C.faint, 'sq'], ['media 4 sem.', C.text, 'dash']];
  let lx = chartX;
  legItems.forEach(([label, col, type]) => {
    if (type === 'dash') doc.save().moveTo(lx, legY + 4).lineTo(lx + 9, legY + 4).dash(2, { space: 1.5 }).lineWidth(1.1).strokeColor(col).stroke().undash().restore();
    else doc.save().rect(lx, legY, 7, 7).fill(col).restore();
    doc.fillColor(C.dim).fontSize(6).font('Helvetica').text(label, lx + 11, legY);
    lx += 11 + doc.widthOfString(label) + 10;
  });
}
y = row2Y + row2H + 14;

// ═══════════════════════════════════════════════════════════════════════════
// FILA 3 — Tabla de ejercicios (ancho completo, incluye columna de cambio)
// ═══════════════════════════════════════════════════════════════════════════
doc.fillColor(C.text).fontSize(11).font('Helvetica-Bold').text('Ejercicios — esta semana vs pasada', M, y);
doc.fillColor(C.dim).fontSize(7).font('Helvetica').text('Mejor serie de cada ejercicio (kg × reps -> e1RM).', M, y + 14);
y += 30;
{
  const colX = { m: M, name: M + 90, kgT: M + 300, kgP: M + 365, rm: M + 425, diff: M + 470 };
  doc.fillColor(C.faint).fontSize(6.8).font('Helvetica-Bold');
  doc.text('MÚSCULO', colX.m, y);
  doc.text('EJERCICIO', colX.name, y);
  doc.text('ESTA', colX.kgT, y);
  doc.text('PAS.', colX.kgP, y);
  doc.text('e1RM', colX.rm, y);
  doc.text('CAMBIO', colX.diff, y);
  y += 11;
  doc.save().moveTo(M, y).lineTo(PW - M, y).lineWidth(0.5).strokeColor(C.line).stroke().restore();
  y += 3;

  const availH = PH - M - y;
  const rowH = Math.max(12, Math.min(16, availH / Math.max(exCompare.length, 1)));
  exCompare.forEach(e => {
    if (y + rowH > PH - M) return; // seguridad: no desbordar la página
    pill(colX.m, y, e.muscle, mColor(e.muscle), 6);
    doc.fillColor(C.text).fontSize(7.6).font('Helvetica-Bold').text(e.name, colX.name, y + 2, { width: 205, ellipsis: true });
    doc.fillColor(C.text).fontSize(7.3).font('Helvetica').text(`${e.thisW.kg}×${e.thisW.reps}`, colX.kgT, y + 2, { width: 60 });
    doc.fillColor(C.dim).text(e.prevW ? `${e.prevW.kg}×${e.prevW.reps}` : '—', colX.kgP, y + 2, { width: 55 });
    doc.fillColor(C.text).font('Helvetica-Bold').fontSize(7.6).text(`${e.thisW.e1rm}`, colX.rm, y + 2, { width: 40 });
    if (e.diff === null) doc.fillColor(C.faint).font('Helvetica').fontSize(7).text('nuevo', colX.diff, y + 2, { width: 50 });
    else { const col = e.diff > 0 ? C.green : e.diff < 0 ? C.red : C.dim; doc.fillColor(col).font('Helvetica-Bold').fontSize(7.3).text(`${e.diff > 0 ? '+' : ''}${e.diff} kg`, colX.diff, y + 2, { width: 55 }); }
    y += rowH;
    doc.save().moveTo(M, y - 2).lineTo(PW - M, y - 2).lineWidth(0.25).strokeColor(C.line).stroke().restore();
  });
}

doc.end();
const pdfBuffer = await pdfDone;

// ═══════════════════════════════════════════════════════════════════════════
// Email con análisis de la IA en el cuerpo
// ═══════════════════════════════════════════════════════════════════════════
const pdfBase64 = pdfBuffer.toString('base64');
const dSets2 = totalThis - totalPrev;
const emailHtml = `
  <div style="font-family:sans-serif;background:#0a0a0a;color:#f2f2f2;padding:24px;border-radius:12px;max-width:640px;margin:0 auto">
    <h2 style="color:#4f8ef7;margin:0 0 4px">Peak Physique — Informe semanal</h2>
    <p style="color:#9ca3af;margin:0 0 16px">Semana ${fmtDate(wkThis.start)} — ${fmtDate(wkThis.end)}</p>
    <ul style="line-height:1.7;padding-left:20px">
      <li><strong>${sThis.length}</strong> sesiones (sem. pasada: ${sPrev.length})</li>
      <li><strong>${totalThis}</strong> series totales (${dSets2 >= 0 ? '+' : ''}${dSets2} vs pasada)</li>
      <li><strong>${prs.length}</strong> PRs conseguidos</li>
    </ul>
    <div style="border-top:1px solid #262626;margin:16px 0"></div>
    ${hyperIndexHtml()}
    <div style="border-top:1px solid #262626;margin:16px 0"></div>
    <h2 style="color:#fbbf24;margin:0 0 8px;font-size:17px">Análisis del entrenador (IA)</h2>
    ${mdToHtml(aiAnalysisMarkdown)}
    <div style="border-top:1px solid #262626;margin:20px 0 12px"></div>
    <p style="color:#6b7280;font-size:12px">Informe completo (1 página) en el PDF adjunto. Para ajustar el enfoque de este análisis, edita <code style="color:#9ca3af">scripts/coach-notes.md</code> en el repo.</p>
  </div>`;

if (DRY) {
  const out = join(__dirname, 'out'); mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'informe.html'), `<!doctype html><meta charset="utf-8"><body style="background:#000;margin:0;padding:16px">${emailHtml}</body>`);
  writeFileSync(join(out, `informe-${wkThis.end}.pdf`), pdfBuffer);
  console.log(`Modo prueba: semana ${wkThis.start} a ${wkThis.end} · ${sThis.length} sesiones · índice ${HI.score ?? '—'} → scripts/out/`);
  process.exit(0);
}

const resp = await fetch('https://api.resend.com/emails', {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    from: REPORT_EMAIL_FROM,
    to: [REPORT_EMAIL_TO],
    subject: `Informe semanal Peak Physique — ${fmtDate(wkThis.start)} a ${fmtDate(wkThis.end)}`,
    html: emailHtml,
    attachments: [{ filename: `informe-${wkThis.end}.pdf`, content: pdfBase64 }],
  }),
});
if (!resp.ok) { console.error('Error email:', resp.status, await resp.text()); process.exit(1); }
console.log('Informe semanal enviado ✓');
