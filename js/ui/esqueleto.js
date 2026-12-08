// Pintar primero, cargar después (rendimiento, ronda 2): estructura inmediata de una pantalla que se está cargando.
// Se muestra apenas se elige la ruta (antes de bajar el módulo de la pantalla y de leer sus datos): el título de la pantalla, el estado "Cargando…" y unos bloques en gris con el lugar de las tarjetas.
// El título NO es un <h1>: el <h1> real lo trae la pantalla cuando llegan los datos (así nada de la pantalla —ni las pruebas— toma la estructura por una pantalla ya lista).
import { h } from './dom.js';

export function esqueleto(titulo) {
  return h('div', { class: 'esqueleto', 'aria-busy': 'true' },
    h('header', { class: 'page-head' }, h('div', {}, h('p', { class: 'esqueleto-titulo', 'data-esqueleto': '' }, titulo))),
    h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Cargando…'),
    h('div', { class: 'esqueleto-bloques', 'aria-hidden': 'true' }, h('div', { class: 'esqueleto-bloque' }), h('div', { class: 'esqueleto-bloque' }), h('div', { class: 'esqueleto-bloque' })));
}
/** Un bloque secundario de una pantalla que se llena después (resultados, avisos...). Cuando llegan sus datos, rellenar(nodo) lo reemplaza; si falla, queda un aviso corto con "Reintentar" y la pantalla sigue entera. */
export function bloqueDiferido({ id, texto = 'Cargando…', alFallar } = {}) {
  const cont = h('div', { class: 'bloque-diferido', id, 'aria-busy': 'true' }, h('div', { class: 'loading bloque-carga', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), texto));
  /** nodo: lo que se muestra (puede ser null: no hay nada que mostrar y el bloque se oculta). Funciona igual si los datos llegan antes o después de que el bloque esté puesto en la pantalla. */
  const poner = (nodo) => { cont.removeAttribute('aria-busy'); if (nodo) { cont.hidden = false; cont.replaceChildren(nodo); } else { cont.replaceChildren(); cont.hidden = true; } };
  const fallo = (e) => { if (alFallar) alFallar(e); poner(null); };
  return { nodo: cont, poner, fallo };
}
