// Horario de clases editable: grilla semanal, tipos de clase (incluida Clase grupal), huecos (valle). (Ronda 14: se quitó la marca roja de la hora pico de las 7 pm del dibujo; el dato de la hora pico sigue en Ajustes y en las pantallas de conteo, ofertas e informes. Ronda 6: ya no cruza las clases con el conteo por hora; el conteo es el total de personas y se resume en "Conteo por hora".)
import { h } from '../ui/dom.js';
import { pageHeader, card, dataTable, badge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError, openModal } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { huecosPorDia, bloqueProgramado, mins } from '../lib/schedule.js';
import { toCSV } from '../lib/csv.js';
import { downloadText } from '../ui/dom.js';
import { DOW, DOW_CORTO, fmtTime, hhmm } from '../lib/dates.js';
import { byId, opt } from './_common.js';
import { abrirRegistro } from './formularios.js';

const H0 = 6, H1 = 23, HH = 44;

export default async function horario(app) {
  const admin = app.isAdmin(), staff = app.isStaff();
  const D = await loadTables(app.db, { class_blocks: {}, class_types: { order: ['orden'] }, opening_hours: { order: ['dia'] } });
  const T = byId(D.class_types);
  const prog = D.class_blocks.filter(bloqueProgramado);
  const sinHorario = D.class_blocks.filter((b) => !bloqueProgramado(b));
  const huecos = huecosPorDia(D.class_blocks, D.opening_hours, H0, H1);
  const refresh = () => app.route();

  const blockFields = [
    { name: 'class_type_id', label: 'Clase', type: 'select', required: true, options: opt(D.class_types), full: true },
    { name: 'dia', label: 'Día', type: 'select', options: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: DOW[d] })), help: 'Vacío = clase sin día todavía (por definir).' },
    { name: 'hora_inicio', label: 'Hora de inicio', type: 'time' }, { name: 'hora_fin', label: 'Hora de fin', type: 'time' },
    { name: 'instructor', label: 'Instructor', type: 'text', maxlength: 80 }, { name: 'cupo', label: 'Cupo (personas)', type: 'number', min: 0, integer: true },
    { name: 'activa', label: 'Clase activa (aparece en el horario)', type: 'checkbox', default: true, full: true }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
  ];
  const guardarBloque = (b, dup) => async (v) => {
    const row = { ...v, dia: v.dia == null ? null : Number(v.dia), hora_inicio: v.hora_inicio || null, hora_fin: v.hora_fin || null };
    if (b && !dup) await app.db.update('class_blocks', b.id, row); else await app.db.insert('class_blocks', { ...row, staff_visible: true });
    toast('Guardado ✔ · horario actualizado.'); refresh();
  };
  const editar = (b, { dup, prefill } = {}) => openForm({
    title: dup ? 'Duplicar clase' : b ? 'Editar clase' : 'Agregar clase', fields: blockFields, values: b ? { ...b, hora_inicio: hhmm(b.hora_inicio), hora_fin: hhmm(b.hora_fin) } : { activa: true, ...(prefill || {}) },
    submitLabel: dup ? 'Crear copia' : 'Guardar', onSubmit: guardarBloque(b, dup),
    extraActions: b && !dup ? [
      { label: 'Duplicar', onClick: (close) => { close(); editar(b, { dup: true }); } },
      { label: 'Eliminar', variant: 'danger', onClick: async (close) => { if (!(await confirmDialog({ title: 'Eliminar clase', message: '¿Quitar esta clase del horario?', danger: true, confirmLabel: 'Sí, eliminar' }))) return; try { await app.db.remove('class_blocks', b.id); toast('Clase eliminada.'); close(); refresh(); } catch (e) { toast(friendlyError(e), 'error'); } } }] : [],
  });
  const proponer = (b) => abrirRegistro('change_requests', { onDone: refresh, prefill: b ? { accion: 'actualizar', registro_id: b.id } : undefined });

  // --- grilla
  const horas = Array.from({ length: H1 - H0 + 1 }, (_, i) => H0 + i);
  const alto = (H1 - H0) * HH;
  const ver = (b, t) => openModal({ title: t?.nombre || 'Clase', content: h('div', { id: 'detalle-clase' }, h('p', {}, h('strong', {}, DOW[b.dia]), ` · ${fmtTime(hhmm(b.hora_inicio))} a ${fmtTime(hhmm(b.hora_fin))}`), h('p', { class: 'muted' }, b.activa === false ? 'Esta clase está desactivada: no aparece en el horario del equipo.' : 'Clase activa en el horario.'), h('p', { class: 'muted' }, 'Solo lectura: el administrador edita el horario.')), actions: [{ label: 'Cerrar', variant: 'primary' }] });
  const col = (d) => {
    const c = h('div', { class: 'sched-col', style: { height: alto + 'px' }, role: 'list', 'aria-label': DOW[d] });
    (huecos[d] || []).forEach((hr) => c.append(h('div', { class: 'valle', style: { top: (hr - H0) * HH + 'px', height: HH - 2 + 'px' }, title: 'Hueco sin clase (valle)' })));
    prog.filter((b) => b.dia === d).forEach((b) => {
      const t = T.get(b.class_type_id);
      const top = ((mins(b.hora_inicio) - H0 * 60) / 60) * HH, height = Math.max(((mins(b.hora_fin) - mins(b.hora_inicio)) / 60) * HH - 2, 22);
      const btn = h('button', { type: 'button', role: 'listitem', class: ['blk', b.activa === false && 'off'], style: { top: top + 'px', height: height + 'px', background: t?.color || '#555' },
        'aria-label': `${DOW[d]} ${fmtTime(hhmm(b.hora_inicio))} a ${fmtTime(hhmm(b.hora_fin))}: ${t?.nombre}`, onclick: () => (admin ? editar(b) : staff ? proponer(b) : ver(b, t)) },
        h('strong', {}, t?.nombre || 'Clase'), h('small', {}, `${fmtTime(hhmm(b.hora_inicio))} – ${fmtTime(hhmm(b.hora_fin))}`), b.instructor && h('small', {}, ' · ' + b.instructor),
        b.cupo ? h('small', { style: { display: 'block' } }, `cupo ${b.cupo}`) : null);
      c.append(btn);
    });
    return c;
  };
  const grilla = h('div', { class: 'sched-scroll' }, h('div', { class: 'sched', role: 'group', 'aria-label': 'Horario semanal de clases' },
    h('div', { class: 'sched-head' }, ''), ...[1, 2, 3, 4, 5, 6, 7].map((d) => h('div', { class: 'sched-head' }, DOW[d])),
    h('div', { class: 'sched-hours', style: { height: alto + 'px' } }, horas.map((hr) => h('span', { class: 'sched-hour', style: { top: (hr - H0) * HH + 'px' } }, fmtTime(String(hr).padStart(2, '0') + ':00')))),
    ...[1, 2, 3, 4, 5, 6, 7].map(col)));

  const tiposTabla = crudTable({
    table: 'class_types', rows: D.class_types, canEdit: admin, addLabel: 'Nuevo tipo de clase', canDuplicate: false, itemName: (t) => t.nombre, defaults: { color: '#2a7f9e', staff_visible: true, orden: D.class_types.length + 1 },
    fields: [{ name: 'nombre', label: 'Nombre de la clase', type: 'text', required: true, maxlength: 60 }, { name: 'color', label: 'Color (en el horario)', type: 'text', required: true, default: '#2a7f9e', help: 'Formato #RRGGBB, por ejemplo #c2185b' , validate: (v) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? '' : 'Usa el formato #RRGGBB.') }],
    columns: [{ key: 'nombre', label: 'Tipo de clase', render: (t) => h('span', {}, h('i', { style: { display: 'inline-block', width: '14px', height: '14px', borderRadius: '4px', background: t.color, marginRight: '.4rem', verticalAlign: 'middle' } }), t.nombre) }, { key: 'color', label: 'Color' }, { key: 'n', label: 'Bloques', sortable: false, render: (t) => D.class_blocks.filter((b) => b.class_type_id === t.id).length }],
    empty: { title: 'Sin tipos de clase', text: 'Crea los tipos de clase que vas a usar en el horario.', example: 'Clase grupal' },
  });
  const atencion = crudTable({
    table: 'opening_hours', rows: D.opening_hours, canEdit: admin, canDuplicate: false, canDelete: false, itemName: (r) => DOW[r.dia],
    fields: [{ name: 'dia', label: 'Día', type: 'select', required: true, options: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: DOW[d] })) }, { name: 'abre', label: 'Abre', type: 'time' }, { name: 'cierra', label: 'Cierra', type: 'time' }, { name: 'nota', label: 'Nota', type: 'text', full: true }],
    prepare: (v) => ({ ...v, dia: Number(v.dia) }),
    columns: [{ key: 'dia', label: 'Día', render: (r) => DOW[r.dia] }, { key: 'abre', label: 'Abre', render: (r) => fmtTime(hhmm(r.abre)) }, { key: 'cierra', label: 'Cierra', render: (r) => fmtTime(hhmm(r.cierra)) }, { key: 'nota', label: 'Nota' }],
  });
  const csv = () => downloadText('horario-crm-demo.csv', toCSV(D.class_blocks, [{ key: 'clase', label: 'clase', get: (b) => T.get(b.class_type_id)?.nombre }, { key: 'dia', label: 'dia (1=lunes)' }, { key: 'dia_txt', label: 'dia_nombre', get: (b) => (b.dia ? DOW[b.dia] : '') }, { key: 'hora_inicio', label: 'hora_inicio', get: (b) => hhmm(b.hora_inicio) }, { key: 'hora_fin', label: 'hora_fin', get: (b) => hhmm(b.hora_fin) }, { key: 'instructor', label: 'instructor' }, { key: 'cupo', label: 'cupo' }, { key: 'activa', label: 'activa' }, { key: 'notas', label: 'notas' }]), 'text/csv;charset=utf-8');

  return h('div', {},
    pageHeader('Horario de clases', {
      actions: [admin && h('button', { type: 'button', class: 'btn btn-primary', onclick: () => editar(null) }, '+ Agregar clase'), staff && h('button', { type: 'button', class: 'btn btn-primary', onclick: () => proponer(null) }, 'Proponer un cambio'), h('button', { type: 'button', class: 'btn', onclick: csv }, 'Exportar CSV'), h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Imprimir')],
      help: admin ? 'Toca una clase para editarla, moverla, duplicarla o eliminarla. "+ Agregar clase" crea una nueva (por ejemplo Clase grupal: elige el tipo, el día y la hora). Las franjas rayadas son huecos sin clase (valle). El conteo por hora (total de personas en el negocio) se ve en Medición → Conteo por hora. El CSV sirve para actualizar el volante.'
        : 'Aquí ves el horario vigente. Las franjas rayadas son huecos sin clase (valle). Si algo cambia, toca la clase (o "Proponer un cambio"): el administrador lo revisa y, al aprobarlo, el horario se actualiza.' }),
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: { background: 'repeating-linear-gradient(135deg,transparent 0 3px,#9aa7b8 3px 5px)', border: '1px solid #9aa7b8' } }), 'Valle: hora sin clase')),
    grilla,
    sinHorario.length ? card('Clases sin día ni hora todavía', h('p', { class: 'muted' }, 'Se muestran en el horario cuando les pongas día y hora.'), h('ul', { class: 'checklist' }, sinHorario.map((b) => h('li', {}, h('div', {}, h('strong', {}, T.get(b.class_type_id)?.nombre || 'Clase'), b.notas && h('div', { class: 'muted' }, b.notas)),
      admin ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => editar(b) }, 'Definir día y hora') : staff ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => proponer(b) }, 'Proponer día y hora') : null)))) : null,
    admin ? card('Tipos de clase', tiposTabla) : null,
    card('Horario de atención', atencion));
}
