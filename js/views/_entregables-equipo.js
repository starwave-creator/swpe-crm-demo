// Pestaña "Entregables" de Mis pendientes (equipo, ronda 8; antes era la pantalla "Mis entregables"): SOLO los entregables que el administrador me asignó (lo impone RLS). Veo su fecha, su estado y mi evidencia (foto o enlace).
// Puedo cambiar el AVANCE y subir evidencia; no cambio fechas, descripción ni responsable. Al marcarlo hecho queda "pendiente de aprobación": cuando el administrador lo
// aprueba, el entregable se cierra (misma regla de siempre: Guardar → pendiente → el admin aprueba).
import { h } from '../ui/dom.js';
import { dataTable, badge } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { fmtDate, fmtDateTimeFull } from '../lib/dates.js';
import { abrirRegistro, loadRef } from './formularios.js';
import { verFoto } from './_foto.js';
import { abrirPanelEntregable } from './_entregable-panel.js';
import { estadoVencimiento } from '../lib/pendientes-equipo.js';
import { diasAntes } from '../lib/alertas-equipo.js';
import { chipVencimiento } from './_tareas-equipo.js';

const ESTADO = { pendiente: ['Pendiente', 'neutral'], en_curso: ['En curso', 'info'], hecho: ['Hecho', 'verde'] };

/** Carga lo que la pestaña necesita (RLS: solo lo propio). */
export async function cargarEntregablesEquipo(app) {
  const D = await loadTables(app.db, { deliverables: { order: ['fecha_limite'] }, deliverable_updates: {}, evidence_files: {} });
  return { D, ref: await loadRef() };
}
/** Tabla de entregables de la persona. rows: los que se muestran (por defecto todos los suyos); refrescar: qué hacer al guardar. */
export function tablaEntregables({ app, D, ref, rows, refrescar }) {
  const hoy = app.hoy(), yo = app.user.id, dias = diasAntes(app.params);
  const mios = rows || D.deliverables.filter((d) => d.responsable_id === yo);
  const avancesDe = (d) => D.deliverable_updates.filter((u) => u.deliverable_id === d.id && u.creado_por === yo).sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
  const fotosDe = (d) => D.evidence_files.filter((f) => f.tipo === 'entregable' && f.deliverable_id === d.id && f.creado_por === yo);
  const abrir = (d) => abrirPanelEntregable({ app, ref, d, onDone: refrescar });
  return dataTable({
    rows: mios, pageSize: 20, caption: 'Mis entregables', codigo: (d) => d.fecha_limite || '', onRowClick: abrir,
    rowClass: (d) => (d.estado !== 'hecho' && d.fecha_limite && d.fecha_limite < hoy ? 'row-bad' : d.estado === 'hecho' ? 'row-done' : ''),
    empty: { title: 'Todavía no tienes entregables asignados', text: 'Cuando el administrador te asigne uno, aparecerá aquí con su fecha y lo que tienes que dejar listo.', example: 'Cartel con QR colocado en recepción · vence 23/03' },
    columns: [
      { key: 'nombre', label: 'Entregable', class: 'col-nombre', valor: (d) => d.nombre, render: (d) => h('div', {}, h('strong', {}, d.nombre), h('div', { class: 'muted' }, 'Toca para ver cómo hacerlo')) },
      { key: 'fecha_limite', label: 'Fecha límite', tipo: 'fecha', valor: (d) => d.fecha_limite, class: 'nowrap', render: (d) => fmtDate(d.fecha_limite) },
      { key: 'venc', label: 'Situación', sortable: false, render: (d) => (d.estado === 'hecho' ? h('span', { class: 'muted' }, '✔ Hecho') : chipVencimiento(estadoVencimiento(d.fecha_limite, hoy, dias))) },
      { key: 'estado', label: 'Estado', class: 'col-estado', valor: (d) => ESTADO[d.estado]?.[0], render: (d) => {
        const pend = avancesDe(d).find((u) => u.estado === 'pendiente'), rech = avancesDe(d).find((u) => u.estado === 'rechazado');
        return h('div', {}, badge(...(ESTADO[d.estado] || ['—', 'neutral'])), pend ? h('div', { class: 'muted', 'data-pendiente-aprobacion': d.id }, '⏳ Recibido: pendiente de aprobación') : null, rech && !pend ? h('div', { class: 'trend-down' }, 'Por corregir: ', rech.comentario_revision || '—') : null);
      } },
      { key: 'evidencia', label: 'Mi evidencia', sortable: false, render: (d) => h('div', { class: 'btn-row' }, /^https?:\/\//.test(d.evidencia || '') ? h('a', { href: d.evidencia, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir enlace') : (d.evidencia || null),
        fotosDe(d).map((f, i) => h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-evidencia': d.id, title: fmtDateTimeFull(f.creado_en), onclick: () => verFoto(app, f, {}) }, `🖼 Foto ${fotosDe(d).length > 1 ? i + 1 : ''}`.trim())), !d.evidencia && !fotosDe(d).length ? h('span', { class: 'muted' }, 'sin evidencia') : null) },
      { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (d) => h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-sm', 'data-como-hacerlo': d.id, onclick: () => abrir(d) }, 'Cómo hacerlo'),
        d.estado === 'hecho' ? null : h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-reportar-entregable': d.id, onclick: () => abrirRegistro('deliverable_updates', { ref, prefill: { deliverable_id: d.id, nuevo_estado: 'hecho' }, onDone: refrescar }) }, 'Marcar como hecho y subir evidencia'),
        d.estado === 'hecho' ? null : h('button', { type: 'button', class: 'btn btn-sm btn-link', 'data-reportar-avance': d.id, onclick: () => abrirRegistro('deliverable_updates', { ref, prefill: { deliverable_id: d.id, nuevo_estado: 'en_curso' }, onDone: refrescar }) }, 'Reportar avance')) },
    ],
  });
}
