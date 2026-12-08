// Utilidades compartidas por las vistas.
import { h } from '../ui/dom.js';
import { app } from '../app.js';
import { rutaPermitida } from '../routes.js';
import { partirCodigo } from '../lib/natural.js';

export const aprob = (rows) => rows.filter((r) => r.estado === 'aprobado');
export const byId = (rows) => new Map(rows.map((r) => [r.id, r]));
export const opt = (rows, label = (r) => r.nombre, value = (r) => r.id) => rows.map((r) => ({ value: value(r), label: label(r) }));
export const perfilOpts = (perfiles = app.perfiles, roles = ['staff', 'admin']) => perfiles.filter((p) => p.active && roles.includes(p.role)).map((p) => ({ value: p.id, label: [p.full_name || '(sin nombre)', p.cargo].filter(Boolean).join(' · ') }));
export const nombrePerfil = (id) => app.perfiles.find((p) => p.id === id)?.full_name || '';
export const trabajadores = () => app.perfiles.filter((p) => p.role === 'staff' && p.active);
export const stat = (label, value) => h('div', { class: 'stat-row' }, h('span', {}, label), h('strong', {}, value));
export const vacio = '—';
export const SEMAFORO_LEYENDA = 'Verde: 90% o más de la meta. Amarillo: 60% a 89%. Rojo: menos de 60%.';
export function supuestoTag(on) { return on ? h('span', { class: 'badge badge-supuesto', title: 'El informe la llama supuesto o estimación' }, 'supuesto') : null; }
export function tabsState(items, def) {
  const hash = new URLSearchParams((location.hash.split('?')[1]) || '');
  return hash.get('tab') && items.some(([k]) => k === hash.get('tab')) ? hash.get('tab') : def;
}

/** ¿Esta persona puede abrir la página Informe? (admin siempre; dueño solo si el admin lo activó). */
export const puedeVerInforme = () => rutaPermitida('/informe', app.role, app.params);
/**
 * Enlace de un código "X.Y-NN" (o "X.Y") que abre el Informe en esa sección y resalta el paso o la fila NN.
 * Si la persona no puede ver el informe (equipo, o dueño sin permiso), muestra el código como texto.
 */
export function codigoLink(codigo, texto, { clase = 'codigo-link' } = {}) {
  const p = partirCodigo(codigo);
  if (!codigo) return null;
  if (!p || !puedeVerInforme()) return h('span', { class: 'codigo' }, texto ?? codigo);
  const volver = (location.hash || '#/').replace(/^#/, '');
  const qs = new URLSearchParams({ sec: p.seccion, ...(p.paso ? { paso: String(p.paso) } : {}), volver });
  return h('a', { class: clase, href: '#/informe?' + qs, title: `Ver en el informe (sección ${p.seccion}${p.paso ? ', paso o fila ' + p.paso : ''})`, 'data-codigo': codigo }, texto ?? codigo);
}
/** Enlace al informe de una tarea o entregable: usa su informe_ref (fila o sección del informe); si no tiene, su código. El código de una tarea es solo un identificador. */
export const refInforme = (x) => (x && (x.informe_ref || x.codigo)) || '';
/** El texto es el código de la tarea (el mismo por el que se ordena); el enlace abre la fila del informe de su informe_ref. */
export const tareaLink = (t) => codigoLink(refInforme(t), t.codigo);
/** Explicación en palabras simples de un ítem, con el enlace "Ver en el informe". */
export function ayudaItem(ayuda, ref) {
  if (!ayuda && !ref) return null;
  return h('div', { class: 'ayuda-item' }, ayuda && h('span', {}, ayuda), ' ', ref && puedeVerInforme() ? codigoLink(ref, 'Ver en el informe', { clase: 'ver-informe' }) : null);
}

/** Etiqueta "Se corre" / "Fija" de una fecha (texto + ícono: el color no es el único aviso). */
export function anclaBadge(ancla) {
  return ancla === 'fija' ? h('span', { class: 'badge badge-neutral', title: 'Atada a una ola: no se mueve con "Correr cronograma"', 'data-ancla': 'fija' }, '📌 Fija')
    : h('span', { class: 'badge badge-info', title: 'Se mueve con "Correr cronograma"', 'data-ancla': 'arranque' }, '↔ Se corre');
}
export const anclaCampo = (name = 'ancla', label = 'La fecha…') => ({ name, label, type: 'select', required: true, default: 'arranque', options: [{ value: 'arranque', label: 'Se corre con el arranque' }, { value: 'fija', label: 'Es fija (atada a una ola)' }], help: 'Con "Correr cronograma" solo se mueven las que se corren.' });
