// Pestaña "Tareas" de Mis pendientes (ronda 8): las tareas asignadas a la persona que siguen abiertas, con su estado de vencimiento en texto e ícono.
// Antes vivía en Mi día (ronda 7); es la misma tabla, con la misma acción "Reportar avance".
import { h } from '../ui/dom.js';
import { dataTable, tareaBadge } from '../ui/table.js';
import { fmtDay } from '../lib/dates.js';
import { estadoVencimiento } from '../lib/pendientes-equipo.js';
import { diasAntes } from '../lib/alertas-equipo.js';

/** Chip de vencimiento: ícono + texto + color. */
export const chipVencimiento = (e) => h('span', { class: ['chip-venc', 'nivel-' + e.nivel], 'data-venc': e.nivel }, h('span', { 'aria-hidden': 'true' }, e.icono + ' '), e.texto);

export function tablaTareas({ rows, hoy, params, onReportar }) {
  const dias = diasAntes(params);
  return dataTable({
    rows, pageSize: 15, caption: 'Mis tareas', codigo: (t) => t.fecha_limite || '',
    rowClass: (t) => (t.fecha_limite && t.fecha_limite < hoy ? 'row-bad' : ''),
    empty: { title: 'No tienes tareas pendientes', text: 'Cuando el administrador te asigne tareas, aparecerán aquí.' },
    columns: [
      { key: 'titulo', label: 'Tarea', valor: (t) => t.titulo, render: (t) => h('div', {}, h('strong', {}, t.titulo), t.listo_cuando && h('div', { class: 'muted' }, 'Listo cuando: ' + t.listo_cuando)) },
      { key: 'fecha_limite', label: 'Fecha límite', tipo: 'fecha', valor: (t) => t.fecha_limite, nowrap: true, render: (t) => fmtDay(t.fecha_limite) },
      { key: 'venc', label: 'Situación', sortable: false, render: (t) => chipVencimiento(estadoVencimiento(t.fecha_limite, hoy, dias)) },
      { key: 'estado', label: 'Estado', valor: (t) => t.estado, render: (t) => tareaBadge(t.estado) },
      { key: '_a', label: '', sortable: false, class: 'right', render: (t) => h('button', { type: 'button', class: 'btn btn-sm', 'data-reportar-tarea': t.id, onclick: () => onReportar(t) }, 'Reportar avance') },
    ],
  });
}
