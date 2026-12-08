// Consultas de lectura aplicadas en el NAVEGADOR sobre una tabla ya leída completa (ronda de rendimiento 2).
// Sirve para dos cosas: (1) que la caché responda una lectura filtrada o ordenada con la lectura completa de la misma tabla (en vez de pedirla otra vez), y (2) que el modo demo aplique las consultas.
// Hay dos "semánticas":
//   'demo'      = exactamente lo que siempre hizo el adaptador demo (orden por columna con "<" de JavaScript, sin desempate).
//   'postgrest' = lo que hace la base: neq y comparaciones no devuelven filas con valor nulo, los nulos van al final al ordenar de menor a mayor (y al inicio de mayor a menor),
//                 y el desempate es la llave de la tabla (la misma que agrega web/js/data/supabase.js a cada lectura).
// Regla de seguridad: con 'postgrest', si NO se puede garantizar el MISMO resultado que daría la base (un tipo de dato que se ordena distinto en la base y en JavaScript, como un texto con la
// intercalación del idioma; una columna que no existe; un valor nulo en un filtro de igualdad), aplicarConsulta devuelve null y quien llama hace la lectura de verdad. Nunca se adivina.

/** Llave de cada tabla (desempata el orden y permite leer por páginas sin repetir ni omitir filas). Es "id" salvo estas. */
export const LLAVE_TABLA = { member_dni: ['member_id'], no_contact: ['celular9'], team_weekly_goals: ['semana_inicio', 'metrica'] };
export const llaveDe = (tabla) => LLAVE_TABLA[tabla] || ['id'];
export const FILTROS = ['eq', 'neq', 'in', 'gte', 'lte'];
/** Una lectura "completa" no filtra ni limita (puede traer un orden: sigue trayendo todas las filas). */
export const esCompleta = (q) => !q || (!q.limit && FILTROS.every((f) => !q[f] || Object.keys(q[f]).length === 0));
/** Columnas por las que SIEMPRE se ordena con números o fechas (se ordenan igual en la base y en el navegador). Un orden por texto (apellidos, nombre, código...) usa la intercalación de la base: esa lectura se pide de verdad. */
export const ORDEN_SEGURO = new Set(['orden', 'numero', 'fecha', 'fecha_limite', 'fecha_inicio', 'fecha_fin', 'creado_en', 'en', 'semana_inicio', 'se_necesita_el', 'id']);
const columnasOrden = (q) => (q && q.order ? q.order : []).map((o) => (Array.isArray(o) ? [o[0], o[1] === 'desc' ? 'desc' : 'asc'] : [o, 'asc']));

/** Semántica del demo (idéntica a la que tenía demo/adapter.js). */
function consultaDemo(filas, q = {}) {
  let out = filas;
  for (const [k, v] of Object.entries(q.eq || {})) out = out.filter((r) => r[k] === v);
  for (const [k, v] of Object.entries(q.neq || {})) out = out.filter((r) => r[k] !== v);
  for (const [k, v] of Object.entries(q.in || {})) out = out.filter((r) => v.includes(r[k]));
  for (const [k, v] of Object.entries(q.gte || {})) out = out.filter((r) => r[k] != null && r[k] >= v);
  for (const [k, v] of Object.entries(q.lte || {})) out = out.filter((r) => r[k] != null && r[k] <= v);
  if (q.order) {
    const ord = columnasOrden(q);
    out = out.slice().sort((a, b) => { for (const [c, d] of ord) { const x = a[c], y = b[c]; if (x === y) continue; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : 1) * (d === 'desc' ? -1 : 1); } return 0; });
  }
  if (q.limit) out = out.slice(0, q.limit);
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?)?$/;
const DIGITOS = /^\d+$/;
/** Clasifica una columna según sus valores no nulos: 'vacia', 'num', 'bool', 'uuid', 'fecha', 'digitos' o null si no se puede ordenar igual que la base. */
function tipoColumna(filas, col) {
  let tipo = 'vacia', largo = -1;
  for (const r of filas) {
    const v = r[col];
    if (v === undefined) return null;                      // la columna no existe en lo leído
    if (v === null) continue;
    let t;
    if (typeof v === 'number' && Number.isFinite(v)) t = 'num';
    else if (typeof v === 'boolean') t = 'bool';
    else if (typeof v === 'string') { t = UUID.test(v) ? 'uuid' : FECHA.test(v) ? 'fecha' : DIGITOS.test(v) ? 'digitos' : null; if (t && (t === 'fecha' || t === 'digitos')) { if (largo === -1) largo = v.length; else if (v.length !== largo) return null; } }
    else t = null;
    if (!t) return null;
    if (tipo === 'vacia') tipo = t; else if (tipo !== t) return null;
  }
  return tipo;
}
const tipoDe = (v) => (typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? (UUID.test(v) ? 'uuid' : FECHA.test(v) ? 'fecha' : DIGITOS.test(v) ? 'digitos' : null) : null);

/** Filtra como la base. Devuelve null si algún filtro no se puede resolver con seguridad. */
function filtrarComoBase(filas, q) {
  let out = filas;
  const pares = (o) => Object.entries(o || {});
  for (const [k, v] of pares(q.eq)) {
    if (v === null || v === undefined || typeof v === 'object') return null;
    const ok = (r) => { const x = r[k]; if (x === undefined) throw null; if (x === null) return false; if (typeof x !== typeof v) throw null; return x === v; };
    try { out = out.filter(ok); } catch { return null; }
  }
  for (const [k, v] of pares(q.neq)) {
    if (v === null || v === undefined || typeof v === 'object') return null;
    const ok = (r) => { const x = r[k]; if (x === undefined) throw null; if (x === null) return false; if (typeof x !== typeof v) throw null; return x !== v; };
    try { out = out.filter(ok); } catch { return null; }
  }
  for (const [k, v] of pares(q.in)) {
    if (!Array.isArray(v) || v.some((e) => e === null || e === undefined || typeof e === 'object')) return null;
    const ok = (r) => { const x = r[k]; if (x === undefined) throw null; if (x === null) return false; if (v.some((e) => typeof e !== typeof x)) throw null; return v.includes(x); };
    try { out = out.filter(ok); } catch { return null; }
  }
  for (const [f, op] of [['gte', (a, b) => a >= b], ['lte', (a, b) => a <= b]]) {
    for (const [k, v] of pares(q[f])) {
      const t = tipoDe(v);
      if (t !== 'num' && t !== 'fecha') return null;
      const ok = (r) => { const x = r[k]; if (x === undefined) throw null; if (x === null) return false; if (tipoDe(x) !== t || (t === 'fecha' && x.length !== v.length)) throw null; return op(x, v); };
      try { out = out.filter(ok); } catch { return null; }
    }
  }
  return out;
}

/** Ordena como la base (con la llave como desempate). Devuelve null si alguna columna no se puede ordenar con seguridad. */
function ordenarComoBase(filas, q, llave) {
  const cols = columnasOrden(q);
  for (const k of llave) if (!cols.some(([c]) => c === k)) cols.push([k, 'asc']);
  if (filas.length < 2) { for (const [c] of cols) if (filas.length && filas[0][c] === undefined) return null; return filas.slice(); }
  for (const [c] of cols) if (tipoColumna(filas, c) === null) return null;
  return filas.slice().sort((a, b) => {
    for (const [c, d] of cols) {
      const x = a[c], y = b[c];
      if (x === y) continue;
      if (x === null) return d === 'desc' ? -1 : 1;     // nulos al final al ir de menor a mayor, al inicio al ir de mayor a menor (como la base)
      if (y === null) return d === 'desc' ? 1 : -1;
      const r = typeof x === 'boolean' ? (x ? 1 : 0) - (y ? 1 : 0) : x < y ? -1 : x > y ? 1 : 0;
      if (r) return d === 'desc' ? -r : r;
    }
    return 0;
  });
}

/**
 * Aplica { eq, neq, in, gte, lte, order, limit } a las filas de UNA tabla.
 * semantica 'demo': siempre devuelve el resultado. 'postgrest': devuelve null si no puede garantizar lo mismo que la base (ver arriba); una consulta con `limit` nunca se resuelve aquí.
 */
export function aplicarConsulta(filas, q = {}, { semantica = 'postgrest', tabla = null } = {}) {
  if (semantica === 'demo') return consultaDemo(filas, q);
  if (q.limit) return null;
  const f = filtrarComoBase(filas, q);
  if (!f) return null;
  return ordenarComoBase(f, q, llaveDe(tabla));
}

/** ¿Vale la pena esperar la lectura completa para responder esta consulta con ella? No se espera por lo que ya se sabe que no se puede resolver aquí: un límite o un orden por texto. La demo decide IGUAL que la base real
 *  (aunque su motor sí podría ordenar texto), para que la demo pida lo mismo que Supabase y las pruebas de peticiones midan lo que pasa en producción. */
export function puedeDerivar(q = {}) {
  if (q.limit) return false;
  return columnasOrden(q).every(([c]) => ORDEN_SEGURO.has(c));
}
