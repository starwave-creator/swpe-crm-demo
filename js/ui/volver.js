// "← Volver" desde el informe al MISMO lugar (ronda 6, punto 5).
//
// Causa del problema: el enlace de un código solo guardaba la RUTA de la lista (por ejemplo #/plan). La página, el orden y el scroll vivían solo en la memoria de la tabla,
// así que al volver la lista se pintaba de nuevo desde la página 1 con el orden por defecto.
//
// Ahora, al salir de una lista hacia el informe se guarda (en sessionStorage) el estado de esa lista:
//   ruta con sus filtros (la propia dirección), página y orden de cada tabla, scroll de la página y de las tablas, y la fila pulsada.
// Al volver (botón "← Volver" o el botón Atrás del navegador) se restaura todo, la fila queda resaltada con texto e ícono ("◀ Aquí estabas") y con el foco, y la marca
// se quita sola a los pocos segundos o con el siguiente clic. Si la fila ya no existe, se vuelve a la lista con un aviso breve.
// El estado de página y orden vive en dataTable (ui/table.js); esta utilidad solo lo registra y lo devuelve. El scroll usa capturar/restaurar de ui/vista.js.
import { restaurar } from './vista.js';

const PREFIJO = 'al:vol:';
const VIGENCIA_MS = 60 * 60 * 1000;
let registro = [];        // tablas de la vista que se está pintando: { k, state }
let pendiente = null;     // estado guardado que las tablas de esta vista deben tomar
let ordinal = {};

const guardar = (k, v) => { try { sessionStorage.setItem(PREFIJO + k, JSON.stringify(v)); } catch { /* sin sessionStorage */ } };
const leer = (k) => { try { const t = sessionStorage.getItem(PREFIJO + k); return t ? JSON.parse(t) : null; } catch { return null; } };
const borrar = (k) => { try { sessionStorage.removeItem(PREFIJO + k); } catch { /* sin sessionStorage */ } };

/**
 * Se llama al empezar a pintar una vista. hash: dirección completa (ruta y filtros). desdeInforme: la vista anterior era el informe (volver).
 * conservar: es la misma ruta que se refresca (las tablas conservan su página y su orden).
 */
export function iniciarRender(hash, { desdeInforme = false, conservar = false } = {}) {
  const previas = conservar ? Object.fromEntries(registro.map((t) => [t.k, { ...t.state }])) : null;
  registro = []; ordinal = {};
  pendiente = null;
  if (previas) pendiente = { tablas: previas, soloTablas: true, hash };
  else if (desdeInforme) { const g = leer(hash); if (g && Date.now() - g.ts < VIGENCIA_MS) pendiente = g; }
}
/** Una tabla se registra al crearse y recibe el estado que le toca (página y orden). Devuelve su `state`. */
export function registrarTabla(nombre, state) {
  const n = ordinal[nombre] = (ordinal[nombre] ?? -1) + 1;
  const k = `${nombre || 'tabla'}#${n}`;
  const guardado = pendiente?.tablas?.[k];
  if (guardado) { state.page = guardado.page ?? 0; state.sortKey = guardado.sortKey ?? null; state.sortDir = guardado.sortDir ?? 1; }
  registro.push({ k, state });
  return state;
}

const SCROLLERS = '.table-scroll, [data-conservar-scroll]';
/** Guarda el estado de la lista actual. a: el enlace del informe que se pulsó. */
export function guardarEstado(a) {
  const hash = location.hash || '#/';
  const main = document.getElementById('main');
  if (!main || !a) return;
  const mismos = [...main.querySelectorAll(`a[data-codigo="${CSS.escape(a.getAttribute('data-codigo') || '')}"]`)];
  const fila = a.closest('[data-fila-id]');
  guardar(hash, {
    ts: Date.now(), hash,
    tablas: Object.fromEntries(registro.map((t) => [t.k, { page: t.state.page, sortKey: t.state.sortKey, sortDir: t.state.sortDir }])),
    scroll: { winY: window.scrollY, winX: window.scrollX, mainTop: main.scrollTop, inner: [...main.querySelectorAll(SCROLLERS)].map((el, i) => ({ i, clave: el.getAttribute('data-fk') || null, left: el.scrollLeft, top: el.scrollTop })) },
    fila: fila ? fila.getAttribute('data-fila-id') : null, codigo: a.getAttribute('data-codigo'), pos: Math.max(0, mismos.indexOf(a)),
  });
}

let quitar = null;
/**
 * Se llama cuando la vista ya está en pantalla. Restaura scroll, resalta la fila y le da el foco.
 * Devuelve true si restauró algo (el router entonces no sube al inicio). aviso(texto): para decir que la fila ya no existe.
 */
export function restaurarEstado(main, aviso) {
  const g = pendiente && !pendiente.soloTablas ? pendiente : null;
  pendiente = null;
  if (!g) return false;
  borrar(g.hash);
  const snap = { winY: g.scroll.winY, winX: g.scroll.winX, mainTop: g.scroll.mainTop, inner: g.scroll.inner, foco: null, selStart: null, selEnd: null, campos: [] };
  const poner = () => restaurar(snap, main);
  poner(); requestAnimationFrame(() => { poner(); setTimeout(poner, 0); });
  // la fila pulsada
  let fila = g.fila ? main.querySelector(`[data-fila-id="${CSS.escape(g.fila)}"]`) : null;
  if (!fila && g.codigo) { const a = [...main.querySelectorAll(`a[data-codigo="${CSS.escape(g.codigo)}"]`)][g.pos] || main.querySelector(`a[data-codigo="${CSS.escape(g.codigo)}"]`); fila = a && (a.closest('tr, li, .ayuda-item, .card') || a); }
  if (!fila) { aviso && aviso('Esa fila ya no está en la lista (cambió un filtro o los datos): te dejé en la lista.'); return true; }
  if (quitar) quitar();
  fila.classList.add('fila-volver');
  const marca = document.createElement('span');
  marca.className = 'marca-volver'; marca.setAttribute('data-marca-volver', ''); marca.textContent = '◀ Aquí estabas';
  (fila.querySelector('td, th') || fila).prepend(marca);
  fila.setAttribute('tabindex', '-1'); fila.focus({ preventScroll: true });
  const r = fila.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) fila.scrollIntoView({ block: 'center', behavior: 'auto' });
  const t = setTimeout(() => quitar && quitar(), 8000);
  const alClic = () => quitar && quitar();
  document.addEventListener('click', alClic, { once: true, capture: true });
  quitar = () => { clearTimeout(t); document.removeEventListener('click', alClic, true); fila.classList.remove('fila-volver'); marca.remove(); quitar = null; };
  return true;
}
/** Para las pruebas: el estado guardado de una dirección. */
export const estadoGuardado = (hash) => leer(hash);
