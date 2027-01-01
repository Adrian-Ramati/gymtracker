/* core.js — Lógica pura compartida por la app (navegador) y el informe semanal (Node).
 * No toca el DOM ni el estado global: todo entra por parámetros.
 * Navegador: define window.PPCore. Node: `import PPCore from '../js/core.js'`.
 */
(function (root) {
  'use strict';
  const C = {};

  // ── Utilidades ─────────────────────────────────────────────────────
  C.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  C.normExName = fold;
  C.f1 = v => String(Math.round(v * 10) / 10);

  // ── Ejercicios renombrados (corrección de erratas en la tabla exercises, oct-2026) ──
  // El historial, las rutinas y los ajustes guardan el nombre antiguo: se traducen al cargar
  // para que todo siga enlazado (progreso, GIF elegido, músculos secundarios…).
  C.EX_RENAMES = {
    'Dumbell Twist Press': 'Dumbbell Twist Press',
    'Incline Bench Dumbell Row': 'Incline Bench Dumbbell Row',
    'Elevaciones Laterales y en Polea': 'Elevaciones Laterales en Y en Polea',
    'Evaciones Laterales en Polea Baja Estilo Egipcio': 'Elevaciones Laterales en Polea Baja Estilo Egipcio',
    'Rompecraneos - Skullcrusher con Barra': 'Rompecráneos - Skullcrusher con Barra',
    'Jm Press': 'JM Press',
    'Extensiones desde Polea Alta Alta con Barra V3': 'Extensiones desde Polea Alta con Barra V3',
    'Extensión Unilateral/ Patada en Polea Alta': 'Extensión Unilateral / Patada en Polea Alta',
    'Patada de Triceps desde Polea Baja': 'Patada de Tríceps desde Polea Baja',
    'Patada de Triceps desde Polea Alta Tumbado': 'Patada de Tríceps desde Polea Alta Tumbado',
    'Extension de Muñeca con Barra en Banco': 'Extensión de Muñeca con Barra en Banco',
    'Ab-roll Out/ab-wheel': 'Ab Roll Out / Ab Wheel',
    'Peso Muerto Rumano - Rdl': 'Peso Muerto Rumano - RDL',
    'Copenaghen Adductions': 'Copenhagen Adductions',
    'Leg Extensions (Maquina con Discos)': 'Leg Extensions (Máquina con Discos)',
  };
  const RENAME_F = Object.fromEntries(Object.entries(C.EX_RENAMES).map(([o, n]) => [fold(o), n]));
  C.canonExName = n => (typeof n === 'string' && RENAME_F[fold(n)]) || n;
  // Nombre actual + antiguos (para buscar en la tabla exercises antes y después de aplicar el SQL)
  C.exNameAliases = n => [n, ...Object.keys(C.EX_RENAMES).filter(o => C.EX_RENAMES[o] === n)];
  // Traduce en sitio los nombres de una lista de sesiones/rutinas. Devuelve cuántos cambió.
  C.canonExList = list => {
    let ch = 0;
    (list || []).forEach(s => (s?.exercises || []).forEach(e => {
      const c = C.canonExName(e?.name);
      if (e && c !== e.name) { e.name = c; ch++; }
    }));
    return ch;
  };
  // Traduce las claves de un mapa por nombre (gifMap: nombre exacto; secMap: nombre normalizado).
  // Si ya existe la clave nueva, se respeta la nueva.
  C.canonExKeys = (map, norm) => {
    if (!map || typeof map !== 'object') return map;
    const out = {};
    Object.keys(map).forEach(k => {
      const c = C.canonExName(k), nk = norm ? fold(c) : c;
      if (nk !== k && nk in map) return; // ya hay un ajuste con el nombre nuevo: manda ese
      out[nk] = map[k];
    });
    return out;
  };

  // Fechas como 'YYYY-MM-DD' (sin zonas horarias: se opera en UTC sobre la fecha local ya formateada)
  const p = ds => { const [y, m, d] = ds.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const fmt = t => new Date(t).toISOString().slice(0, 10);
  C.isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  C.addDays = (ds, n) => fmt(p(ds) + n * 864e5);
  C.daysBetween = (a, b) => Math.round((p(b) - p(a)) / 864e5);
  C.mondayOf = ds => { const t = p(ds), dow = (new Date(t).getUTCDay() + 6) % 7; return fmt(t - dow * 864e5); };

  // ── Músculos: nombre canónico (une 'Deltoides Anterior'/'deltoides anterior', 'Isquiotibiales'/'Isquiosurales'…) ──
  C.MUSCLES = ['Pectoral', 'Espalda', 'Deltoides anterior', 'Deltoides lateral', 'Deltoides posterior', 'Bíceps', 'Tríceps',
    'Antebrazo', 'Trapecio', 'Abdomen', 'Lumbar', 'Cuádriceps', 'Isquiosurales', 'Glúteos', 'Aductores', 'Abductores', 'Gemelo/Sóleo'];
  const CANON = Object.fromEntries(C.MUSCLES.map(m => [fold(m), m]));
  C.normMuscle = m => {
    if (!m) return m;
    const f = fold(m);
    if (/^isquio/.test(f)) return 'Isquiosurales';
    if (/hombro posterior|deltoides? posterior/.test(f)) return 'Deltoides posterior';
    // Gemelo, Gemelos, Sóleo y Gemelo/Sóleo son un solo grupo: así no salen repetidos ni partidos
    if (/gemelo|soleo|\bcalf|\bcalves/.test(f)) return 'Gemelo/Sóleo';
    return CANON[f] || m;
  };

  // ── Datos que llegan de fuera (catálogo compartido y copias de seguridad): se validan antes de usarlos ──
  const ANGLE = /[<>]/, txt = v => String(v).replace(/</g, '‹').replace(/>/g, '›');
  // Catálogo: descarta lo que no tenga forma de ejercicio, lleve < o > en sus datos cortos o no sea de un músculo conocido
  C.cleanCatalog = rows => (Array.isArray(rows) ? rows : []).filter(r => r && typeof r.name === 'string' && r.name.trim()
      && C.MUSCLES.includes(C.normMuscle(typeof r.muscle === 'string' ? r.muscle : ''))
      && ![r.name, r.muscle, r.equipment, r.reps].some(v => v != null && (typeof v === 'object' || ANGLE.test(v))))
    .map(r => ({ ...r, cues: Array.isArray(r.cues) ? r.cues.filter(c => typeof c === 'string') : [] }));
  // Copia restaurada: < y > pasan a ‹ y › en todos los textos; las comillas solo se conservan en los textos libres
  const FREE = new Set(['name', 'dayName', 'notes', 'username', 'subFor', 'muscle', 'cut', 'pairs']), BAD_KEY = new Set(['__proto__', 'constructor', 'prototype']);
  const scrub = (v, key) => {
    if (typeof v === 'string') return FREE.has(key) ? txt(v) : txt(v).replace(/["'`\\]/g, '');
    if (Array.isArray(v)) return v.map(x => scrub(x, key));
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach(k => { if (!BAD_KEY.has(k)) o[txt(k)] = scrub(v[k], k); }); return o; }
    return v;
  };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v), isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const toNum = v => (v == null || v === '' || typeof v === 'object' || !isFinite(+v)) ? null : +v;
  const numKeys = (o, keys) => { keys.forEach(k => { if (k in o) o[k] = toNum(o[k]); }); return o; };
  C.cleanBackup = raw => {
    const db = scrub(raw), out = { db, dropped: 0 };
    const list = (k, fn) => { if (!(k in db)) return; const L = Array.isArray(db[k]) ? db[k] : []; db[k] = L.filter(x => isObj(x) && fn(x)); out.dropped += L.length - db[k].length; };
    const exs = L => L.filter(e => isObj(e) && typeof e.name === 'string');
    list('sessions', s => {
      s.id = toNum(s.id); if (s.id == null || !isDay(s.date)) return false;
      numKeys(s, ['durationMin', 'kcalWatch', 'plannedSets', 'timeBudget']);
      s.exercises = exs(Array.isArray(s.exercises) ? s.exercises : []);
      s.exercises.forEach(e => { numKeys(e, ['best_e1rm']); e.sets = (Array.isArray(e.sets) ? e.sets : []).filter(isObj);
        e.sets.forEach(x => { numKeys(x, ['kg', 'reps', 'rpe', 'restS', 'doneAt']); if (isObj(x.hr)) numKeys(x.hr, ['avg', 'max']); else delete x.hr; }); });
      return true;
    });
    list('templates', t => {
      if (typeof t.name !== 'string' || !Array.isArray(t.exercises)) return false;
      if (!/^[\w-]+$/.test(t.id)) t.id = 'tmpl_' + C.uuid7();
      numKeys(t, ['rest']); t.exercises = exs(t.exercises); return true;
    });
    list('weights', w => isDay(w.date) && (w.kg = toNum(w.kg)) != null);
    list('steps', s => isDay(s.date) && (s.steps = toNum(s.steps)) != null);
    list('measures', m => { numKeys(m, ['bf']); return (m.date == null || isDay(m.date)) && (typeof m.week === 'string' || isDay(m.date)); });
    list('biometrics', b => isDay(b.date));
    if ('profile' in db) { if (isObj(db.profile)) { numKeys(db.profile, ['height', 'age', 'weekGoal']); if ('lvFocus' in db.profile && !C.MUSCLES.includes(db.profile.lvFocus)) delete db.profile.lvFocus; } else delete db.profile; }
    return out;
  };

  // ── e1RM — tabla RTS/Tuchscherer por repeticiones efectivas (reps + RIR) ──
  C.RTS_PCT = { 1: 100, 1.5: 97.8, 2: 95.5, 2.5: 93.9, 3: 92.2, 3.5: 90.7, 4: 89.2, 4.5: 87.8, 5: 86.3, 5.5: 85, 6: 83.7, 6.5: 82.4, 7: 81.1, 7.5: 79.9, 8: 78.6, 8.5: 77.4, 9: 76.2, 9.5: 75.1, 10: 73.9, 10.5: 72.3, 11: 70.7, 11.5: 69.4, 12: 68, 12.5: 66.7, 13: 65.3, 13.5: 64, 14: 62.6 };
  // Sin RPE → esfuerzo máximo (RIR 0). RPE limitado a la banda validada 6–10.
  C.effReps = (reps, rpe) => reps + (10 - ((rpe != null && rpe > 0) ? Math.min(10, Math.max(6, rpe)) : 10));
  C.calcE1RM = (kg, reps, rpe) => {
    if (!kg || !reps) return null;
    const er = Math.round(C.effReps(reps, rpe) * 2) / 2;
    if (er > 14) return null; // >14 reps efectivas: sin respaldo empírico → sin e1RM
    const pct = C.RTS_PCT[Math.max(1, er)];
    return pct ? Math.round(kg / (pct / 100) * 10) / 10 : null;
  };

  // ── Volume Landmarks (Vol Mín / Óptimo / Máx, series/semana) ──
  // Base: tabla de Renaissance Periodization (MEV · MAV · MRV), revisada para el conteo fraccionado de la app
  // (secundarios a 0,5/0,25, como Pelland et al.: óptimo ~10–20 series, rendimientos decrecientes > 20).
  // RP piensa en series directas: el deltoides anterior y los glúteos (MEV 0 en RP porque ya reciben los
  // press y las sentadillas) se suben para no marcar sobrecarga solo por ese trabajo indirecto; bíceps e
  // isquios llevan el Máx de RP (26 y 20).
  C.DEFAULT_LANDMARKS = {
    'Pectoral': { mev: 8, mav: 16, mrv: 22 }, 'Espalda': { mev: 10, mav: 18, mrv: 25 }, 'Tríceps': { mev: 6, mav: 12, mrv: 18 },
    'Bíceps': { mev: 8, mav: 14, mrv: 26 }, 'Glúteos': { mev: 6, mav: 14, mrv: 22 }, 'Isquiosurales': { mev: 6, mav: 12, mrv: 20 },
    'Cuádriceps': { mev: 8, mav: 14, mrv: 20 }, 'Gemelo/Sóleo': { mev: 8, mav: 14, mrv: 20 },
    'Deltoides anterior': { mev: 4, mav: 12, mrv: 18 }, 'Deltoides lateral': { mev: 8, mav: 18, mrv: 26 },
    'Deltoides posterior': { mev: 6, mav: 14, mrv: 22 },
    'Aductores': { mev: 4, mav: 8, mrv: 12 }, 'Abductores': { mev: 4, mav: 8, mrv: 12 },
    // Sin tabla de RP para lumbar y antebrazo: valores prudentes (casi todo su volumen es indirecto, a 0,25)
    'Trapecio': { mev: 4, mav: 12, mrv: 20 }, 'Lumbar': { mev: 2, mav: 6, mrv: 10 },
    'Antebrazo': { mev: 2, mav: 8, mrv: 14 }, 'Abdomen': { mev: 4, mav: 12, mrv: 20 },
  };
  // Ajustes guardados con nombres antiguos (p. ej. 'Gemelos', 'Hombro posterior') siguen valiendo
  // para su grupo canónico; el nombre canónico manda sobre los antiguos.
  C.landmarks = (profile, m) => {
    const ov = profile?.landmarks || {}, k = C.normMuscle(m);
    const old = Object.keys(ov).filter(x => x !== k && C.normMuscle(x) === k).reduce((a, x) => ({ ...a, ...ov[x] }), {});
    const lm = { ...(C.DEFAULT_LANDMARKS[k] || {}), ...old, ...(ov[k] || {}) };
    return (lm.mev != null && lm.mav != null && lm.mrv != null && lm.mev <= lm.mav && lm.mav <= lm.mrv) ? lm : null;
  };
  // Escala común de las barras de volumen: Vol Mín, Óptimo y Máx caen SIEMPRE en la misma posición (%) de la barra,
  // sea cual sea el músculo o sus valores; entre marcas la escala es lineal. Así las marcas se alinean entre filas.
  C.VOL_POS = { mev: 25, mav: 55, mrv: 85 };
  C.volPos = (v, lm) => {
    const { mev, mav, mrv } = lm && lm.mev != null && lm.mav != null && lm.mrv != null ? lm : { mev: 6, mav: 14, mrv: 20 };
    const P = C.VOL_POS, end = mrv + Math.max(2, (mrv - mav) * 0.5);
    const k = [[0, 0], [mev, P.mev], [mav, P.mav], [mrv, P.mrv], [end, 100]].filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
    if (!(v > 0)) return 0;
    for (let i = 1; i < k.length; i++) if (v <= k[i][0]) return k[i - 1][1] + (v - k[i - 1][0]) / (k[i][0] - k[i - 1][0]) * (k[i][1] - k[i - 1][1]);
    return 100;
  };
  // Reparto por patrón de movimiento (empuje / tirón / piernas / core) a partir del nombre del músculo.
  C.MOVE_GROUPS = ['Empuje', 'Tirón', 'Piernas', 'Core'];
  C.muscleGroup = m => {
    const f = fold(m);
    if (/cuadriceps|isquio|femoral|gluteo|gemelo|soleo|aductor|abductor|pierna/.test(f)) return 'Piernas';
    if (/posterior|espalda|dorsal|trapecio|romboid|biceps|antebrazo/.test(f)) return 'Tirón';
    if (/pectoral|pecho|triceps|deltoid|hombro/.test(f)) return 'Empuje';
    if (/abdom|core|oblicuo|lumbar/.test(f)) return 'Core';
    return 'Otros';
  };
  // by: {músculo: series efectivas} → {total, grupos: [{g, v, muscles: [[m, v]]}]} (solo grupos con series), y cociente tirón/empuje.
  C.groupSets = by => {
    const G = {};
    Object.entries(by || {}).forEach(([m, v]) => { const g = C.muscleGroup(m); (G[g] = G[g] || { g, v: 0, muscles: [] }); G[g].v += v; G[g].muscles.push([m, v]); });
    const order = [...C.MOVE_GROUPS, 'Otros'];
    const grupos = order.filter(g => G[g]).map(g => { G[g].muscles.sort((a, b) => b[1] - a[1]); return G[g]; });
    const total = grupos.reduce((a, x) => a + x.v, 0), push = G['Empuje']?.v || 0, pull = G['Tirón']?.v || 0;
    return { total, grupos, pullPush: push > 0 ? pull / push : null };
  };

  // ── Músculos secundarios ──
  // Una serie cuenta 1 para el músculo principal y 0,5 para cada secundario: el método "fraccional",
  // el mejor respaldado en Pelland et al. (Sports Medicine, 2026) para predecir hipertrofia.
  C.SEC_W = 0.5;
  // Excepción: si el secundario solo SUJETA sin moverse (isométrico) cuenta 0,25. Es el caso del antebrazo
  // agarrando la barra en tracciones, pesos muertos y curls, y de la lumbar (erectores) manteniendo la
  // espalda recta en remos inclinados, pesos muertos, buenos días y sentadillas con barra. Cuentan 0,5 donde
  // sí se mueven: antebrazo en curl martillo / invertido (braquiorradial) y lumbar en hiperextensiones.
  C.SEC_W_ISO = 0.25;
  C.secWeight = (name, m) => {
    const n = fold(name), k = C.normMuscle(m);
    if (k === 'Antebrazo') return /martillo|hammer(?! strength)|inverso|reverse|zottman|muneca|wrist/.test(n) ? C.SEC_W : C.SEC_W_ISO; // «Hammer Strength» es una marca de máquinas
    if (k === 'Lumbar') return /hiperextension|hyperextension|extensiones? (en )?banco inclinado/.test(n) ? C.SEC_W : C.SEC_W_ISO;
    return C.SEC_W;
  };
  // [músculo principal, patrón en el nombre, secundarios]. Gana la primera regla que encaje.
  const SEC_RULES = [
    ['Pectoral', /apertura|cruce|crossover|pec ?deck|contractora|\bfly|pull ?over/, []],
    ['Pectoral', /press|bench|chest|fondo|\bdip|flexion|push ?up|convergente/, ['Tríceps', 'Deltoides anterior']],
    // Trapecio y lumbar: los remos trabajan el trapecio medio; los que se hacen con el torso inclinado y sin
    // apoyo, los pesos muertos y las sentadillas con barra libre cargan además los erectores (lumbar).
    ['Espalda', /pull ?over/, []],
    ['Espalda', /encogimiento|shrug/, ['Trapecio', 'Antebrazo']],
    ['Trapecio', /encogimiento|shrug/, ['Antebrazo']],
    ['Espalda', /hiperextension|hyperextension/, ['Lumbar', 'Glúteos']],
    ['Espalda', /peso muerto|deadlift|rack pull/, ['Glúteos', 'Isquiosurales', 'Lumbar', 'Trapecio', 'Antebrazo']],
    ['Espalda', /pendlay|yates|remo con barra|remo en t\b|t-bar|remo en punta|meadows|torso inclinado|remo en multipower|remo inclinado|bent ?over/, ['Bíceps', 'Deltoides posterior', 'Trapecio', 'Lumbar', 'Antebrazo']],
    ['Espalda', /remo|\brow\b|seal/, ['Bíceps', 'Deltoides posterior', 'Trapecio', 'Antebrazo']],
    ['Espalda', /jalon|pulldown|dominad|pull ?up|\bchin|traccion/, ['Bíceps', 'Antebrazo']],
    ['Deltoides anterior', /press|militar|overhead|arnold|landmine/, ['Tríceps', 'Deltoides lateral']],
    ['Deltoides lateral', /remo al menton|upright/, ['Trapecio']],
    ['Deltoides lateral', /press|militar|overhead/, ['Tríceps', 'Deltoides anterior']],
    ['Tríceps', /frances|french|skull|rompecraneo|extension|patada|kickback|overhead|copa|katana|polea/, []],
    ['Tríceps', /press|cerrado|close|fondo|\bdip|\bjm\b|kaz/, ['Pectoral', 'Deltoides anterior']],
    ['Bíceps', /martillo|hammer(?! strength)|inverso|reverse|zottman/, ['Antebrazo']],
    ['Bíceps', /curl/, ['Antebrazo']],
    ['Cuádriceps', /extension|sissy/, []],
    ['Cuádriceps', /sentadilla barra|barra (alta|baja)|safety bar|sentadilla (con barra|trasera|frontal)|back squat|front squat|barbell squat/, ['Glúteos', 'Aductores', 'Lumbar']],
    ['Cuádriceps', /sentadilla|squat|prensa|leg press|press de pierna|zancada|lunge|bulgar|split|hack|step|subida al cajon|pendul|belt/, ['Glúteos', 'Aductores']],
    ['Deltoides posterior', /face ?pull|remo/, ['Trapecio']],
    ['Antebrazo', /granjero|farmer/, ['Trapecio']],
    ['Isquiosurales', /peso muerto|rumano|\brdl\b|sldl|rigidas|deadlift/, ['Glúteos', 'Lumbar', 'Antebrazo']],
    ['Isquiosurales', /buenos dias|good ?morning|hiperextension|hyperextension|extensiones? (en )?banco inclinado/, ['Glúteos', 'Lumbar']],
    ['Glúteos', /sentadilla|squat|zancada|lunge|bulgar|split|step|prensa/, ['Cuádriceps']],
    ['Glúteos', /peso muerto|rumano|\brdl\b/, ['Isquiosurales', 'Lumbar', 'Antebrazo']],
    ['Glúteos', /good ?morning|buenos dias|hiperextension|hyperextension|extensiones? (en )?banco inclinado/, ['Isquiosurales', 'Lumbar']],
  ];
  C.autoSecondary = (name, muscle) => {
    const m = C.normMuscle(muscle), n = fold(name);
    for (const [pm, re, sec] of SEC_RULES) if (pm === m && re.test(n)) return sec.slice();
    return [];
  };
  C.secondaryFor = (profile, name, muscle) => {
    const ov = profile?.secMap?.[fold(name)];
    const prim = C.normMuscle(muscle);
    return (Array.isArray(ov) ? ov : C.autoSecondary(name, muscle)).map(C.normMuscle).filter(m => m && m !== prim);
  };
  // Reparto de una serie del ejercicio: [{m, w}] (principal w=1, secundarios w=0,5)
  C.credits = (profile, ex) => {
    const prim = C.normMuscle(ex.muscle);
    // ex.sec explícito (catálogo exercise_muscles) manda sobre las reglas
    const sec = Array.isArray(ex.sec) ? ex.sec.map(C.normMuscle).filter(m => m && m !== prim) : C.secondaryFor(profile, ex.name, ex.muscle);
    return [{ m: prim, w: 1 }, ...sec.map(m => ({ m, w: C.secWeight(ex.name, m) }))];
  };

  // Revisión de secundarios en un rango de fechas: por ejercicio, de dónde salen (catálogo / personalizado / automático / ninguno)
  // y cuántas series efectivas aportan. «revisar» = ejercicio multiarticular de un músculo grande sin secundarios (en aislamiento y músculos pequeños es lo normal).
  const NO_SEC_OK_M = new Set(['Bíceps', 'Tríceps', 'Antebrazo', 'Deltoides lateral', 'Deltoides posterior', 'Gemelo/Sóleo', 'Aductores', 'Abductores', 'Abdomen', 'Lumbar', 'Trapecio']);
  C.secAudit = (profile, sessions, from, to) => {
    const R = {}, ses = (sessions || []).filter(s => s.date >= from && s.date <= to), flagged = new Set();
    let seriesTotal = 0, seriesCon = 0, extra = 0, nSes = 0;
    ses.forEach(s => {
      let any = false;
      (s.exercises || []).forEach(e => {
        const n = (e.sets || []).filter(C.isWorkSet).length; if (!n) return;
        any = true;
        const sec = C.credits(profile, e).slice(1).map(c => c.m), k = fold(e.name);
        const src = Array.isArray(e.sec) ? 'catálogo' : Array.isArray(profile?.secMap?.[k]) ? 'personalizado' : sec.length ? 'automático' : 'ninguno';
        const kind = C.exKind(e), revisar = !sec.length && kind !== 'isolation' && !NO_SEC_OK_M.has(C.normMuscle(e.muscle)) && !/hip[ -]?thrust|puente de gluteo/.test(k);
        const r = R[k] = R[k] || { name: e.name, muscle: C.normMuscle(e.muscle), sets: 0, sesiones: 0, sec, src, kind, revisar };
        r.sets += n; r.sesiones++; seriesTotal += n; if (sec.length) { seriesCon += n; extra += n * C.credits(profile, e).slice(1).reduce((a, c) => a + c.w, 0); }
        if (revisar) flagged.add(s.id != null ? s.id : s.date);
      });
      if (any) nSes++;
    });
    const rows = Object.values(R).sort((a, b) => (b.revisar - a.revisar) || (b.sets - a.sets));
    const revisar = rows.filter(r => r.revisar);
    return { rows, ejercicios: rows.length, conSec: rows.filter(r => r.sec.length).length, revisar: revisar.length,
      seriesRevisar: revisar.reduce((a, r) => a + r.sets, 0), seriesTotal, seriesCon, extra, sesiones: nSes, sesionesRevisar: flagged.size };
  };

  // ── Series ──
  C.isWorkSet = s => !!s && !!(s.done || s.kg) && (s.type || 'normal') !== 'warmup';
  C.hasRpe = s => s.rpe != null && s.rpe !== '' && !isNaN(+s.rpe);
  // Crédito de "serie dura": 1 si RPE ≥7 (o sin RPE), 0,5 si RPE 6–6,5, 0 si RPE <6; >30 reps cuenta la mitad
  C.hardCredit = s => {
    if (!C.isWorkSet(s)) return 0;
    let c = 1;
    if (C.hasRpe(s)) { const r = +s.rpe; c = r >= 7 ? 1 : r >= 6 ? .5 : 0; }
    if (s.reps > 30) c *= .5;
    return c;
  };

  // ── Mesociclos ──
  // profile.mesoLog: [{from, start, weeks, deload, progress, on}] — cada cambio de configuración añade
  // una entrada, así las semanas pasadas conservan la clasificación (acumulación/descarga) que tenían.
  C.MESO_RIR = { 1: [3], 2: [3, 1], 3: [3, 2, 1], 4: [3, 2, 1, 0], 5: [3, 2, 2, 1, 0], 6: [3, 3, 2, 2, 1, 0] };
  C.mesoCfgAt = (profile, ds) => {
    const log = (profile?.mesoLog || []).filter(e => e && e.from && e.from <= ds);
    const e = log.length ? log.reduce((a, b) => (b.from >= a.from ? b : a)) : null;
    return e && e.on !== false && e.start && e.weeks ? e : null;
  };
  C.mesoWeekAt = (profile, ds) => C.mesoWeekFromCfg(C.mesoCfgAt(profile, ds), ds);
  // Semana de `ds` según una configuración concreta (sirve para dibujar el ciclo entero)
  C.mesoWeekFromCfg = (cfg, ds) => {
    if (!cfg) return null;
    const w = Math.floor(C.daysBetween(C.mondayOf(cfg.start), C.mondayOf(ds)) / 7);
    if (w < 0) return null;
    const weeks = Math.max(2, Math.min(8, +cfg.weeks)), idx = w % weeks + 1, dl = cfg.deload !== false;
    const acc = weeks - (dl ? 1 : 0), deload = dl && idx === weeks;
    const sched = C.MESO_RIR[acc] || [...Array(acc)].map((_, i) => Math.max(0, 3 - Math.round(3 * i / Math.max(1, acc - 1))));
    const rir = deload ? 4 : sched[Math.min(idx, acc) - 1];
    return { idx, weeks, acc, cycle: Math.floor(w / weeks) + 1, deload, rir, rpe: 10 - rir, progress: cfg.progress !== false, monday: C.mondayOf(ds) };
  };
  C.isDeloadDate = (profile, ds) => !!C.mesoWeekAt(profile, ds)?.deload;
  // Series objetivo de cada ejercicio de una rutina para la semana de `ds`:
  // descarga → mitad; acumulación → +1 serie/semana en el 1.er ejercicio de cada músculo,
  // con tope en el Vol Máx semanal (suponiendo que cada rutina se hace una vez por semana).
  C.mesoSets = (profile, templates, t, ds) => {
    const base = (t.exercises || []).map(e => Math.max(1, +e.sets || 3));
    const wk = C.mesoWeekAt(profile, ds);
    if (!wk) return base;
    if (wk.deload) return base.map(b => Math.max(1, Math.ceil(b / 2)));
    const extra = wk.progress ? wk.idx - 1 : 0;
    if (!extra) return base;
    const bw = {}, nt = {};
    (templates || []).forEach(tp => {
      const seen = new Set();
      (tp.exercises || []).forEach(e => { const m = C.normMuscle(e.muscle); bw[m] = (bw[m] || 0) + Math.max(1, +e.sets || 3); seen.add(m); });
      seen.forEach(m => { nt[m] = (nt[m] || 0) + 1; });
    });
    const done = new Set();
    return (t.exercises || []).map((e, i) => {
      const m = C.normMuscle(e.muscle);
      if (done.has(m)) return base[i];
      done.add(m);
      const lm = C.landmarks(profile, m);
      const cap = lm ? Math.max(0, Math.floor((lm.mrv - (bw[m] || 0)) / Math.max(1, nt[m] || 1))) : extra;
      return base[i] + Math.min(extra, cap);
    });
  };

  // ── Tipo de ejercicio y descansos ──
  // compound_heavy (multiarticular pesado) · compound (multiarticular) · isolation (aislamiento).
  // Se deduce del nombre; el ejercicio puede traerlo explícito (ex.kind).
  C.KINDS = ['compound_heavy', 'compound', 'isolation'];
  const ISO_RE = /giro ruso|russian twist|rotacion en polea|granjero|farmer|curl|extension|elevacion|apertura|cruce|crossover|pec ?deck|contractora|\bfly|patada|kickback|pajaro|face ?pull|reverse (fly|cable)|pull ?over|gemelo|calf|soleo|crunch|encogimiento|shrug|aduc|abduc|wrist|muneca|sissy|frances|french|skull|rompecraneo|copa|katana|lateral|y-raise|hang & swing|leg raise|elevaciones de piernas|rueda|ab roll|wood ?chop|pallof|plancha|plank/;
  const HEAVY_RE = /sentadilla|squat|peso muerto|deadlift|rumano|\brdl\b|press banca|bench press|press militar|overhead press|hack|prensa|leg press|hip ?thrust|dominada|pull ?up|chin ?up|pendlay|remo con barra|rack pull|zancada|lunge|bulgar|good ?morning|buenos dias|belt squat/;
  C.exKind = ex => {
    if (ex && C.KINDS.includes(ex.kind)) return ex.kind;
    const n = fold(ex?.name);
    if (/gemelo|calf|soleo/.test(n)) return 'isolation';
    if (/hip ?thrust/.test(n)) return 'compound_heavy';
    if (/press|remo|\brow\b|jalon|pulldown|dominad|fondo|\bdip|hip ?thrust|sentadilla|prensa|peso muerto|zancada/.test(n) && !/frances|french|katana|copa/.test(n) && !/extension|curl/.test(n.split(/\s+/)[0] || ''))
      return HEAVY_RE.test(n) ? 'compound_heavy' : 'compound';
    if (ISO_RE.test(n)) return 'isolation';
    return HEAVY_RE.test(n) ? 'compound_heavy' : 'compound';
  };
  // Descanso objetivo [mín, máx] en segundos (densidad del estímulo)
  C.REST_TARGET = { compound_heavy: [120, 240], compound: [90, 180], isolation: [60, 150] };
  // Temporizador: el descanso de la rutina es el de los multiarticulares; pesados +60 s, aislamientos −30 s (mín. 60)
  C.restFor = (kind, base) => { const b = +base || 90; return kind === 'compound_heavy' ? b + 60 : kind === 'isolation' ? Math.max(60, b - 30) : b; };
  // Descanso de cada ejercicio según el modo de la rutina:
  //  'same' → el mismo para todos (base);
  //  'auto' (por defecto) → tipo de ejercicio (pesado +60 s, aislamiento −30 s) + músculo (multiarticular de
  //  pierna/espalda/pecho +15 s, aislamiento de músculo pequeño −15 s) + readiness del día (< 40 → +30 s,
  //  < 60 → +15 s: con peor recuperación se descansa algo más en vez de solo quitar series).
  //  Redondeado a 15 s, entre 1 y 5 min.
  const REST_BIG = new Set(['Cuádriceps', 'Isquiosurales', 'Glúteos', 'Espalda', 'Pectoral']);
  const REST_SMALL = new Set(['Bíceps', 'Tríceps', 'Deltoides lateral', 'Deltoides posterior', 'Gemelo/Sóleo', 'Antebrazo', 'Abdomen', 'Aductores', 'Abductores', 'Trapecio']);
  C.REST_MODES = ['auto', 'same'];
  C.exRest = (ex, base, mode, readiness) => {
    const b = Math.max(15, +base || 90);
    if (mode === 'same') return b;
    const kind = C.exKind(ex), m = C.normMuscle(ex?.muscle);
    let r = C.restFor(kind, b);
    if (kind !== 'isolation' && REST_BIG.has(m)) r += 15;
    if (kind === 'isolation' && REST_SMALL.has(m)) r -= 15;
    if (readiness != null && isFinite(readiness)) r += readiness < 0.4 ? 30 : readiness < 0.6 ? 15 : 0;
    return Math.max(60, Math.min(300, Math.round(r / 15) * 15));
  };
  C.density = (r, lo, hi) => r < lo ? Math.max(0, Math.min(1, 1 - 1.5 * (lo - r) / lo)) : r <= hi ? 1 : Math.max(0.6, 1 - 0.4 * (r - hi) / (2 * hi));
  // Esfuerzo real de una serie en RIR (null si no hay o si es copiado/inferido: no se inventa)
  // RPE válido: entre 1 y 10 (un 14 tecleado por error no cuenta como esfuerzo)
  C.validRpe = v => v != null && v !== '' && isFinite(+v) && +v >= 1 && +v <= 10;
  C.setRir = st => (st && C.validRpe(st.rpe) && st.effortSrc !== 'copied' && st.effortSrc !== 'inferred') ? 10 - +st.rpe : null;
  // Estímulo y coste de fatiga por serie según RIR (umbrales, igual que la referencia Python y la función SQL stim_rir)
  C.stim = rir => rir == null ? 0 : rir <= 1 ? 1 : rir <= 2 ? .95 : rir <= 3 ? .85 : rir <= 4 ? .6 : rir <= 5 ? .35 : 0;
  C.fatCost = rir => rir <= 0 ? 1.4 : rir <= 1 ? 1.15 : rir <= 2 ? 1.05 : 1;

  // ── Readiness diaria (0–1, 0,7 = normal) ──
  // biometrics: [{date, hrv (RMSSD ms), rhr (lpm), sleepMin, subj:{sleep, soreness, energy} (1–5)}]
  // Medias de 3 días frente a la línea base de los 60 días anteriores a `start`. Día sin datos → null.
  C.SLEEP_NEED_H = 7.5;
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const pstdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
  // Check-in subjetivo → 0–1 (se muestra 0–100). Un día normal (todo 😐, 7–8 h de sueño) da 0,70, igual que un
  // día normal del reloj; lo mejor posible da 1 y lo peor 0. v2: sueño en horas 35 % · energía 35 % · motivación 30 %
  // (el cansancio por músculo no entra en la nota: ajusta solo los ejercicios de ese músculo, ver muscleAdjust).
  // v1 (check-ins antiguos): sueño 1–5, agujetas 1–5, energía 1–5 a partes iguales.
  C.SLEEP_OPTS = ['< 6 h', '6–7 h', '7–8 h', '8 h o más'];
  const SLEEP_ITEM = [0, .25, .5, 1];
  C.sleepBucket = min => !(min > 0) ? null : min < 360 ? 1 : min < 420 ? 2 : min < 480 ? 3 : 4;
  const subjCurve = m => m <= .5 ? 1.4 * m : .7 + .6 * (m - .5);
  C.subjReadiness = q => {
    if (!q) return null;
    const it = (v, f) => v != null && v !== '' && isFinite(v) ? f(+v) : null;
    const parts = (q.v === 2
      ? [[.35, it(q.sleepH, x => SLEEP_ITEM[x - 1])], [.35, it(q.energy, x => (x - 1) / 4)], [.30, it(q.motivation, x => (x - 1) / 4)]]
      : [[1, it(q.sleep, x => (x - 1) / 4)], [1, it(q.soreness, x => (5 - x) / 4)], [1, it(q.energy, x => (x - 1) / 4)]])
      .filter(([, v]) => v != null && isFinite(v));
    if (!parts.length) return null;
    return subjCurve(clip01(parts.reduce((a, [w, v]) => a + w * v, 0) / parts.reduce((a, [w]) => a + w, 0)));
  };
  // Estado por músculo del check-in: solo cambia los ejercicios cuyo músculo PRINCIPAL está marcado
  C.MUSCLE_ST = {
    fatigue: { t: 'cansado', adj: 'Cansancio: mismas series, deja 1 repetición más en reserva' },
    doms: { t: 'agujetas', adj: 'Agujetas: una serie menos y sin ir al fallo' },
    pain: { t: 'dolor', adj: 'Dolor: cámbialo por otro que no moleste o sáltalo' },
  };
  C.MUSCLE_ST_CYCLE = [null, 'fatigue', 'doms', 'pain'];
  C.muscleAdjust = (exs, muscles) => {
    const out = [];
    if (!muscles) return out;
    (exs || []).forEach(ex => {
      const m = C.normMuscle(ex.muscle), st = muscles[m];
      if (!C.MUSCLE_ST[st]) return;
      const from = (ex.sets || []).length;
      if (st === 'doms' && from > 1) ex.sets = ex.sets.slice(0, from - 1);
      ex.adj = { st, txt: C.MUSCLE_ST[st].adj };
      out.push({ m, st, name: ex.name, from, to: ex.sets.length });
    });
    return out;
  };
  C.readinessSeries = (biometrics, start, end) => {
    const by = {};
    (biometrics || []).forEach(b => { if (b && b.date) by[b.date] = b; });
    const base = Object.values(by).filter(b => { const d = C.daysBetween(b.date, start); return d >= 1 && d <= 60; });
    const st = vals => { vals = vals.filter(v => v != null && isFinite(v)); return vals.length >= 14 ? [mean(vals), pstdev(vals) || 1e-6] : [null, null]; };
    const lnH = b => b.hrv > 0 ? Math.log(b.hrv) : null;
    const [hMu, hSd] = st(base.map(lnH)), [rMu] = st(base.map(b => b.rhr > 0 ? +b.rhr : null));
    const out = {};
    for (let k = 0, n = C.daysBetween(start, end); k <= n; k++) {
      const day = C.addDays(start, k), win = [-2, -1, 0].map(i => by[C.addDays(day, i)]).filter(Boolean);
      const roll = f => { const v = win.map(f).filter(x => x != null && isFinite(x)); return v.length >= 2 ? mean(v) : null; };
      const h = roll(lnH), r = roll(b => b.rhr > 0 ? +b.rhr : null), s = roll(b => b.sleepMin > 0 ? b.sleepMin / 60 : null);
      const parts = [];
      if (h != null && hMu != null) parts.push([.5, clip01(0.7 + 0.3 * (h - hMu) / hSd)]);
      if (r != null && rMu != null) parts.push([.2, clip01(0.7 - 0.1 * (r - rMu))]);
      if (s != null) parts.push([.3, clip01((s - 5) / (C.SLEEP_NEED_H - 5))]);
      const wear = parts.length ? parts.reduce((a, [w, v]) => a + w * v, 0) / parts.reduce((a, [w]) => a + w, 0) : null;
      const subj = C.subjReadiness(by[day]?.subj);
      out[day] = wear != null && subj != null ? 0.7 * wear + 0.3 * subj : wear ?? subj;
    }
    return out;
  };
  // Carga recomendada del día (fracción de las series planificadas) según la readiness
  C.targetLoad = r => r >= 0.6 ? 1 : r >= 0.4 ? 0.8 : 0.6;
  C.readinessAdvice = r => r == null ? null : r >= 0.6 ? { key: 'full', t: 'Sesión completa', f: 1 } : r >= 0.4 ? { key: 'reduce_20', t: 'Quita un 20 % de las series', f: 0.8 } : { key: 'reduce_40', t: 'Quita un 40 % de las series y no vayas al fallo', f: 0.6 };
  function clip01(x) { return Math.max(0, Math.min(1, x)); }

  // ── Readiness y rendimiento de una sesión ya hecha (para analizar cómo rindes según cómo llegas) ──
  // Readiness: la guardada al empezar (hoja «Antes de empezar»); si no hay, la del reloj/check-in de ese día.
  C.sessReadiness = (sess, biometrics) => {
    const st = sess?.readiness;
    if (st && st.score != null && isFinite(st.score)) return { score: +st.score, src: 'sesion', subj: st.subj || null, applied: !!st.applied };
    if (!sess?.date) return null;
    const r = C.readinessSeries(biometrics, sess.date, sess.date)[sess.date];
    return r != null ? { score: r, src: 'dia', subj: null, applied: false } : null;
  };
  // Rendimiento: cambio medio del mejor e1RM de cada ejercicio frente a la última vez que se hizo.
  const bestE1 = ex => { const v = (ex.sets || []).filter(s => C.isE1Set(s)).map(s => C.calcE1RM(+s.kg, +s.reps, s.rpe != null && s.rpe !== '' ? +s.rpe : null)).filter(Boolean); return v.length ? Math.max(...v) : null; };
  C.sessPerf = (sessions, sess) => {
    const before = (sessions || []).filter(x => x !== sess && x.id !== sess.id && (x.date < sess.date || (x.date === sess.date && (x.id || 0) < (sess.id || 0))))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.id || 0) - (a.id || 0));
    const out = [];
    (sess.exercises || []).forEach(ex => {
      const cur = bestE1(ex); if (!cur) return;
      const k = C.normExName(ex.name);
      for (const p of before) {
        const pe = (p.exercises || []).find(e => C.normExName(e.name) === k), prev = pe && bestE1(pe);
        if (prev) { out.push({ name: ex.name, cur, prev, pct: (cur - prev) / prev * 100 }); break; }
      }
    });
    if (!out.length) return null;
    return { pct: out.reduce((a, x) => a + x.pct, 0) / out.length, n: out.length, ex: out };
  };
  // Color de la readiness con los mismos cortes que el consejo (≥ 60 completa, ≥ 40 recorta un 20 %)
  C.readinessColor = r => r == null ? null : r >= 0.6 ? '#34d399' : r >= 0.4 ? '#fbbf24' : '#f87171';

  // ── Modelo de datos v2 (una fila por serie) ──
  // UUID v7: 48 bits de milisegundos + aleatorio → único entre dispositivos y ordenable por tiempo
  C.uuid7 = (ms = Date.now()) => {
    const r = new Uint8Array(10);
    const g = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (g && g.getRandomValues) g.getRandomValues(r); else for (let i = 0; i < 10; i++) r[i] = Math.floor(Math.random() * 256);
    const h = ms.toString(16).padStart(12, '0').slice(-12), x = [...r].map(b => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-7${x.slice(0, 3)}-${(8 + (r[2] & 3)).toString(16)}${x.slice(5, 8)}-${x.slice(8, 20)}`;
  };
  C.isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  // Ids estables para la escritura en v2: sesión (meta.uid), ejercicio (eid) y serie (sid). Muta `sess`.
  C.ensureV2Ids = sess => {
    if (!C.isUuid(sess.uid)) sess.uid = C.uuid7();
    (sess.exercises || []).forEach(e => { if (!C.isUuid(e.eid)) e.eid = C.uuid7(); (e.sets || []).forEach(st => { if (!C.isUuid(st.sid)) st.sid = C.uuid7(); }); });
    return sess;
  };
  // Tipos de serie de la app → v2. Drop set y rest-pause cuelgan de la serie anterior del mismo ejercicio.
  const V2_TYPE = { warmup: 'warmup', dropset: 'drop', restpause: 'rest_pause' };
  // Sesión de la app → filas de workout_sessions / exercise_entries / set_entries
  C.toV2Rows = (sess, userId, exIdOf = () => null) => {
    C.ensureV2Ids(sess);
    const iso = ms => ms ? new Date(ms).toISOString() : null;
    const startMs = Math.min(...(sess.exercises || []).flatMap(e => (e.sets || []).map(st => st.doneAt || Infinity)));
    const started = isFinite(startMs) ? iso(startMs - 60000) : `${sess.date}T12:00:00Z`;
    const session = {
      id: sess.uid, user_id: userId, local_date: sess.date, started_at: started,
      ended_at: sess.durationMin ? new Date(Date.parse(started) + sess.durationMin * 60000).toISOString() : null,
      status: 'completed', template_name: sess.name || null, is_deload: false,
      time_budget_min: sess.timeBudget || null, planned_hard_sets: +sess.plannedSets || null,
      readiness: sess.readiness || null, legacy_session_id: sess.id, revision: 0,
    };
    const entries = [], sets = [];
    (sess.exercises || []).forEach((e, ord) => {
      const kind = C.exKind(e);
      entries.push({ id: e.eid, session_id: sess.uid, user_id: userId, exercise_id: exIdOf(e.name) ?? null, name_snapshot: e.name, ord, kind,
        prescription: null, notes: e.notes || null });
      (e.sets || []).forEach((st, idx) => {
        const t0 = st.type || 'normal', prev = e.sets[idx - 1];
        let type = V2_TYPE[t0] || 'working', parent = null;
        if ((type === 'drop' || type === 'rest_pause')) { if (prev) parent = prev.sid; else type = 'working'; }
        const warm = type === 'warmup', rpe = C.validRpe(st.rpe) ? +st.rpe : (t0 === 'failure' ? 10 : null);
        // valores imposibles (peso negativo, más de 100 reps…) se guardan vacíos: la base de datos los rechazaría
        const num = (v, max, dec) => v != null && v !== '' && isFinite(+v) && +v >= 0 && +v <= max ? (dec ? Math.round(+v * 100) / 100 : Math.round(+v)) : null;
        const src = warm || rpe == null ? null : st.effortSrc === 'copied' ? 'copied_prev' : st.effortSrc === 'logged' ? 'logged' : 'legacy';
        sets.push({ id: st.sid, entry_id: e.eid, session_id: sess.uid, user_id: userId, idx, set_type: type, parent_set_id: parent,
          load_kg: num(st.kg, 9999.99, true), reps: num(st.reps, 100), rir: warm || rpe == null ? null : 10 - rpe, rpe: warm ? null : rpe,
          effort_source: src, completed: !!(st.done || st.kg), completed_at: isFinite(+st.doneAt) && +st.doneAt > 1e12 ? iso(+st.doneAt) : null, rest_before_s: num(st.restS, 1e6),
          input_method: null, revision: 0 });
      });
    });
    return { session, entries, sets };
  };

  // ── Health Connect → biometría diaria ──
  // samples por tipo tal como los devuelve @capgo/capacitor-health. Día = fecha local (el sueño cuenta el día en que te despiertas).
  const median = a => { const v = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };
  C.healthDaily = byType => {
    const out = {}, day = iso => C.isoDate(new Date(iso)), get = d => (out[d] = out[d] || { date: d });
    const sl = {};
    (byType.sleep || []).forEach(x => {
      const st = Date.parse(x.startDate), en = Date.parse(x.endDate); if (!(en > st)) return;
      const stages = Array.isArray(x.stages) && x.stages.length ? x.stages : null;
      const asleep = stages ? stages.filter(g => !['awake', 'inBed'].includes(g.stage)).reduce((a, g) => a + (+g.durationMinutes || 0), 0)
        : (x.sleepState === 'awake' || x.sleepState === 'inBed') ? 0 : (+x.value || (en - st) / 60000);
      const d = day(x.endDate); (sl[d] = sl[d] || []).push({ asleep, bed: (en - st) / 60000 });
    });
    Object.entries(sl).forEach(([d, a]) => {
      const tot = a.reduce((s, x) => s + x.asleep, 0), main = a.reduce((m, x) => x.bed > m.bed ? x : m, a[0]);
      if (tot > 0) { const o = get(d); o.sleepMin = Math.round(tot); o.sleepEff = main.bed ? Math.round(Math.min(1, main.asleep / main.bed) * 100) / 100 : null; }
    });
    const per = (list, f) => { const g = {}; (list || []).forEach(x => { const v = +x.value; if (isFinite(v) && v > 0) (g[day(x.startDate)] = g[day(x.startDate)] || []).push({ v, h: new Date(x.startDate).getHours(), t: Date.parse(x.startDate), src: x.sourceId || x.sourceName || '?' }); }); Object.entries(g).forEach(([d, a]) => f(d, a)); };
    per(byType.restingHeartRate, (d, a) => { get(d).rhr = Math.round(median(a.map(x => x.v)) * 10) / 10; });
    per(byType.heartRateVariability, (d, a) => { const night = a.filter(x => x.h < 10); get(d).hrv = Math.round(median((night.length ? night : a).map(x => x.v)) * 10) / 10; });
    per(byType.weight, (d, a) => { get(d).weight = Math.round(a.reduce((m, x) => x.t > m.t ? x : m).v * 100) / 100; });
    // pasos: suma por fuente y se queda la fuente con más pasos (el móvil y la pulsera no se suman dos veces)
    per(byType.steps, (d, a) => { const bySrc = {}; a.forEach(x => { bySrc[x.src] = (bySrc[x.src] || 0) + x.v; }); get(d).steps = Math.round(Math.max(...Object.values(bySrc))); });
    return Object.values(out).sort((a, b) => a.date.localeCompare(b.date));
  };
  // Frecuencia cardiaca de cada serie (con su hora): media y máxima desde ~3 s por repetición + 10 s antes hasta 5 s después
  C.attachSetHr = (sessions, hrSamples) => {
    const hr = (hrSamples || []).map(x => ({ t: Date.parse(x.startDate), v: +x.value })).filter(x => isFinite(x.t) && x.v > 0).sort((a, b) => a.t - b.t);
    let changed = 0;
    if (!hr.length) return changed;
    (sessions || []).forEach(s => (s.exercises || []).forEach(e => (e.sets || []).forEach(st => {
      if (!st.doneAt || st.hr) return;
      const from = st.doneAt - ((+st.reps || 8) * 3 + 10) * 1000, to = st.doneAt + 5000, v = hr.filter(x => x.t >= from && x.t <= to).map(x => x.v);
      if (v.length) { st.hr = { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), max: Math.max(...v) }; s._hrChanged = true; changed++; }
    })));
    return changed;
  };

  // ── Series que valen para estimar el e1RM ──
  // Fuera los calentamientos (rampa) y los clusters: sus repeticiones llevan pausas dentro y lo inflarían.
  C.isE1Set = s => { const t = s?.type || 'normal'; return t !== 'warmup' && t !== 'cluster'; };

  // ── Rampa de calentamiento ──
  // 50 / 70 / 85 % del peso de trabajo de hoy. Son series de tipo «warmup»: no cuentan en el volumen, el IHO ni el e1RM.
  C.WARM_RAMP = [{ p: .5, reps: 8 }, { p: .7, reps: 5 }, { p: .85, reps: 3 }];
  C.WARM_REST = 60; // descanso tras una serie de calentamiento
  C.rampKg = (work, p) => { const w = +work; if (!(w > 0)) return null; const st = w >= 20 ? 2.5 : 1; return Math.max(st, Math.round(w * p / st) * st); };
  C.rampSets = () => C.WARM_RAMP.map(r => ({ kg: null, reps: null, rpe: null, done: false, type: 'warmup', ramp: r.p }));

  // ── Superseries automáticas (solo si el tiempo no llega) ──
  // Se emparejan ejercicios que no comparten músculo: antagonistas o zonas distintas. Nunca los multiarticulares pesados.
  const ANTAG = [['Bíceps', 'Tríceps'], ['Pectoral', 'Espalda'], ['Cuádriceps', 'Isquiosurales'], ['Deltoides anterior', 'Espalda'],
    ['Deltoides posterior', 'Pectoral'], ['Deltoides anterior', 'Deltoides posterior'], ['Aductores', 'Abductores'], ['Abdomen', 'Lumbar']];
  const isAntag = (a, b) => ANTAG.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const mainMuscles = (profile, e) => C.credits(profile, e).filter(c => c.w >= .5).map(c => c.m);
  C.sharesMuscle = (profile, a, b) => { const B = new Set(mainMuscles(profile, b)); return mainMuscles(profile, a).some(m => B.has(m)); };
  // Parejas posibles, de mejor a peor: dos aislamientos → aislamiento + multiarticular → dos multiarticulares antagonistas
  C.ssPairs = (exs, profile) => {
    const out = [];
    for (let i = 0; i < exs.length; i++) for (let j = i + 1; j < exs.length; j++) {
      const a = exs[i], b = exs[j], ka = C.exKind(a), kb = C.exKind(b);
      if (ka === 'compound_heavy' || kb === 'compound_heavy' || a.adj?.st === 'pain' || b.adj?.st === 'pain') continue;
      if (C.sharesMuscle(profile, a, b)) continue;
      const iso = (ka === 'isolation') + (kb === 'isolation'), ant = isAntag(C.normMuscle(a.muscle), C.normMuscle(b.muscle));
      if (!iso && !ant) continue;
      out.push({ i, j, ant, tier: (iso === 2 ? 0 : iso === 1 ? 2 : 4) + (ant ? 0 : 1), gap: j - i, dn: Math.abs((a.sets || []).length - (b.sets || []).length) });
    }
    return out.sort((x, y) => x.tier - y.tier || x.dn - y.dn || x.gap - y.gap || y.i - x.i);
  };
  C.SET_S = 40; C.SS_SWITCH_S = 15; // segundos por serie y para cambiar de ejercicio dentro de la superserie
  // Descanso al cerrar la vuelta: cada músculo ya ha descansado mientras trabajaba el otro (serie + cambio)
  C.ssRest = (rA, rB) => Math.max(60, Math.ceil((Math.max(+rA || 90, +rB || 90) - C.SET_S - C.SS_SWITCH_S) / 15) * 15);
  // Minutos de una sesión: 5 fijos + series y descansos + cambio de máquina entre ejercicios + calentamientos + superseries (e.ss).
  // Los ejercicios a un lado y luego al otro (e.split) son dos series de trabajo. o = {readiness, f}: con mala recuperación el
  // temporizador alarga los descansos, y f ajusta el total a lo que tardas de verdad (timeFactor).
  C.EX_SWITCH_S = 90;
  C.estMinutes = (exs, base, mode, o = {}) => {
    const isW = s => (s?.type || 'normal') === 'warmup', L = (exs || []).filter(e => !e.optional), n = e => (e.sets || []).filter(s => !isW(s)).length;
    const work = e => C.SET_S * (e.split ? 2 : 1), rest = e => C.exRest(e, base, mode, o.readiness);
    let s = 0, blocks = 0; const seen = new Set();
    L.forEach(e => {
      s += (e.ramp ? C.WARM_RAMP.length : (e.sets || []).filter(isW).length) * (25 + C.WARM_REST);
      if (seen.has(e)) return;
      blocks++;
      const r = rest(e), p = e.ss ? L.find(x => x !== e && x.ss === e.ss) : null;
      if (!p) { s += n(e) * (work(e) + r); return; }
      seen.add(p);
      const rp = rest(p), k = Math.min(n(e), n(p));
      s += k * (work(e) + work(p) + C.SS_SWITCH_S + C.ssRest(r, rp)) + (n(e) - k) * (work(e) + r) + (n(p) - k) * (work(p) + rp);
    });
    return (5 + (s + Math.max(0, blocks - 1) * C.EX_SWITCH_S) / 60) * (o.f || 1);
  };
  // Cuánto tardas de verdad frente al cálculo: mediana de tus últimas 12 sesiones con duración (mínimo 4). La mediana ignora
  // el día que te olvidaste de finalizar. restOf(sesión) → {rest, mode} de su rutina.
  C.timeFactor = (sessions, restOf) => {
    const R = (sessions || []).filter(s => s?.durationMin >= 15 && s.durationMin <= 180).sort((a, b) => b.date.localeCompare(a.date)).map(s => {
      const ex = (s.exercises || []).map(e => ({ ...e, optional: false, sets: (e.sets || []).filter(x => x.done || x.kg || x.reps) })).filter(e => e.sets.length);
      if (ex.reduce((a, e) => a + e.sets.filter(C.isWorkSet).length, 0) < 6) return null;
      const q = restOf?.(s) || {};
      return s.durationMin / C.estMinutes(ex, q.rest || 90, q.mode, { readiness: s.readiness?.score });
    }).filter(v => v != null).slice(0, 12);
    if (R.length < 4) return { f: 1, n: R.length };
    return { f: Math.round(Math.max(.8, Math.min(1.7, med(R))) * 100) / 100, n: R.length };
  };
  // Plan para el tiempo disponible. Si no cabe: 1.º superseries (las justas) · 2.º aislamientos opcionales, al final
  C.planTime = (exs, base, budget, mode, opt = {}) => {
    let out = exs.map(e => { const o = { ...e, optional: false }; delete o.ss; return o; });
    const mins = L => C.estMinutes(L, base, mode, opt);
    let est = mins(out);
    const cut = [], full = est, max = budget + 2; // la estimación no es exacta: 2 min de margen antes de juntar o recortar más
    if (opt.ss && est > max) {
      let g = 0; const cand = C.ssPairs(out, opt.profile), src = out;
      for (const c of cand) {
        if (est <= max) break;
        const a = src[c.i], b = src[c.j];
        if (a.ss || b.ss) continue;
        a.ss = b.ss = String.fromCharCode(65 + g++); est = mins(src);
      }
    }
    for (let i = out.length - 1; i >= 0 && est > max; i--) if (C.exKind(out[i]) === 'isolation') {
      const e = out[i];
      if (e.ss) { const p = out.find(x => x !== e && x.ss === e.ss); if (p) delete p.ss; delete e.ss; }
      e.optional = true; cut.unshift(e.name); est = mins(out);
    }
    // Las parejas van seguidas. El segundo sube junto al primero salvo que se salte otro ejercicio de su mismo músculo
    const list = out.filter(e => !e.optional);
    [...new Set(list.map(e => e.ss).filter(Boolean))].forEach(id => {
      const i = list.findIndex(e => e.ss === id), j = list.findIndex((e, k) => k > i && e.ss === id);
      if (j < 0 || j === i + 1) return;
      const jumps = list.slice(i + 1, j).some(e => C.sharesMuscle(opt.profile, e, list[j]));
      if (jumps) { const [a] = list.splice(i, 1); list.splice(j - 1, 0, a); } else { const [b] = list.splice(j, 1); list.splice(i + 1, 0, b); }
    });
    const pairs = [...new Set(list.map(e => e.ss).filter(Boolean))].map(id => list.filter(e => e.ss === id).map(e => e.name));
    return { exs: [...list, ...out.filter(e => e.optional)], estMin: Math.round(est), fullMin: Math.round(full), cut, pairs, fits: est <= max };
  };

  // ── Patrón de movimiento y sustitutos ──
  const PATTERNS = [
    ['Pectoral', [[/apertura|cruce|crossover|pec ?deck|contractora|\bfly/, 'apertura'], [/pull ?over/, 'pullover'], [/inclinad|incline|ligera inclinacion/, 'press inclinado'], [/fondo|\bdip|declinad|decline/, 'press declinado / fondos'], [/./, 'press plano']]],
    ['Espalda', [[/pull ?over|brazos rectos|straight/, 'pullover'], [/jalon|pulldown|dominad|pull ?up|\bchin/, 'tracción vertical'], [/encogimiento|shrug/, 'encogimiento'], [/peso muerto|deadlift|rack pull/, 'bisagra'], [/hiperext|hyperext/, 'extensión lumbar'], [/remo|\brow\b|seal/, 'remo']]],
    ['Cuádriceps', [[/extension|sissy/, 'extensión de rodilla'], [/zancada|lunge|bulgar|split|step|subida al cajon/, 'unilateral de pierna'], [/sentadilla|squat|prensa|leg press|hack|pendul|belt/, 'sentadilla / prensa']]],
    ['Isquiosurales', [[/curl|nordic/, 'flexión de rodilla'], [/./, 'bisagra de cadera']]],
    ['Glúteos', [[/thrust|puente|bridge/, 'empuje de cadera'], [/abduc/, 'abducción'], [/patada|kick/, 'patada'], [/peso muerto|rumano|\brdl\b|morning|buenos dias|hiperext|hyperext/, 'bisagra de cadera'], [/./, 'sentadilla / zancada']]],
    ['Deltoides anterior', [[/elevacion|raise/, 'elevación'], [/./, 'press vertical']]],
    ['Deltoides lateral', [[/press|militar/, 'press vertical'], [/remo|upright/, 'remo al mentón'], [/./, 'elevación lateral']]],
    ['Bíceps', [[/martillo|hammer(?! strength)|inverso|reverse/, 'curl neutro / inverso'], [/bayesian|banco inclinado|inclinad|incline/, 'curl en estiramiento'], [/predicador|scott|preacher|arana|spider|concentrad/, 'curl en acortamiento'], [/./, 'curl']]],
    ['Tríceps', [[/katana|cabeza|overhead|frances|french|copa|skull|rompecraneo/, 'extensión sobre la cabeza'], [/press|cerrado|fondo|\bdip|\bjm\b|kaz/, 'press de tríceps'], [/./, 'extensión hacia abajo']]],
    ['Gemelo/Sóleo', [[/sentad|seated/, 'gemelo sentado'], [/./, 'gemelo de pie']]],
  ];
  C.movePattern = (name, muscle) => { const m = C.normMuscle(muscle), n = fold(name), P = PATTERNS.find(x => x[0] === m); return P?.[1].find(([re]) => re.test(n))?.[1] || m || null; };
  // Ejercicios que trabajan lo mismo, ordenados. mode 'busy' (máquina ocupada): prima lo que ya conoces y otro material;
  // mode 'swap' (cambio por estancamiento): prima un estímulo parecido pero que NO tengas ya en tus rutinas.
  C.substitutes = ({ catalog, ex, profile, sessions, exclude, mode = 'busy', limit = 8 }) => {
    const k0 = fold(ex.name), m0 = C.normMuscle(ex.muscle), pat0 = C.movePattern(ex.name, ex.muscle), kind0 = C.exKind(ex);
    const eq0 = ex.equipment || (catalog || []).find(c => fold(c.name) === k0)?.equipment || '';
    const sec0 = new Set(C.credits(profile, { name: ex.name, muscle: ex.muscle }).slice(1).map(c => c.m)), ban = new Set([...(exclude || [])].map(fold));
    const hist = {};
    (sessions || []).forEach(s => (s.exercises || []).forEach(e => {
      const ws = (e.sets || []).filter(x => C.isWorkSet(x) && C.isE1Set(x)); if (!ws.length) return;
      const k = fold(e.name), h = hist[k] = hist[k] || { n: 0, date: '', muscle: e.muscle, name: e.name };
      h.n++; if (s.date > h.date) { const top = ws.reduce((a, b) => (+b.kg || 0) > (+a.kg || 0) ? b : a); h.date = s.date; h.kg = top.kg; h.reps = top.reps; }
    }));
    const pool = new Map();
    (catalog || []).forEach(c => pool.set(fold(c.name), c));
    Object.entries(hist).forEach(([k, h]) => { if (!pool.has(k)) pool.set(k, { name: h.name, muscle: h.muscle, equipment: '' }); });
    const out = [];
    pool.forEach((c, k) => {
      if (k === k0 || ban.has(k) || C.normMuscle(c.muscle) !== m0) return;
      const pat = C.movePattern(c.name, c.muscle), why = []; let sc = 0;
      if (pat === pat0) { sc += 4; why.push('mismo movimiento'); } else why.push(pat);
      if (C.exKind(c) === kind0) sc += 1.5;
      const sec = C.credits(profile, { name: c.name, muscle: c.muscle }).slice(1).map(x => x.m), inter = sec.filter(m => sec0.has(m)).length, uni = new Set([...sec, ...sec0]).size;
      sc += 2 * (uni ? inter / uni : 1);
      if (c.equipment && eq0 && c.equipment !== eq0) { sc += mode === 'busy' ? 1.5 : .5; why.push(c.equipment); }
      const h = hist[k];
      if (h) { sc += mode === 'busy' ? 1 + Math.min(1, h.n / 6) : 0; why.push(`hecho ${h.n} ${h.n === 1 ? 'vez' : 'veces'}`); }
      out.push({ name: c.name, muscle: c.muscle, equipment: c.equipment || '', pattern: pat, same: pat === pat0, score: sc, why, last: h ? { kg: h.kg, reps: h.reps, date: h.date } : null });
    });
    return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
  };

  // ── Recuperación muscular estimada (0–100 %) ──
  // Cada sesión deja una carga por músculo (series × crédito × coste según RIR) que se disipa en 24–96 h: más series y
  // más cerca del fallo → más horas; los músculos pequeños, algo menos; dormir o recuperarte mal lo alarga.
  // Es una estimación para decidir, no una medida: el check-in de hoy (cansado / agujetas / dolor) manda sobre ella.
  C.REC_BIG = REST_BIG;
  const sessTime = s => { const t = Math.max(0, ...(s.exercises || []).flatMap(e => (e.sets || []).map(x => +x.doneAt || 0))); if (t > 1e12) return t; const [y, m, d] = s.date.split('-').map(Number); return new Date(y, m - 1, d, 19).getTime(); };
  C.muscleRecovery = ({ sessions, profile, biometrics, now }) => {
    const T = now || Date.now(), today = C.isoDate(new Date(T)), from = C.addDays(today, -5), R = {}, lastDay = {};
    const ready = C.readinessSeries(biometrics, from, today);
    (sessions || []).filter(s => s && s.date && s.date <= today).forEach(s => {
      const t = sessTime(s), L = {};
      (s.exercises || []).forEach(e => { const cr = C.credits(profile, e); (e.sets || []).forEach(st => { if (!C.isWorkSet(st)) return; const f = C.fatCost(C.setRir(st) ?? 2); cr.forEach(({ m, w }) => { if (w >= .5) L[m] = (L[m] || 0) + w * f; if (w === 1 && !(lastDay[m] > s.date)) lastDay[m] = s.date; }); }); });
      if (s.date < from || t > T) return;
      const rv = Object.entries(ready).filter(([d, v]) => v != null && d >= s.date).map(([, v]) => v);
      const recF = rv.length ? Math.max(.85, Math.min(1.25, 1 + (.7 - mean(rv)) * .6)) : 1;
      Object.entries(L).forEach(([m, l]) => {
        const H = Math.max(24, Math.min(96, 20 + 7 * l)) * (REST_BIG.has(m) ? 1 : .85) * recF;
        (R[m] = R[m] || []).push({ h: (T - t) / 36e5, H, a: Math.min(1, l / 5), load: l, date: s.date });
      });
    });
    const subj = (biometrics || []).find(b => b.date === today)?.subj?.muscles || {}, CAP = { fatigue: 65, doms: 45, pain: 20 };
    const out = {};
    new Set([...Object.keys(lastDay), ...Object.keys(R), ...Object.keys(subj)]).forEach(m => {
      const at = dh => 100 * (1 - Math.min(1, (R[m] || []).reduce((a, x) => a + x.a * Math.max(0, 1 - (x.h + dh) / x.H), 0)));
      let pct = at(0), left = 0; while (left < 144 && at(left) < 90) left += 3;
      const st = CAP[subj[m]] ? subj[m] : null;
      if (st) pct = Math.min(pct, CAP[st]);
      const days = lastDay[m] ? C.daysBetween(lastDay[m], today) : null;
      out[m] = { pct: Math.round(pct), hLeft: left, days, subj: st, state: pct >= 85 ? 'ready' : pct >= 60 ? 'almost' : 'tired' };
    });
    return out;
  };
  C.REC_ST = { ready: { t: 'Recuperado', c: '#34d399' }, almost: { t: 'Casi', c: '#fbbf24' }, tired: { t: 'Recuperándose', c: '#f43f5e' } };

  // ── Historial de rendimiento de un ejercicio ──
  // Una entrada por día con el rendimiento de sus 2 mejores series. Si ese día no se apuntó el esfuerzo se supone el habitual de ese ejercicio
  // (suponer «al fallo» fingiría caídas). Con más de 14 reps efectivas no hay e1RM: se usa un índice carga × reps para todo
  // el historial del ejercicio; sin peso, las repeticiones hasta el fallo.
  const med = a => { const v = [...a].sort((x, y) => x - y), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };
  C.perfHistory = (sessions, profile, name, end, days = 120) => {
    const k = fold(name), from = C.addDays(end, -days), raw = [];
    (sessions || []).forEach(s => {
      if (!s?.date || s.date < from || s.date > end) return;
      (s.exercises || []).forEach((e, idx) => {
        if (fold(e.name) !== k) return;
        const all = (e.sets || []).filter(C.isWorkSet), sets = all.filter(x => C.isE1Set(x) && +x.reps > 0);
        if (!sets.length) return;
        const muscle = C.normMuscle(e.muscle);
        const prior = (s.exercises || []).slice(0, idx).reduce((a, p) => { const c = C.credits(profile, p).find(x => x.m === muscle); return c && c.w >= .5 ? a + c.w * (p.sets || []).filter(C.isWorkSet).length : a; }, 0);
        raw.push({ d: s.date, id: s.id, s, e, idx, prior, sets, all, light: C.isDeloadDate(profile, s.date) || e.step === 'deload' });
      });
    });
    raw.sort((a, b) => a.d.localeCompare(b.d) || (a.id || 0) - (b.id || 0));
    const rirs = raw.flatMap(h => h.sets.map(C.setRir)).filter(v => v != null), usual = Math.min(4, med(rirs) ?? 2);
    const eff = x => C.setRir(x) ?? usual;
    const noKg = raw.filter(h => !h.sets.some(x => +x.kg > 0)).length > raw.length / 2;
    // Media de las 2 mejores series: con una sola, medio punto de RIR mal calculado ya parece progreso o caída
    const top2 = v => { const t = v.filter(x => x > 0).sort((a, b) => b - a).slice(0, 2); return t.length ? mean(t) : null; };
    const e1 = h => top2(h.sets.map(x => C.calcE1RM(+x.kg, +x.reps, 10 - eff(x))));
    const mode = noKg ? 'reps' : raw.filter(h => e1(h) == null).length > raw.length / 3 ? 'idx' : 'e1rm';
    raw.forEach(h => {
      h.v = mode === 'reps' ? top2(h.sets.map(x => +x.reps + eff(x))) : mode === 'idx' ? top2(h.sets.map(x => (+x.kg || 0) * (1 + (+x.reps + eff(x)) / 30))) : e1(h);
      const r = h.sets.map(C.setRir).filter(v => v != null); h.rir = r.length ? mean(r) : null; h.fail = r.length ? r.filter(v => v <= 0).length / r.length : null; h.logged = r.length / h.sets.length;
      const rs = h.sets.slice(1).map(x => x.restS).filter(v => v != null && isFinite(v)); h.rest = rs.length ? mean(rs) : null;
      const same = h.sets.filter(x => +x.kg === +h.sets[0].kg); h.drop = same.length >= 3 ? 1 - +same[same.length - 1].reps / +same[0].reps : null;
      h.reps = med(h.sets.map(x => +x.reps));
    });
    const H = []; // un valor por día
    raw.filter(h => h.v > 0).forEach(h => { const l = H[H.length - 1]; if (l && l.d === h.d) { if (h.v > l.v) H[H.length - 1] = h; } else H.push(h); });
    return { h: H, mode, usual };
  };

  // ── ¿Está estancado? ──
  // Se mira la tendencia de las últimas 8 semanas (≥ 5 sesiones repartidas en ≥ 4 semanas), no una mala tarde: la marca de
  // un día varía un ±2–3 % por el sueño, el redondeo del peso o el RIR. Estancado = la tendencia sube menos de un 0,5 % al mes
  // y ninguna de las 2 últimas sesiones es tu mejor marca. Retrocede = baja un 1,5 % al mes o más y las 3 últimas lo confirman.
  C.STALL = { days: 56, minN: 5, minDays: 28, fresh: 21, flat: .5, down: -1.5 };
  const slope4w = h => { if (h.length < 3) return 0; const x = h.map(q => C.daysBetween(h[0].d, q.d)), y = h.map(q => q.v), mx = mean(x), my = mean(y), sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0); return sxx && my ? x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0) / sxx * 28 / my * 100 : 0; };
  C.stallCheck = (hist, end) => {
    const all = (hist || []).filter(x => !x.light), K = C.STALL;
    if (!all.length) return { st: 'few', n: 0 };
    const last = all[all.length - 1], h = all.filter(x => C.daysBetween(x.d, last.d) < K.days), n = h.length;
    if (C.daysBetween(last.d, end) > K.fresh) return { st: 'old', n };
    if (n < K.minN || C.daysBetween(h[0].d, last.d) < K.minDays) return { st: 'few', n };
    let bi = 0; h.forEach((x, i) => { if (x.v > h[bi].v) bi = i; });
    const pct = slope4w(h), r3 = mean(h.slice(-3).map(x => x.v)), p3 = mean(h.slice(-6, -3).map(x => x.v)), days = C.daysBetween(h[bi].d, last.d);
    const base = { n, pct, best: h[bi].v, bestDate: h[bi].d, since: n - 1 - bi, days, weeks: Math.max(1, Math.round(days / 7)), last: last.v };
    if (pct >= K.flat || bi >= n - 2) return { st: 'ok', ...base };
    return { st: pct <= K.down && r3 < p3 ? 'down' : 'flat', ...base };
  };

  // ── Qué cambiar para salir del estancamiento ──
  // Primero la causa medida (cansancio, esfuerzo, descanso, volumen, orden), después el rango y las técnicas; el ejercicio, lo último.
  C.STEP_NEED = { partials: 4, cluster: 4, reps: 4, vol_up: 4 }; // sesiones para juzgar un cambio (por defecto 3)
  C.STEP_NAMES = { deload: 'Descarga de este ejercicio', load: 'Subir ya el peso', effort_up: 'Más cerca del fallo', effort_down: 'Menos series al fallo', rest: 'Más descanso', order: 'Hacerlo antes en la sesión',
    vol_down: 'Una serie menos', vol_up: 'Una serie más', reps: 'Cambiar el rango de repeticiones', partials: 'Parciales en estiramiento', cluster: 'Última serie en cluster', swap: 'Cambiar de ejercicio' };
  C.stallMetrics = ({ hist, check, sessions, profile, biometrics, end, muscle, kind, down, active, hi }) => {
    const h = (hist || []).filter(x => !x.light), R = h.slice(-3), av = (f, min = 1) => { const v = R.map(f).filter(x => x != null && isFinite(x)); return v.length >= min ? mean(v) : null; };
    const m = C.normMuscle(muscle), lm = C.landmarks(profile, m), from = C.addDays(end, -27);
    const ss = (sessions || []).filter(s => s.date >= from && s.date <= end && !C.isDeloadDate(profile, s.date));
    let vol = 0; ss.forEach(s => (s.exercises || []).forEach(e => { const c = C.credits(profile, e).find(x => x.m === m); if (c) vol += c.w * (e.sets || []).filter(C.isWorkSet).length; }));
    const first = (sessions || []).reduce((a, s) => s.date && s.date < a ? s.date : a, end), wk = Math.max(1, Math.min(28, C.daysBetween(first > from ? first : from, end) + 1) / 7);
    const rec = R.map(x => { const t = Math.min(...(x.e.sets || []).map(q => +q.doneAt || Infinity)); const now = isFinite(t) && t > 1e12 ? t - 6e5 : new Date(...x.d.split('-').map((v, i) => i === 1 ? v - 1 : +v), 18).getTime(); return C.muscleRecovery({ sessions: (sessions || []).filter(s => s.id !== x.id && s.date <= x.d), profile, biometrics: [], now })[m]?.pct ?? null; }).filter(v => v != null);
    // ¿Lleva 3 sesiones con el mismo peso aunque ya tocaba subirlo? (≥ 12 reps efectivas, o el tope del rango con 2 en reserva)
    const top = R.map(x => Math.max(...x.sets.map(q => +q.kg || 0))), er = R.map(x => Math.min(...x.sets.filter(q => +q.kg === Math.max(...x.sets.map(z => +z.kg || 0))).map(q => C.effReps(+q.reps, q.rpe ?? 8))));
    const rirAt = x => C.mesoWeekAt(profile, x.d)?.rir;
    const easy = R.length >= 3 && top[0] > 0 && top.every(k => k === top[0]) && (er.every(v => v >= 12) || (hi && R.every(x => x.reps >= hi && (x.rir ?? 2) >= 2)));
    return { easy, topKg: top[0], rirPlan: av(rirAt), rd: av(x => C.sessReadiness(x.s, biometrics)?.score), rec: rec.length ? mean(rec) : null, rir: R.reduce((a, x) => a + x.logged, 0) / Math.max(1, R.length) >= .5 ? av(x => x.rir) : null, fail: av(x => x.fail), drop: av(x => x.drop), rest: av(x => x.rest),
      restLo: C.REST_TARGET[kind][0], prior: av(x => x.prior), pos: av(x => x.idx + 1), vol: vol / wk, lm, reps: av(x => x.reps), sets: av(x => x.all.length), systemic: active >= 4 ? down / active : 0, down, active, st: check.st };
  };
  C.stallProposals = (M, { muscle, kind, tried = [], lastOf = false }) => {
    const f1 = v => C.f1(v).replace('.', ','), P = [], add = (id, p, why, how, extra) => P.push({ id, p, name: C.STEP_NAMES[id], why, how, cause: p >= 70, ...extra }), pc = v => Math.round(v * 100), iso = kind === 'isolation', m = C.normMuscle(muscle);
    // 1 · Causas medidas
    const tired = [M.rd != null && M.rd < .5 && `llegas con la readiness en ${pc(M.rd)}`, M.systemic >= .4 && `${M.down} de tus ${M.active} ejercicios también bajan`, M.rec != null && M.rec < 65 && `${m} llega recuperado solo al ${Math.round(M.rec)} %`].filter(Boolean);
    if (tired.length && (M.st === 'down' || tired.length > 1 || M.systemic >= .4)) add('deload', 95, `Parece cansancio, no falta de estímulo: ${tired.join(' y ')}.`, 'La próxima sesión: mitad de series, un 10 % menos de peso y lejos del fallo (RIR 4). Después vuelves a tu peso.', { systemic: M.systemic >= .4 });
    if (M.easy && !(M.rir >= 3)) add('load', 93, `Llevas 3 sesiones con ${f1(M.topKg)} kg y ya haces las repeticiones para subir.`, 'Pasa al siguiente peso que tengas, aunque vuelvas a la parte baja del rango de repeticiones.');
    if (M.rir != null && M.rir >= Math.max(3, (M.rirPlan ?? 0) + 1)) add('effort_up', 92, `Terminas las series con ${f1(M.rir)} repeticiones en reserva de media: el estímulo se queda corto.`, 'Mismo peso, pero acaba cada serie a RIR 1–2.');
    if (M.rest != null && M.rest < M.restLo) add('rest', 90, `Descansas ${Math.round(M.rest)} s de media y este ejercicio pide al menos ${M.restLo} s.`, 'La app te sube el descanso de este ejercicio.');
    if (M.lm && M.vol > M.lm.mrv) add('vol_down', 86, `${m} lleva ${f1(M.vol)} series por semana, por encima de tu Vol Máx (${M.lm.mrv}).`, 'Una serie menos de este ejercicio en cada sesión.');
    else if (M.rec != null && M.rec < 65 && M.sets >= 3) add('vol_down', 79, `Cuando te toca, ${m} aún va al ${Math.round(M.rec)} % de recuperación.`, 'Una serie menos de este ejercicio, para llegar más fresco sin cambiar tus días.');
    if (M.fail != null && M.fail >= .6 && (M.drop == null || M.drop >= .2)) add('effort_down', 84, `Llevas al fallo el ${pc(M.fail)} % de las series${M.drop != null ? ` y pierdes un ${pc(M.drop)} % de repeticiones de la primera a la última` : ''}.`, 'Deja 1–2 repeticiones en reserva y guarda el fallo para la última serie.');
    if (!lastOf && (M.prior >= 3 || M.pos >= 4)) add('order', M.prior >= 3 ? 82 : 72, M.prior >= 3 ? `Lo haces cuando ${m} ya lleva ${f1(M.prior)} series encima.` : `Lo haces el ${Math.round(M.pos)}.º de la sesión, ya con cansancio.`, 'Pásalo por delante de los que usan el mismo músculo. El que quede detrás rendirá algo menos.');
    if (M.lm && M.vol < M.lm.mev) add('vol_up', 78, `${m} recibe ${f1(M.vol)} series por semana, por debajo de tu Vol Mín (${M.lm.mev}).`, 'Una serie más de este ejercicio en cada sesión.');
    // 2 · Pequeños cambios de estímulo
    const lo = M.reps == null ? null : iso ? (M.reps >= 12 ? [8, 10] : [12, 15]) : (M.reps >= 8 ? [5, 8] : [8, 12]);
    if (iso || m === 'Espalda') add('partials', 62, 'Sin una causa clara, toca variar el estímulo sin cambiar de ejercicio.', 'En la última serie, cuando no salga otra repetición completa, haz 4–6 parciales en la mitad estirada del recorrido. Apunta solo las completas.');
    else add('cluster', 62, 'Sin una causa clara, toca variar el estímulo sin cambiar de ejercicio.', 'Última serie en bloques: mismo peso, 3–4 bloques de 3–4 repeticiones con 20 s entre ellos. Apunta el total; no cuenta para el e1RM.');
    if (lo) add('reps', 58, `Llevas tiempo alrededor de ${Math.round(M.reps)} repeticiones.`, `Unas semanas a ${lo[0]}–${lo[1]} repeticiones. La app te calcula el peso de partida.`, { range: lo });
    if (M.lm && M.vol >= M.lm.mev && M.vol < M.lm.mav && (M.rd == null || M.rd >= .55) && !(M.rec < 65)) add('vol_up', 46, `Tienes margen: ${f1(M.vol)} series por semana de ${m} y tu óptimo es ${M.lm.mav}.`, 'Una serie más de este ejercicio en cada sesión.');
    // 3 · Último recurso
    const failed = tried.filter(t => !t.ok).length, done = new Set(tried.map(t => t.id));
    add('swap', failed >= 3 ? 99 : 10, failed >= 3 ? `Ya has probado ${failed} cambios sin resultado.` : 'Si nada de lo anterior funciona.', 'Cámbialo por una variante que trabaje lo mismo. Podrás volver a él más adelante.');
    return P.filter(x => x.id === 'swap' || !done.has(x.id)).sort((a, b) => b.p - a.p);
  };
  // ¿Funciona el cambio? Compara la media de sus últimas 3 sesiones con la de las 3 anteriores a empezarlo (step.base).
  // run = aún faltan sesiones · ok = +1 % o más · fail = no ha servido · worn = sirvió, pero se ha vuelto a estancar
  C.stepEval = (hist, step) => {
    const need = C.STEP_NEED[step.id] || 3, A = (hist || []).filter(x => !x.light && x.d >= step.from && (step.id === 'deload' || x.e?.step === step.id)), n = A.length;
    const pct = n && step.base ? (mean(A.slice(-3).map(x => x.v)) / step.base - 1) * 100 : null;
    if (pct != null && ((n >= need && pct >= 1) || (n >= 2 && pct >= 2.5))) return { st: ['flat', 'down'].includes(C.stallCheck(A, A[n - 1].d).st) ? 'worn' : 'ok', n, need, pct };
    return { st: n >= need ? 'fail' : 'run', n, need, pct };
  };

  // ── Sueño × rendimiento ──
  // Rendimiento de una sesión = media de sus ejercicios frente a la mediana de las 5 veces anteriores de cada uno.
  C.sleepPerf = ({ sessions, profile, biometrics, end, days = 180 }) => {
    const bio = Object.fromEntries((biometrics || []).map(b => [b.date, b])), MID = [5.5, 6.5, 7.5, 8.5];
    const names = {}, by = {};
    (sessions || []).forEach(s => (s.exercises || []).forEach(e => { names[fold(e.name)] = e.name; }));
    Object.values(names).forEach(nm => {
      const h = C.perfHistory(sessions, profile, nm, end, days).h.filter(x => !x.light);
      h.forEach((x, i) => { const p = h.slice(Math.max(0, i - 5), i).map(q => q.v); if (p.length >= 2) (by[x.id] = by[x.id] || []).push((x.v / med(p) - 1) * 100); });
    });
    const pts = [];
    (sessions || []).forEach(s => {
      const v = by[s.id]; if (!v || v.length < 2) return;
      const b = bio[s.date], q = s.readiness?.subj || b?.subj, w = b?.sleepMin > 0, h = w ? b.sleepMin / 60 : q?.v === 2 && q.sleepH ? MID[q.sleepH - 1] : null;
      if (h) pts.push({ d: s.date, name: s.name, h, watch: w, p: mean(v) });
    });
    pts.sort((a, b) => a.d.localeCompare(b.d));
    const n = pts.length, R = { pts, n, need: 10, st: 'few' };
    if (n < R.need) return R;
    const mu = mean(pts.map(x => x.p)); pts.forEach(x => { x.p -= mu; });
    let cut = 7; const split = c => [pts.filter(x => x.h < c), pts.filter(x => x.h >= c)];
    let [lo, hi] = split(cut);
    if (lo.length < 4 || hi.length < 4) { cut = Math.round(med(pts.map(x => x.h)) * 4) / 4; [lo, hi] = split(cut); }
    if (lo.length < 4 || hi.length < 4) { R.st = 'same'; return R; } // duermes siempre casi lo mismo: no hay con qué comparar
    const vr = a => { const m = mean(a.map(x => x.p)); return a.reduce((s, x) => s + (x.p - m) ** 2, 0) / (a.length - 1); };
    const mLo = mean(lo.map(x => x.p)), mHi = mean(hi.map(x => x.p)), se = Math.sqrt(vr(lo) / lo.length + vr(hi) / hi.length) || 1e-6, diff = mHi - mLo, t = diff / se;
    Object.assign(R, { cut, lo: { n: lo.length, p: mLo }, hi: { n: hi.length, p: mHi }, diff, t, st: Math.abs(t) >= 2.1 && Math.abs(diff) >= .5 ? 'clear' : Math.abs(t) >= 1.2 && Math.abs(diff) >= .5 ? 'hint' : 'none' });
    return R;
  };

  // ── IHO · Índice de Hipertrofia Optimizado (0–100) ──
  // IHO = clip(β·Σ w·C − Φ, 0, 100) con dos puertas de calidad. Referencia: auditoría (claude/Auditoria_Peak_Physique.md)
  // y su implementación Python, que sirve de oráculo en tests/test_iho_oracle.mjs.
  C.IHO_VERSION = '2.0';
  C.HI_MAJOR = ['Pectoral', 'Espalda', 'Cuádriceps', 'Isquiosurales', 'Glúteos', 'Deltoides lateral', 'Bíceps', 'Tríceps'];
  C.HI_W = { vol: .35, int: .20, prog: .20, adh: .15, den: .10 };
  C.HI_NAMES = { vol: 'Volumen efectivo', int: 'Proximidad al fallo', prog: 'Sobrecarga progresiva', adh: 'Adherencia', den: 'Densidad del estímulo' };
  C.hiLabel = (sc, risk) => risk ? { t: 'Sobrecarga / riesgo', c: '#f43f5e' } : sc >= 80 ? { t: 'Óptimo', c: '#34d399' } : sc >= 60 ? { t: 'Productivo', c: '#4f7cff' } : sc >= 40 ? { t: 'Mantenimiento', c: '#fbbf24' } : { t: 'Insuficiente', c: '#f87171' };
  // Volumen efectivo semanal → 0–100: lineal hasta el Vol Mín (60), sube al Óptimo (100), meseta hasta el Máx (90) y cae
  C.hiVolScore = (v, lm) => {
    if (!(v > 0)) return 0;
    if (v < lm.mev) return 60 * v / lm.mev;
    if (v <= lm.mav) return 60 + 40 * (v - lm.mev) / Math.max(1e-9, lm.mav - lm.mev);
    if (v <= lm.mrv) return 100 - 10 * (v - lm.mav) / Math.max(1e-9, lm.mrv - lm.mav);
    return Math.max(0, 90 - 60 * (v - lm.mrv) / lm.mrv);
  };
  C.SESSION_CAP = 10; // series efectivas/músculo/sesión a crédito completo; el exceso vale 0,5 (heurística)
  C.computeHyperIndex = ({ sessions, templates, profile, end, biometrics }) => {
    const { esc, f1 } = C;
    const start = C.addDays(end, -27);
    const all = (sessions || []).filter(s => s && s.date);
    const isDl = ds => C.isDeloadDate(profile, ds);
    const inWin = all.filter(s => s.date >= start && s.date <= end);
    const ss = inWin.filter(s => !isDl(s.date));
    const first = all.length ? all.reduce((a, s) => s.date < a ? s.date : a, all[0].date) : end;
    const from = first > start ? first : start;
    const span = Math.min(28, Math.max(7, C.daysBetween(from, end) + 1));
    let dlDays = 0;
    for (let i = 0; i < span; i++) if (isDl(C.addDays(end, -i))) dlDays++;
    const weeks = Math.max(1, (span - dlDays) / 7);
    const R = { version: C.IHO_VERSION, end, start, weeks, sessions: ss.length, deloadSessions: inWin.length - ss.length, comp: {}, muscles: [], exercises: [], recs: [], score: null, label: null, risk: false };
    if (ss.length < 2) { R.insufficient = true; return R; }
    const tByName = Object.fromEntries((templates || []).map(t => [t.name, t]));
    const plannedOf = s => { if (+s.plannedSets > 0) return +s.plannedSets; const t = tByName[s.name]; return t ? C.mesoSets(profile, templates, t, s.date).reduce((a, b) => a + b, 0) : 0; };
    const doneOf = s => (s.exercises || []).reduce((a, e) => a + (e.sets || []).filter(C.isWorkSet).length, 0);
    // ── Recorrido de series ──
    const eff = {}, raw = {}, dates = {}, dens = [];
    let work = 0, logged = 0, stimSum = 0, rir03 = 0, junk = 0, failC = 0, compLogged = 0, acute = 0, chronic = 0, noRest = 0;
    ss.forEach(s => {
      const x = {}, recent = C.daysBetween(s.date, end) < 7;
      (s.exercises || []).forEach(e => {
        const cr = C.credits(profile, e), kind = C.exKind(e), [lo, hi] = C.REST_TARGET[kind], cf = kind !== 'isolation' ? 1.3 : 1;
        (e.sets || []).forEach(st => {
          if (!C.isWorkSet(st)) return;
          work++;
          const rir = C.setRir(st), k = C.stim(rir);
          if (rir != null) { logged++; stimSum += k; if (rir <= 3) rir03++; if (rir >= 5) junk++; if (kind !== 'isolation') { compLogged++; if (rir <= 0) failC++; } }
          cr.forEach(({ m, w }) => {
            x[m] = (x[m] || 0) + w * k;
            if (w === 1) { raw[m] = (raw[m] || 0) + 1; if (k > 0) (dates[m] = dates[m] || new Set()).add(s.date); }
          });
          if (st.restS != null && isFinite(st.restS)) dens.push(C.density(+st.restS, lo, hi)); else noRest++;
          const fl = C.fatCost(rir ?? 2) * cf;
          chronic += fl; if (recent) acute += fl;
        });
      });
      Object.entries(x).forEach(([m, v]) => { eff[m] = (eff[m] || 0) + Math.min(v, C.SESSION_CAP) + 0.5 * Math.max(0, v - C.SESSION_CAP); });
    });
    const V = m => (eff[m] || 0) / weeks;
    // 1 · Volumen efectivo frente a los landmarks
    let vs = 0, vw = 0, inZone = 0, nLm = 0, overMrv = 0;
    new Set([...C.HI_MAJOR, ...Object.keys(eff)]).forEach(m => {
      const lm = C.landmarks(profile, m), v = V(m), f = dates[m] ? dates[m].size / weeks : 0, major = C.HI_MAJOR.includes(m);
      if (!lm) { if (v > 0) R.muscles.push({ m, v, f, lm: null, score: null, major, rv: (raw[m] || 0) / weeks }); return; }
      if (!major && !(v > 0)) return;
      const sc = C.hiVolScore(v, lm), w = major ? 1 : .5; vs += sc * w; vw += w; nLm++;
      if (v >= lm.mev && v <= lm.mav) inZone++;
      if (major && v > lm.mrv) overMrv++;
      R.muscles.push({ m, v, f, lm, score: sc, major, rv: (raw[m] || 0) / weeks });
    });
    R.muscles.sort((a, b) => (b.major - a.major) || (b.v - a.v));
    R.comp.vol = { score: vw ? vs / vw : null, detail: `${inZone} de ${nLm} grupos en zona productiva (Vol Mín–Óptimo), series ponderadas por esfuerzo` };
    // 2 · Proximidad al fallo (solo esfuerzo real: el copiado o inferido no cuenta)
    const cov = work ? logged / work : 0, junkS = logged ? junk / logged : 0, failS = compLogged ? failC / compLogged : 0;
    R.junk = junkS;
    R.comp.int = work && cov >= .5
      ? { score: 100 * stimSum / logged, detail: `${Math.round(100 * rir03 / logged)}% de series a RIR 0–3${junkS >= .05 ? ` · ${Math.round(junkS * 100)}% demasiado lejos del fallo` : ''}`, cov, junkS, failS }
      : { score: null, detail: `Sin datos: esfuerzo (RIR/RPE) registrado en el ${Math.round(cov * 100)}% de las series`, cov, junkS, failS };
    // 3 · Sobrecarga progresiva: tendencia del e1RM (8 semanas, sin descargas)
    const pStart = C.addDays(end, -55), hist = {};
    all.filter(s => s.date >= pStart && s.date <= end && !isDl(s.date)).forEach(s => (s.exercises || []).forEach(e => {
      // e1RM de la sesión: el mismo que muestra Progreso (best_e1rm); si falta, se calcula con el esfuerzo real
      let best = +e.best_e1rm > 0 ? +e.best_e1rm : null;
      if (best == null) (e.sets || []).forEach(st => { if (!C.isWorkSet(st) || !C.isE1Set(st)) return; const rir = C.setRir(st), v = C.calcE1RM(st.kg, st.reps, rir == null ? null : 10 - rir); if (v && (best == null || v > best)) best = v; });
      if (best) (hist[e.name] = hist[e.name] || []).push({ d: s.date, v: best });
    }));
    let pS = 0, pW = 0, drops = 0, nPerf = 0;
    Object.entries(hist).forEach(([name, h]) => {
      h.sort((a, b) => a.d.localeCompare(b.d));
      if (h.length >= 4 && C.daysBetween(h[h.length - 1].d, end) <= 10) {
        nPerf++;
        const prev = h.slice(-4, -1).map(q => q.v).sort((a, b) => a - b);
        if (h[h.length - 1].v < 0.97 * prev[1]) drops++;
      }
      if (h.length < 3 || h[h.length - 1].d < start) return;
      const xs = h.map(q => C.daysBetween(h[0].d, q.d)), ys = h.map(q => q.v), n = h.length;
      const mx = mean(xs), my = mean(ys), sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
      const slope = sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0;
      const pct = my ? slope * 28 / my * 100 : 0;
      pS += (50 + 50 * Math.tanh(pct / 2.5)) * n; pW += n;
      R.exercises.push({ name, n, pct, st: pct >= 1 ? 'up' : pct <= -1 ? 'down' : 'flat', last: ys[n - 1] });
    });
    R.exercises.sort((a, b) => b.pct - a.pct);
    R.comp.prog = R.exercises.length >= 2
      ? { score: pS / pW, detail: `${R.exercises.filter(x => x.st === 'up').length} de ${R.exercises.length} ejercicios progresan (e1RM, 8 semanas)` }
      : { score: null, detail: 'Hacen falta ≥3 sesiones por ejercicio en 8 semanas' };
    // 4 · Adherencia: sesiones/semana frente al plan y series hechas frente a las planificadas
    const plan = Math.max(2, Math.min(6, (templates || []).length || 3)), spw = ss.length / weeks, fr = Math.min(1, spw / plan);
    const done = ss.map(s => { const p = plannedOf(s); return p ? Math.min(1, doneOf(s) / p) : null; }).filter(v => v != null);
    const cr = done.length ? mean(done) : null;
    R.comp.adh = { score: 100 * (cr == null ? fr : .5 * fr + .5 * cr), detail: `${f1(spw)} sesiones/sem de ${plan}${cr != null ? ` · ${Math.round(cr * 100)}% de series planificadas` : ''}`, spw, plan, cr };
    // 5 · Densidad: descanso real frente al objetivo de cada tipo de ejercicio
    R.comp.den = dens.length
      ? { score: 100 * mean(dens), detail: `Descanso medido en ${dens.length} series${noRest ? ` (${noRest} sin hora)` : ''}`, n: dens.length }
      : { score: null, detail: 'Sin datos: el descanso se mide desde que cada serie guarda su hora' };
    // ── β: modulación biométrica (recuperación + autorregulación) ──
    // Con menos de 3 días de datos de recuperación no se juzga nada (β neutra)
    const ready = C.readinessSeries(biometrics, start, end), rv0 = Object.values(ready).filter(v => v != null), rv = rv0.length >= 3 ? rv0 : [];
    const rBar = rv.length ? mean(rv) : 0.7;
    const al = !rv.length ? [] : ss.filter(s => ready[s.date] != null && plannedOf(s) > 0).map(s => clip01(1 - Math.abs(doneOf(s) / plannedOf(s) - C.targetLoad(ready[s.date])) / 0.4));
    const aBar = al.length ? mean(al) : 0.5;
    R.beta = Math.max(.85, Math.min(1.05, 1 - .30 * Math.max(0, .7 - rBar) + .10 * (aBar - .5)));
    R.readiness = rv.length ? rBar : null; R.alignment = al.length ? aBar : null; R.readinessDays = rv.length;
    // ── Φ: fatiga acumulada ──
    const acwr = chronic && span >= 21 ? (acute / 7) / (chronic / span) : 1;
    const phiSpike = Math.min(10, 40 * Math.max(0, acwr - 1.3)), phiFail = Math.min(8, 40 * Math.max(0, failS - .25));
    const phiPerf = Math.min(10, 25 * Math.max(0, (nPerf ? drops / nPerf : 0) - .15));
    R.phi = Math.min(25, phiSpike + phiFail + phiPerf);
    R.phiParts = { acwr, spike: phiSpike, fail: phiFail, perf: phiPerf, drops, nPerf };
    // ── Nota ──
    let tw = 0, ts = 0;
    Object.entries(C.HI_W).forEach(([k, w]) => { const c = R.comp[k]; if (c && c.score != null) { ts += c.score * w; tw += w; } });
    R.base = tw ? ts / tw : null;
    let score = tw ? Math.round(Math.max(0, Math.min(100, R.beta * R.base - R.phi))) : null;
    R.risk = R.phi >= 12 || (rBar < .45 && (phiPerf > 0 || overMrv >= 2));
    if (score != null && (R.risk || junkS > .5)) score = Math.min(score, 59);
    R.score = score; R.label = score == null ? null : C.hiLabel(score, R.risk).t;
    // ── Recomendaciones priorizadas ──
    const rec = (p, t) => R.recs.push({ p, t });
    if (R.risk) rec(99, `<b>Riesgo de sobrecarga</b>: ${phiPerf > 0 ? `${drops} de ${nPerf} ejercicios rinden por debajo de lo normal` : 'fatiga acumulada alta'}${rBar < .45 && rv.length ? ' y tu recuperación está baja' : ''}. Haz una descarga de 5–7 días: −40–50% de series, RIR ≥3 y prioridad al sueño.`);
    const lows = R.muscles.filter(x => x.lm && x.major && x.v < x.lm.mev).sort((a, b) => (b.lm.mev - b.v) - (a.lm.mev - a.v));
    const regNote = x => x.rv - x.v >= 1 ? ` (${f1(x.rv)} registradas)` : '';
    if (lows.length >= 3) {
      const nm = lows.slice(0, 3).map(x => `<b>${esc(x.m)}</b>`);
      rec(90, `Sube el volumen efectivo de ${nm.slice(0, -1).join(', ')} y ${nm[nm.length - 1]}${lows.length > 3 ? ` (y ${lows.length - 3} más)` : ''}: están por debajo de su Vol Mín. Añade 2–4 series duras por semana a cada uno.`);
    } else lows.forEach(x => {
      const gap = Math.ceil(x.lm.mev - x.v);
      rec(92 - x.v, `Sube <b>${esc(x.m)}</b>: ${f1(x.v)} series efectivas/sem${regNote(x)}, por debajo de tu Vol Mín (${x.lm.mev}). Añade ${gap}–${gap + 2} series a la semana.`);
    });
    R.muscles.filter(x => x.lm && x.v > x.lm.mrv).forEach(x => rec(86, `Baja <b>${esc(x.m)}</b>: ${f1(x.v)} series/sem superan tu Vol Máx (${x.lm.mrv}). Quita ${Math.ceil(x.v - x.lm.mav)} para volver a la zona productiva.`));
    if (junkS > .5) rec(96, `El ${Math.round(junkS * 100)}% de tus series se quedan a 5 o más repeticiones del fallo y apenas estimulan: llévalas a RIR 1–3 (te quedan 1–3 reps). Mientras sea así, el índice no pasa de 59.`);
    else if (junkS > .2) rec(76, `El ${Math.round(junkS * 100)}% de tus series se quedan lejos del fallo (RIR ≥5): acércalas a RIR 1–3 o elimínalas.`);
    if (failS > .25 && compLogged >= 6) rec(70, `Llevas al fallo el ${Math.round(failS * 100)}% de las series de multiarticulares: el fallo fatiga mucho más de lo que estimula. Resérvalo para aislamientos.`);
    if (cr != null && cr < .9) rec(88, `Completas el ${Math.round(cr * 100)}% de las series planificadas: estás recortando sesiones. Usa el tiempo disponible al empezar: la app deja para el final lo accesorio.`);
    if (spw < plan * .75) rec(72, `Haces ${f1(spw)} sesiones/sem de las ${plan} de tu plan.`);
    if (R.comp.int.score == null) rec(80, 'Marca las repeticiones en reserva (RIR) de cada serie al terminarla: sin esfuerzo real no se puede saber qué series estimulan.');
    if (R.comp.den.score != null && R.comp.den.score < 70) rec(64, `Descansas poco entre series (densidad ${Math.round(R.comp.den.score)}): deja 2–3 min en multiarticulares y al menos 1 min en aislamientos.`);
    if (rv.length && rBar < .55 && !R.risk) rec(74, `Tu recuperación está baja (readiness media ${Math.round(rBar * 100)}/100): duerme más y, en días rojos, quita series en vez de apretar.`);
    if (al.length && aBar < .5) rec(66, 'No estás ajustando la carga a cómo llegas: en días de mala recuperación aplica la recomendación del inicio de sesión.');
    R.exercises.filter(x => x.st !== 'up' && x.n >= 4).sort((a, b) => a.pct - b.pct).slice(0, 2).forEach(x =>
      rec(x.st === 'down' ? 80 : 55, `<b>${esc(x.name)}</b> ${x.st === 'down' ? 'retrocede' : 'está estancado'} (${x.pct > 0 ? '+' : ''}${x.pct.toFixed(1)}% de e1RM al mes): mira en la app qué cambiar para desbloquearlo (Índice → Estancamientos).`));
    const D = m => (raw[m] || 0) / weeks;
    const push = D('Pectoral') + D('Deltoides anterior'), pull = D('Espalda');
    if (push > 4 && pull < .8 * push) rec(50, `Desequilibrio empuje/tirón: ${f1(pull)} series directas de espalda frente a ${f1(push)} de empuje. Busca un ratio cercano a 1:1.`);
    if (D('Cuádriceps') > 4 && D('Isquiosurales') < .6 * D('Cuádriceps')) rec(45, `Isquiosurales (${f1(D('Isquiosurales'))} series directas/sem) muy por detrás de cuádriceps (${f1(D('Cuádriceps'))}).`);
    R.recs.sort((a, b) => b.p - a.p);
    if (!R.recs.length) rec(0, 'Todo en orden: mantén el volumen y sigue subiendo cargas o repeticiones.');
    return R;
  };

  // ── Niveles musculares ──
  // Puntos 0–100 por músculo. Cada semana entrenada suma 2 × series efectivas / Vol Óptimo (máx. 2);
  // por debajo de la mitad del Vol Mín no suma, y dos semanas seguidas así restan 1. Las semanas sin ningún
  // entreno y las de descarga se congelan. Subir de nivel exige además marca mejor (más kg o más reps, o más
  // e1RM) en un ejercicio directo, vista en 2 sesiones desde la última subida. El antebrazo sigue al bíceps.
  C.LV_T = [0, 10, 30, 60, 100];
  C.LV_FOLLOW = { 'Antebrazo': 'Bíceps' };
  const r1 = v => Math.round(v * 10) / 10;
  const lvOf = pts => C.LV_T.filter(t => pts >= t).length;
  const lvEff = (profile, ss) => { // series efectivas por músculo: tope de 10 por sesión, el exceso cuenta la mitad
    const out = {};
    ss.forEach(s => {
      const x = {};
      (s.exercises || []).forEach(e => { const cr = C.credits(profile, e); (e.sets || []).forEach(st => {
        if (!C.isWorkSet(st)) return; const rir = C.setRir(st), k = rir == null ? .85 : C.stim(rir);
        cr.forEach(({ m, w }) => { x[m] = (x[m] || 0) + w * k; });
      }); });
      Object.entries(x).forEach(([m, v]) => { out[m] = (out[m] || 0) + Math.min(v, 10) + .5 * Math.max(0, v - 10); });
    });
    return out;
  };
  const bestSet = a => a.reduce((b, x) => (!b || x.v > b.v || (x.v === b.v && (x.kg > b.kg || (x.kg === b.kg && x.reps > b.reps)))) ? x : b, null);
  const beats = (x, ref) => (ref.v > 0 && x.v > ref.v + .05) || (x.kg >= ref.kg && x.reps >= ref.reps && (x.kg > ref.kg || x.reps > ref.reps));
  // Por ejercicio directo del músculo: marca de referencia (antes de `since`) y en cuántas sesiones posteriores se superó
  const lvProgress = (hist, m, since, end) => {
    const out = [];
    for (const k in hist) {
      const h = hist[k].filter(r => r.m === m && r.d < end); if (!h.length) continue;
      let base = h.filter(r => r.d < since); if (!base.length) base = [h[0]];
      const ref = bestSet(base.flatMap(r => r.sets)), last = base[base.length - 1].d;
      const hits = h.filter(r => r.d >= since && r.d > last && r.sets.some(x => beats(x, ref))).length;
      out.push({ name: h[h.length - 1].name, kg: ref.kg, reps: ref.reps, hits, last: h[h.length - 1].d });
    }
    return out.sort((a, b) => (b.hits - a.hits) || b.last.localeCompare(a.last));
  };

  C.muscleLevels = (profile, sessions, today) => {
    const ss = (sessions || []).filter(s => s.date && s.date <= today && (s.exercises || []).some(e => (e.sets || []).some(C.isWorkSet)))
      .sort((a, b) => a.date.localeCompare(b.date));
    const muscles = C.MUSCLES.filter(m => C.landmarks(profile, m));
    const thisWeek = C.mondayOf(today), first = ss.length ? C.mondayOf(ss[0].date) : thisWeek;
    const st = {}; muscles.forEach(m => { st[m] = { pts: 0, level: 1, low: 0, since: first, gain: 0, eff: 0 }; });
    const byWeek = {}, hist = {};
    ss.forEach(s => {
      (byWeek[C.mondayOf(s.date)] = byWeek[C.mondayOf(s.date)] || []).push(s);
      (s.exercises || []).forEach(e => {
        const sets = (e.sets || []).filter(x => C.isWorkSet(x) && C.isE1Set(x) && +x.reps > 0)
          .map(x => ({ kg: +x.kg || 0, reps: +x.reps, v: C.calcE1RM(+x.kg, +x.reps, x.rpe == null || x.rpe === '' ? null : +x.rpe) || 0 }));
        if (!sets.length) return;
        const k = fold(e.name); (hist[k] = hist[k] || []).push({ d: s.date, m: C.normMuscle(e.muscle), name: e.name, sets });
      });
    });
    const weeks = [], ups = [];
    const snapshot = () => { const o = {}; muscles.forEach(m => { const f = C.LV_FOLLOW[m]; o[m] = st[f && st[f] ? f : m].level; }); return o; };
    for (let w = first; w <= thisWeek; w = C.addDays(w, 7)) {
      const cur = w === thisWeek, list = byWeek[w] || [], end = C.addDays(w, 7);
      const frozen = !list.length || C.isDeloadDate(profile, w);
      const eff = list.length ? lvEff(profile, list) : {};
      muscles.forEach(m => {
        const o = st[m], lm = C.landmarks(profile, m), v = eff[m] || 0;
        if (cur) { o.eff = v; o.gain = 0; }
        if (frozen || C.LV_FOLLOW[m]) return;
        const enough = v > 0 && v >= lm.mev / 2;
        let p = enough ? r1(2 * Math.min(1, v / (lm.mav || 1))) : 0;
        // La semana en curso solo puede sumar: el descuento se decide cuando termina
        if (!cur) { if (v < lm.mev / 2) { o.low++; if (o.low >= 2) p = -1; } else o.low = 0; }
        const before = o.pts;
        o.pts = r1(Math.max(0, Math.min(100, o.pts + p)));
        if (cur) o.gain = r1(o.pts - before);
        const target = lvOf(o.pts);
        if (target > o.level) {
          if (lvProgress(hist, m, o.since, end).some(x => x.hits >= 2)) { o.level++; o.since = end; ups.push({ m, level: o.level, week: w }); }
        } else if (target < o.level) o.level = target;
      });
      weeks.push({ week: w, levels: snapshot(), frozen });
    }
    const out = {};
    muscles.forEach(m => {
      const f = C.LV_FOLLOW[m], src = f && st[f] ? f : m, o = st[src], lm = C.landmarks(profile, src);
      const eff = r1(st[src].eff), next = o.level < C.LV_T.length ? C.LV_T[o.level] : null;
      const prog = lvProgress(hist, src, o.since, C.addDays(thisWeek, 7));
      out[m] = {
        level: o.level, pts: o.pts, next, follows: src !== m ? src : null,
        floor: C.LV_T[o.level - 1],
        blocked: next != null && o.pts >= next && !prog.some(x => x.hits >= 2),
        direct: prog.length > 0, prog: prog.slice(0, 3),
        week: { eff, gain: o.gain, mav: lm.mav, mev: lm.mev, left: Math.max(0, Math.ceil(r1(lm.mav - eff))), minLeft: Math.max(0, Math.ceil(r1(lm.mev / 2 - eff))) },
      };
    });
    return { muscles: out, weeks, ups };
  };

  // Semanas seguidas con al menos `goal` entrenos. La semana en curso suma si ya se cumplió; si no, no rompe la racha.
  C.weekStreak = (sessions, today, goal) => {
    const n = {}; (sessions || []).forEach(s => { if (s.date && s.date <= today) n[C.mondayOf(s.date)] = (n[C.mondayOf(s.date)] || 0) + 1; });
    const cur = C.mondayOf(today), done = n[cur] || 0;
    let streak = done >= goal ? 1 : 0;
    for (let w = C.addDays(cur, -7); (n[w] || 0) >= goal; w = C.addDays(w, -7)) streak++;
    return { streak, done, goal };
  };

  root.PPCore = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof globalThis !== 'undefined' ? globalThis : this);
