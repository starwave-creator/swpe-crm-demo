// Menú desplegable "Acciones" por fila (Reasignar, Editar, Duplicar, Borrar...). Sin dependencias; se posiciona con position: fixed
// para que no lo corte el desplazamiento horizontal de la tabla.
import { h } from './dom.js';

let cerrarFuera = false;
function cerrarTodos(salvo) { document.querySelectorAll('details.acciones[open]').forEach((d) => { if (d !== salvo) d.open = false; }); }

/** items: botones con class "menu-item" (use menuItem). Devuelve un <details>. */
export function menuAcciones(items, { label = 'Acciones' } = {}) {
  const lista = h('div', { class: 'acciones-lista', role: 'menu' }, items.filter(Boolean));
  const d = h('details', { class: 'acciones' }, h('summary', { class: 'btn btn-sm', 'aria-haspopup': 'menu' }, label, h('span', { 'aria-hidden': 'true' }, ' ▾')), lista);
  d.addEventListener('toggle', () => {
    if (!d.open) return;
    cerrarTodos(d);
    const r = d.querySelector('summary').getBoundingClientRect();
    const ancho = 190, izq = Math.max(8, Math.min(window.innerWidth - ancho - 8, r.right - ancho));
    const alto = lista.offsetHeight || 220, abajo = r.bottom + 4 + alto <= window.innerHeight;
    lista.style.left = izq + 'px'; lista.style.top = (abajo ? r.bottom + 4 : Math.max(8, r.top - alto - 4)) + 'px';
  });
  d.addEventListener('click', (e) => { if (e.target.closest('.menu-item')) d.open = false; });
  if (!cerrarFuera) {
    document.addEventListener('click', (e) => { if (!e.target.closest('details.acciones')) cerrarTodos(null); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarTodos(null); });
    window.addEventListener('scroll', () => cerrarTodos(null), true);
    cerrarFuera = true;
  }
  return d;
}
export function menuItem(label, onclick, { peligro = false, desactivado = false, titulo } = {}) {
  return h('button', { type: 'button', role: 'menuitem', class: ['menu-item', peligro && 'peligro'], disabled: desactivado, title: titulo, onclick }, label);
}
