// Una sola capa de datos con dos adaptadores: "supabase" (real) y "demo" (memoria + localStorage). Se elige en config.js.
// El adaptador demo y su seed viven en /demo/, FUERA de web/: en producción esa carpeta no existe y nunca se importa.
import { createSupabaseAdapter } from './supabase.js';
import { decidirModo } from './modo.js';
import { conCache } from './cache.js';
import { LOTE_TABLAS } from './meta.js';
import { esCompleta, puedeDerivar } from './consulta.js';

export async function createData(cfg) {
  // decidirModo nunca abre la demo por descuido: sin config.js, con el modo mal escrito o con datos de Supabase y modo demo a la vez, lanza un error y la herramienta no arranca.
  // Los dos adaptadores van envueltos en la misma capa de lectura (data/cache.js): una petición en curso compartida, caché por sesión y catálogos una sola vez.
  if (decidirModo(cfg) === 'supabase') return conCache(createSupabaseAdapter(cfg));
  try {
    const mod = await import('../../demo/adapter.js');
    return conCache(mod.createDemoAdapter(cfg));   // el adaptador de la demo vuelve a negarse si ve datos de Supabase (doble candado)
  } catch (e) {
    const err = new Error('El modo demo no está disponible en esta página (la carpeta demo/ no se sube a Cloudflare). Pon modo: "supabase" en web/config.js.');
    err.userMessage = err.message; throw err;
  }
}
const enLote = new Set(LOTE_TABLAS);
const soloEstado = (q) => !!q && Object.keys(q).length === 1 && !!q.eq && Object.keys(q.eq).length === 1 && typeof q.eq.estado === 'string';
/**
 * Pide en UNA sola petición (lectura por lote) las tablas de la lista que son lecturas completas (sin filtro ni límite, con un orden que se resuelve igual en el navegador) y las de "solo el estado X";
 * la caché reparte el resultado a cada db.list de abajo y comparte lo que ya está leído o en curso. Con menos de dos tablas no vale la pena. Sin lectura por lote en el adaptador, no hace nada.
 */
function cebarLote(db, entries) {
  if (!db.leerLote) return;
  const tablas = [], estados = {};
  for (const [t, q] of entries) {
    if (!enLote.has(t) || tablas.includes(t)) continue;
    if (esCompleta(q) && puedeDerivar(q || {})) tablas.push(t);
    else if (soloEstado(q)) { tablas.push(t); estados[t] = q.eq.estado; }
  }
  if (tablas.length >= 2) db.leerLote(tablas, { estados }).catch(() => {});   // el error le llega a quien lee cada tabla (db.list de abajo)
}
/** Carga varias tablas en paralelo (las que se pueden, en una sola petición): const D = await loadTables(db, ['tasks', 'waves']) */
export async function loadTables(db, spec) {
  const entries = (Array.isArray(spec) ? spec.map((n) => [n, {}]) : Object.entries(spec));
  cebarLote(db, entries);
  const res = await Promise.all(entries.map(([t, q]) => db.list(t, q)));
  return Object.fromEntries(entries.map(([t], i) => [t, res[i]]));
}
