// Precarga de módulos (rendimiento, ronda 2): pide con <link rel="modulepreload"> TODOS los módulos de una pantalla a la vez, en vez de que el navegador los descubra de uno en uno (cada import se conoce
// solo cuando ya se bajó el módulo que lo pide). La lista de cada ruta la genera tools/build-precarga.mjs (precarga-mapa.js); los módulos de main.js ya van en index.html. Sin paso de compilación.
import { MODULOS, DEMO } from './precarga-mapa.js';

const hechos = new Set();
function precargar(href) {
  if (hechos.has(href) || typeof document === 'undefined') return;
  hechos.add(href);
  const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = href; document.head.appendChild(l);
}
const aUrl = (p) => (p.startsWith('/') ? new URL('..' + p, import.meta.url).href : new URL('./' + p, import.meta.url).href);
/** Lista de módulos de una ruta para un rol (la raíz "/" cambia de pantalla según el rol). */
export function modulosDeRuta(path, rol) {
  const e = MODULOS[path];
  if (!e) return [];
  return Array.isArray(e) ? e : [...(e.comun || []), ...(e[rol] || [])];
}
/** Pide a la vez los módulos de la pantalla de `path` (idempotente: lo ya pedido no se repite). */
export function precargarRuta(path, rol) { for (const p of modulosDeRuta(path, rol)) precargar(aUrl(p)); }
/** Modo demo (config.js con modo "demo"): el adaptador y sus datos de ejemplo. En producción la carpeta demo/ no existe y esto no se llama. */
export function precargarDemo() { for (const p of DEMO) precargar(aUrl(p)); }
/** Ruta (sin filtros) de una dirección con # (por ejemplo "#/socios?filtro=x" -> "/socios"). */
export const rutaDeHash = (hash) => (String(hash || '').startsWith('#/') ? (String(hash).slice(1).split('?')[0] || '/') : '/');
