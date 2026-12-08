// Capa de lectura que envuelve a CUALQUIER adaptador (supabase o demo) y se pone en createData(). No cambia lo que ve la persona; solo evita pedir lo mismo varias veces.
//  (a) Una misma lectura pedida a la vez comparte UNA sola petición en curso (también las funciones de lectura: datos_cola, resumen_dia...).
//  (b) Un caché en memoria, por sesión: una tabla ya leída no se vuelve a pedir hasta que se escriba. Se descarta al entrar, salir o verificar el código de dos pasos (cada usuario ve distinto por RLS).
//  (c) Una lectura filtrada u ordenada se responde con la lectura COMPLETA de la misma tabla cuando esa ya está lista o en curso (se filtra en el navegador; ver consulta.js). Es la misma sesión y las
//      mismas filas que RLS dejó leer, así que nunca aparece algo que esa persona no pueda ver. Si no se puede garantizar el mismo resultado que daría la base, se hace la lectura de verdad.
//  (d) Las tablas de catálogo (catalogs, offers, offer_plans, class_types, class_blocks, channels) se piden UNA vez por sesión.
//  (e) Lectura por lote (leerLote): varias tablas en UNA sola petición cuando el adaptador la tiene (función leer_lote de la base). Las que ya están en caché o en curso no se piden.
// Seguridad de los datos: nunca se cachea un error; cada quien recibe una COPIA (si una vista ordena o edita su lista, no daña a las demás); y una lectura que empezó antes de una escritura nunca se guarda.
// Por qué una escritura descarta más que su tabla: la base tiene disparadores y borrados en cascada que tocan otras tablas (task_updates cambia tasks, change_requests cambia el horario y los mensajes,
// borrar un socio borra sus membresías...). Escribir en una tabla descarta TODAS las tablas "vivas" (las que no son catálogo) y las funciones de lectura; un catálogo solo se descarta si se escribe él mismo.
// Las funciones que no están en la lista de lecturas se tratan como ESCRITURAS (tomar_contacto, cerrar_caja...) y descartan todo: si se agrega una función de lectura y se olvida listarla, solo pierde el caché.
// Las lecturas de la cola que muestran de quién es cada contacto (datos_cola, contact_reservations, contact_locks) no se guardan nunca: solo comparten la petición en curso, y no se derivan ni van en lote.
// Lo que otras personas escriben desde otro equipo no avisa a este navegador, así que las lecturas vivas también vencen solas (VIDA_VIVA_MS) y los avisos en tiempo real (subscribe) las descartan.
import { aplicarConsulta, esCompleta, puedeDerivar } from './consulta.js';

/** Tablas que casi no cambian: se piden una sola vez por sesión (solo se descartan si se escriben o si cambia la sesión). */
export const CATALOGOS = ['catalogs', 'offers', 'offer_plans', 'class_types', 'class_blocks', 'channels'];
/** Funciones que SOLO leen. Se comparte la petición en curso; las dos tablas grandes que arman (socios con su membresía y visitantes) además se guardan en el caché. */
export const RPC_LECTURA = ['membresias_publicas', 'visitantes', 'datos_cola', 'resumen_dia', 'notas_contacto', 'resultados_contactos', 'cupos_por_plan', 'ventas_registradas', 'resumen_equipo_dueno', 'caja_dia', 'caja_equipo', 'requiere_2fa'];
export const RPC_CON_CACHE = ['membresias_publicas', 'visitantes'];
/** Lecturas de la cola que muestran DE QUIÉN es cada contacto (datos_cola trae reservas y candados; estas dos tablas son lo mismo en crudo). NUNCA se sirven del caché por tiempo: solo comparten la petición que ya está en curso.
 *  Después de cualquier escritura, o al repintar la pantalla (reintentar, Actualizar), se vuelven a pedir. Mostrar un contacto como libre cuando otra persona ya lo tomó es peor que una petición de más. */
export const SOLO_EN_CURSO_TABLAS = ['contact_reservations', 'contact_locks'];
/** Tiempo máximo que se confía en una lectura "viva" guardada (lo que otras personas escriban desde otro equipo se ve a más tardar en este tiempo). */
export const VIDA_VIVA_MS = 30000;
/** Tablas cuya escritura también cambia los catálogos (los cambios aprobados se aplican con un disparador). */
const ESCRIBE_CATALOGOS = ['change_requests'];

const esCatalogo = new Set(CATALOGOS);
const esLectura = new Set(RPC_LECTURA);
const tablaSoloEnCurso = new Set(SOLO_EN_CURSO_TABLAS);
const rpcConCache = new Set(RPC_CON_CACHE);
const copia = (x) => (x == null || typeof x !== 'object' ? x : structuredClone(x));
/** JSON con las llaves ordenadas: la misma consulta escrita en otro orden comparte la misma lectura. */
function clave(x) {
  if (x == null || typeof x !== 'object') return JSON.stringify(x === undefined ? null : x);
  if (Array.isArray(x)) return '[' + x.map(clave).join(',') + ']';
  return '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + clave(x[k])).join(',') + '}';
}
const textoConsulta = (q) => { const c = clave(q); return c !== '{}' && c !== 'null' ? ' ' + c : ''; };

export function conCache(base, { ahora = () => Date.now(), vidaMs = VIDA_VIVA_MS, registroMax = 1000 } = {}) {
  const entradas = new Map();                  // clave de la lectura -> { prom, sello, listo, vence, guardar, completa }
  const epocaTabla = new Map();                // veces que se descartó cada tabla / función
  let epocaTodo = 0, epocaVivo = 0;
  const semantica = base.mode === 'demo' ? 'demo' : 'postgrest';
  // pedidas: lo que pidieron las pantallas · enviadas: lecturas de tabla o función que NO salieron del caché (por tabla, aunque viajen en un lote) · llamadas: veces que se llamó de verdad al adaptador (un lote = 1)
  // derivadas: respondidas con la lectura completa de la misma tabla · lotes: llamadas por lote · serie: grupos en serie (ver medir)
  const m = { pedidas: 0, enviadas: 0, enCurso: 0, delCache: 0, derivadas: 0, escrituras: 0, llamadas: 0, lotes: 0, serie: 0, registro: [], porTabla: {}, marcas: [] };
  // "Grupos en serie": una llamada al adaptador que EMPIEZA después de que otra TERMINÓ está un grupo más abajo (profundidad = 1 + la mayor profundidad de lo ya terminado). Lecturas que salen juntas comparten grupo.
  let profTerminada = 0;
  function medir(pedir) {
    const prof = profTerminada + 1; m.llamadas++; if (prof > m.serie) m.serie = prof;
    const fin = () => { if (prof > profTerminada) profTerminada = prof; };
    return Promise.resolve().then(pedir).then((r) => { fin(); return r; }, (e) => { fin(); throw e; });
  }
  const anotar = (texto, tabla) => { if (m.registro.length < registroMax) m.registro.push(texto); if (tabla) m.porTabla[tabla] = (m.porTabla[tabla] || 0) + 1; };

  /** El "sello" de una lectura cambia cuando algo la descarta; una lectura solo vale mientras su sello siga igual. */
  const sello = (grupo, nombre) => `${epocaTodo}.${grupo === 'catalogo' ? 0 : epocaVivo}.${epocaTabla.get(nombre) || 0}`;
  const descartarTodo = () => { epocaTodo++; entradas.clear(); };
  const descartarVivo = () => { epocaVivo++; for (const [k, e] of entradas) if (e.grupo !== 'catalogo') entradas.delete(k); };
  const descartarTabla = (t) => { epocaTabla.set(t, (epocaTabla.get(t) || 0) + 1); for (const [k, e] of entradas) if (e.nombre === t) entradas.delete(k); };
  function descartarPorEscritura(tabla) {
    descartarVivo();
    if (esCatalogo.has(tabla)) descartarTabla(tabla);
    if (ESCRIBE_CATALOGOS.includes(tabla)) for (const t of CATALOGOS) descartarTabla(t);
    if (tabla === 'offers' || tabla === 'offer_plans') { descartarTabla('offers'); descartarTabla('offer_plans'); }   // borrar una oferta borra sus planes
  }

  /** ¿Esta entrada se puede usar ahora? (mismo sello, y si ya terminó, que no haya vencido; los catálogos no vencen). */
  const vigente = (e, grupo, nombre) => e.sello === sello(grupo, nombre) && (!e.listo || e.grupo === 'catalogo' || e.vence > ahora());
  /** Otra lectura de la MISMA tabla que trae todas las filas (lista o en curso) y de la que se puede sacar esta. Nunca de las lecturas de la cola (de quién es cada contacto). */
  function fuenteCompleta(tabla, grupo, k) {
    if (tablaSoloEnCurso.has(tabla)) return null;
    for (const [kk, e] of entradas) if (kk !== k && e.tipo === 'list' && e.nombre === tabla && e.completa && !e.derivada && vigente(e, grupo, tabla)) return e;
    return null;
  }
  /** ¿Ya hay (en caché o en curso) algo con lo que responder esta lectura de tabla? Sirve a leerLote para pedir solo lo que falta. */
  function disponible(tabla, q) {
    const grupo = esCatalogo.has(tabla) ? 'catalogo' : 'vivo', k = 'list:' + tabla + ':' + clave(q || {});
    const e = entradas.get(k);
    if (e && vigente(e, grupo, tabla)) return true;
    return !!(q && puedeDerivar(q) && fuenteCompleta(tabla, grupo, k));
  }

  /** pedir(): la lectura de verdad. derivable: solo para list(); si hay una lectura completa de la tabla, se responde con ella. */
  function leer(tipo, nombre, args, grupo, guardar, pedir, { derivable = false, enLote = false } = {}) {
    m.pedidas++;
    const k = tipo + ':' + nombre + ':' + clave(args);
    const e = entradas.get(k);
    if (e && vigente(e, grupo, nombre)) {
      if (e.listo) m.delCache++; else m.enCurso++;
      return e.prom.then(copia);
    }
    const nueva = { tipo, sello: sello(grupo, nombre), grupo, nombre, listo: false, vence: 0, completa: tipo === 'list' && esCompleta(args), derivada: false, venceFijo: null };
    const vig = () => entradas.get(k) === nueva;
    const lecturaReal = () => { if (!enLote) { m.enviadas++; anotar(`${tipo}:${nombre}${tipo === 'rpc' ? (clave(args) !== '{}' && clave(args) !== 'null' ? ' ' + clave(args) : '') : textoConsulta(args)}`, nombre); } return pedir(); };
    const fuente = derivable && tipo === 'list' ? fuenteCompleta(nombre, grupo, k) : null;
    let leyendo;
    if (fuente) {
      nueva.derivada = true; m.derivadas++;
      leyendo = fuente.prom.then((filas) => {
        const r = aplicarConsulta(filas, args || {}, { semantica, tabla: nombre });
        if (r) { nueva.venceFijo = fuente.vence; return r; }
        nueva.derivada = false; return lecturaReal();   // no se puede garantizar el mismo resultado que daría la base: se hace la lectura de verdad
      });
    } else leyendo = Promise.resolve().then(lecturaReal);
    nueva.prom = leyendo.then(
      (r) => { nueva.listo = true; nueva.vence = nueva.venceFijo ?? ahora() + vidaMs; if (!guardar || nueva.sello !== sello(grupo, nombre)) { if (vig()) entradas.delete(k); } return r; },
      (er) => { if (vig()) entradas.delete(k); throw er; });   // un error nunca se guarda
    entradas.set(k, nueva);
    return nueva.prom.then(copia);
  }
  async function escribir(tabla, hacer) {
    m.escrituras++;
    try { return await hacer(); } finally { descartarPorEscritura(tabla); }
  }

  const auth = { ...base.auth };
  for (const n of ['init', 'signIn', 'signInAs', 'signOut', 'updatePassword']) if (typeof base.auth[n] === 'function') auth[n] = async (...a) => { try { return await base.auth[n](...a); } finally { descartarTodo(); } };
  if (base.auth.mfa) { auth.mfa = { ...base.auth.mfa }; if (base.auth.mfa.verificar) auth.mfa.verificar = async (...a) => { try { return await base.auth.mfa.verificar(...a); } finally { descartarTodo(); } }; }
  if (base.auth.onChange) auth.onChange = (f) => base.auth.onChange((...a) => { descartarTodo(); return f(...a); });

  const grupoDe = (t) => (esCatalogo.has(t) ? 'catalogo' : 'vivo');
  const leerTabla = (table, q) => leer('list', table, q || {}, grupoDe(table), !tablaSoloEnCurso.has(table), () => medir(() => base.list(table, q)), { derivable: puedeDerivar(q || {}) });
  /** Varias tablas en UNA petición (solo las que no están ya en caché, en curso o derivables de otra lectura completa). Devuelve { tabla: filas }. estados: { tabla: 'estado' } = de esas tablas solo las filas con ese estado (como list con eq estado). */
  function leerLote(tablas, { estados = {} } = {}) {
    const qDe = (t) => (estados[t] ? { eq: { estado: estados[t] } } : {});
    const unicas = [...new Set(tablas)];
    const faltan = unicas.filter((t) => !tablaSoloEnCurso.has(t) && !disponible(t, qDe(t)));
    let lote = null;
    if (faltan.length >= 2) {
      const est = Object.fromEntries(faltan.filter((t) => estados[t]).map((t) => [t, estados[t]]));
      m.lotes++; anotar(`lote:${faltan.map((t) => (est[t] ? `${t}[${est[t]}]` : t)).join(',')}`);
      lote = medir(() => base.leerLote(faltan, { estados: est })); lote.catch(() => {});
      m.enviadas += faltan.length; for (const t of faltan) m.porTabla[t] = (m.porTabla[t] || 0) + 1;
    }
    const enElLote = new Set(lote ? faltan : []);
    return Promise.all(unicas.map((t) => (enElLote.has(t)
      ? leer('list', t, qDe(t), grupoDe(t), true, () => lote.then((r) => r[t]), { enLote: true })
      : leerTabla(t, qDe(t))))).then((filas) => Object.fromEntries(unicas.map((t, i) => [t, filas[i]])));
  }

  const db = {
    ...base,
    auth,
    list: leerTabla,
    rpc: (name, args) => (esLectura.has(name)
      ? leer('rpc', name, args || {}, rpcConCache.has(name) ? 'vivo' : 'enCurso', rpcConCache.has(name), () => medir(() => base.rpc(name, args)))
      : escribir(null, async () => { try { return await base.rpc(name, args); } finally { descartarTodo(); } })),   // una función de escritura puede tocar cualquier tabla
    leerLote: base.leerLote ? leerLote : undefined,
    insert: (table, rows) => escribir(table, () => base.insert(table, rows)),
    update: (table, id, patch) => escribir(table, () => base.update(table, id, patch)),
    upsert: (table, row, keys) => escribir(table, () => base.upsert(table, row, keys)),
    remove: (table, id) => escribir(table, () => base.remove(table, id)),
    /** Los avisos en tiempo real (otras personas escribieron) descartan las lecturas vivas antes de avisar a la pantalla. */
    subscribe: base.subscribe ? (tables, cb) => base.subscribe(tables, (ev) => { descartarPorEscritura(ev && ev.table); cb(ev); }) : undefined,
    /** Cambiar el "hoy" simulado o reiniciar la demo cambia los datos sin pasar por aquí: se descarta todo. */
    setToday: base.setToday ? (...a) => { try { return base.setToday(...a); } finally { descartarTodo(); } } : undefined,
    reset: base.reset ? (...a) => { try { return base.reset(...a); } finally { descartarTodo(); } } : undefined,
    limpiarCache: descartarTodo,
    /** Para medir: guarda cuántas llamadas y grupos en serie van en este momento (el router lo llama cuando una pantalla ya está pintada; lo que se lea después, como las alertas del menú, queda fuera de esa cifra). */
    marcar: (nombre) => { if (m.marcas.length < 100) m.marcas.push({ nombre, llamadas: m.llamadas, serie: m.serie }); },
    /** Contadores para las pruebas (ver arriba). Con Supabase, una llamada es una o más peticiones de red. */
    metricas: ({ reiniciar = false } = {}) => {
      const r = { ...m, registro: m.registro.slice(), porTabla: { ...m.porTabla }, marcas: m.marcas.slice() };
      if (reiniciar) { m.pedidas = m.enviadas = m.enCurso = m.delCache = m.derivadas = m.escrituras = m.llamadas = m.lotes = m.serie = 0; profTerminada = 0; m.registro.length = 0; m.porTabla = {}; m.marcas.length = 0; }
      return r;
    },
  };
  for (const k of Object.keys(db)) if (db[k] === undefined) delete db[k];
  return db;
}
