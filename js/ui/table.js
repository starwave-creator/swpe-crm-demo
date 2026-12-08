// Tablas con paginación, pantallas vacías que explican qué hacer, insignias y ayuda "¿Cómo se llena?".
import { h } from './dom.js';
import { SEMAFORO_ICONO, SEMAFORO_TXT } from '../lib/calc.js';
import { ordenar, compararCodigo } from '../sort.js';
import { capturar, restaurar } from './vista.js';
import { registrarTabla } from './volver.js';

export function emptyState({ title, text, example, action }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon', 'aria-hidden': 'true' }, '◌'),
    h('h3', {}, title), text && h('p', {}, text),
    example && h('p', { class: 'empty-example' }, h('strong', {}, 'Ejemplo: '), example),
    action);
}

/**
 * columns: [{ key, label, render(row), valor(row), tipo: 'codigo'|'fecha'|'numero'|'texto', sort(a,b), class, nowrap, sortable }].
 * El ordenamiento lo hace SIEMPRE web/js/sort.js (código natural, fechas, vacíos al final, desempate por código, estable).
 * Una columna es ordenable si trae valor, tipo o sort; o si no dibuja nada especial (usa la propiedad key). sortable: false la desactiva.
 * codigo(row): código para el desempate (por defecto row.codigo). Con orden activo aparece "Restablecer orden".
 * grupo(row) -> texto: encabezados de grupo (por ejemplo Hoy, Ayer...) mientras no se ordene por una columna. onRowClick(row): clic en la fila (no en botones ni enlaces).
 */
export function dataTable({ columns, rows, pageSize = 25, empty, rowClass, caption, dense, codigo, grupo, onRowClick, claseTabla, filaId = (r) => r.id }) {
  // Ronda 6: la página y el orden se registran para que "← Volver" del informe (y un refresco) los recuperen (ui/volver.js)
  const state = registrarTabla(caption || '', { page: 0, sortKey: null, sortDir: 1 });
  const host = h('div', { class: 'table-wrap' });
  const ordenable = (c) => c.sortable !== false && !!(c.sort || c.valor || c.tipo || (c.key && !c.render));
  const draw = () => {
    // Ronda 4: al ordenar o cambiar de página se conserva el scroll de la página, el de la tabla y el foco
    const snap = host.isConnected && host.firstChild ? capturar(host) : null;
    if (snap) host.style.minHeight = host.offsetHeight + 'px';
    host.replaceChildren();
    if (!rows.length) { host.append(empty ? emptyState(empty) : h('p', { class: 'muted' }, 'Sin datos.')); return; }
    let data = rows.slice();
    const col = columns.find((c) => c.key === state.sortKey);
    if (col) {
      if (col.sort) { const idx = data.map((r, i) => [r, i]); idx.sort((A, B) => (col.sort(A[0], B[0]) * state.sortDir) || compararCodigo((codigo || ((r) => r.codigo))(A[0]), (codigo || ((r) => r.codigo))(B[0])) || A[1] - B[1]); data = idx.map((x) => x[0]); }
      else data = ordenar(data, { valor: col.valor || ((r) => r[col.key]), tipo: col.tipo, dir: state.sortDir, codigo: codigo || ((r) => r.codigo) });
    }
    const pages = Math.max(1, Math.ceil(data.length / pageSize));
    state.page = Math.min(state.page, pages - 1);
    const slice = data.slice(state.page * pageSize, (state.page + 1) * pageSize);
    const th = (c) => {
      const active = state.sortKey === c.key;
      return h('th', { scope: 'col', class: c.class, 'aria-sort': active ? (state.sortDir === 1 ? 'ascending' : 'descending') : null },
        ordenable(c) ? h('button', { type: 'button', class: ['th-btn', active && 'on'], 'data-fk': 'th:' + c.key, title: 'Ordenar por ' + c.label, onclick: () => { if (active) state.sortDir *= -1; else { state.sortKey = c.key; state.sortDir = 1; } state.page = 0; draw(); } }, c.label, h('span', { class: 'sort-flecha', 'aria-hidden': 'true' }, active ? (state.sortDir === 1 ? ' ▲' : ' ▼') : ' ⇅')) : c.label);
    };
    const parts = [
      state.sortKey && h('div', { class: 'orden-barra no-print' }, h('span', { class: 'muted' }, 'Ordenado por ', h('strong', {}, columns.find((c) => c.key === state.sortKey)?.label || ''), state.sortDir === 1 ? ' (de menor a mayor)' : ' (de mayor a menor)'), ' ', h('button', { type: 'button', class: 'btn btn-sm', 'data-fk': 'reset-orden', 'data-reset-orden': '', onclick: () => { state.sortKey = null; state.sortDir = 1; state.page = 0; draw(); } }, 'Restablecer orden')),
      h('div', { class: 'table-scroll' }, h('table', { class: ['table', dense && 'dense', claseTabla] },
        caption && h('caption', { class: 'sr-only' }, caption),
        h('thead', {}, h('tr', {}, columns.map(th))),
        h('tbody', {}, slice.flatMap((r, idx) => {
          const filas = [];
          const g = grupo && !state.sortKey ? grupo(r) : null;
          if (g != null && (idx === 0 || grupo(slice[idx - 1]) !== g)) filas.push(h('tr', { class: 'fila-grupo', 'data-grupo': g }, h('th', { colspan: columns.length, scope: 'colgroup' }, g)));
          filas.push(h('tr', { 'data-fila-id': filaId(r) ?? null, class: [typeof rowClass === 'function' ? rowClass(r) : rowClass, onRowClick && 'fila-click'], tabindex: onRowClick ? 0 : null,
            onclick: onRowClick ? (e) => { if (!e.target.closest('button, a, select, input, summary, details, label')) onRowClick(r); } : null,
            onkeydown: onRowClick ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(r); } : null },
            columns.map((c) => h('td', { 'data-label': c.label, class: [c.class, c.nowrap && 'nowrap'] }, c.render ? c.render(r) : (r[c.key] ?? '')))));
          return filas;
        })))),
      pages > 1 && h('nav', { class: 'pager', 'aria-label': 'Paginación' },
        h('button', { type: 'button', class: 'btn btn-sm', 'data-fk': 'pager-ant', disabled: state.page === 0, onclick: () => { state.page--; draw(); } }, '← Anterior'),
        h('span', {}, `Página ${state.page + 1} de ${pages} · ${data.length} filas`),
        h('button', { type: 'button', class: 'btn btn-sm', 'data-fk': 'pager-sig', disabled: state.page >= pages - 1, onclick: () => { state.page++; draw(); } }, 'Siguiente →'))];
    host.append(...parts.filter(Boolean));
    if (snap) { restaurar(snap, host); requestAnimationFrame(() => { restaurar(snap, host); host.style.minHeight = ''; }); }
  };
  draw();
  host.redraw = (newRows) => { if (newRows) rows = newRows; draw(); };
  return host;
}

/** Insignia con icono y texto (no depende solo del color). */
export function semBadge(s, texto, conEstado = false) {
  if (!s) return h('span', { class: 'badge badge-none' }, texto || 'Sin meta definida');
  return h('span', { class: ['badge', 'badge-' + s], title: SEMAFORO_TXT[s] }, h('span', { 'aria-hidden': 'true' }, SEMAFORO_ICONO[s] + ' '), texto ? (conEstado ? `${texto} · ${SEMAFORO_TXT[s]}` : texto) : SEMAFORO_TXT[s]);
}
export function badge(text, kind = 'neutral', title) { return h('span', { class: ['badge', 'badge-' + kind], title }, text); }
export const ESTADO_BADGE = { pendiente: ['Pendiente de revisión', 'amarillo'], aprobado: ['Aprobado', 'verde'], rechazado: ['Rechazado', 'rojo'] };
/** Lo que ve el equipo: lo recibido, lo aprobado y lo que hay que corregir. */
export const ESTADO_EQUIPO = { pendiente: ['Recibido', 'amarillo'], aprobado: ['Aprobado', 'verde'], rechazado: ['Por corregir', 'rojo'] };
export function estadoBadge(e, equipo = false) { const [t, k] = (equipo ? ESTADO_EQUIPO : ESTADO_BADGE)[e] || [e, 'neutral']; return badge(t, k); }
export const TAREA_ESTADO = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho', bloqueado: 'Bloqueado' };
export function tareaBadge(e) { return badge(TAREA_ESTADO[e] || e, { pendiente: 'neutral', en_curso: 'info', hecho: 'verde', bloqueado: 'rojo' }[e]); }
export const supBadge = () => null;

/** Ayuda corta "¿Cómo se llena?" para cada pestaña. */
export function helpBox(text, extra) {
  return h('details', { class: 'help-box' }, h('summary', {}, '¿Cómo se llena?'), h('p', {}, text), extra);
}
/** Cabecera de página con título, ayuda y acciones. */
export function pageHeader(title, { help, actions, subtitle } = {}) {
  return h('header', { class: 'page-head' },
    h('div', {}, h('h1', {}, title), subtitle && h('p', { class: 'muted' }, subtitle)),
    actions && h('div', { class: 'page-actions' }, actions), help && helpBox(help));
}
export function card(title, ...children) {
  return h('section', { class: 'card' }, title && h('h2', { class: 'card-title' }, title), ...children);
}
export function tabs(items, active, onChange) {
  const bar = h('div', { class: 'tabs', role: 'tablist' }, items.map(([key, label]) => h('button', {
    type: 'button', role: 'tab', 'data-fk': 'tab:' + key, 'aria-selected': key === active ? 'true' : 'false', class: ['tab', key === active && 'on'],
    onclick: () => onChange(key),
  }, label)));
  return bar;
}
