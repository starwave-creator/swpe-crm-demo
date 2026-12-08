// Calendario y fechas (solo administrador, ronda 8, bloque 5): todos los pendientes con fecha (entregables, tareas, puertas y decisiones) en una lista con filtros, y su descarga al calendario del iPhone.
// El iPhone asigna el color por CALENDARIO, así que "Agregar todo" descarga 4 archivos .ics (uno por tipo) y se crea un calendario por cada uno. Lo que no tiene fecha no entra: va a "Sin fecha".
import { h, downloadText } from '../ui/dom.js';
import { pageHeader, card, dataTable, badge } from '../ui/table.js';
import { openModal, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { fmtDate } from '../lib/dates.js';
import { itemsDePendientes, filtrarItems, itemsSinFecha, archivosIcs, calendarioIcs, TIPOS_ICS, ORDEN_TIPOS, PERIODOS } from '../lib/ics.js';
import { nombreNegocio } from '../lib/parametros-negocio.js';

const MIME = 'text/calendar;charset=utf-8';
const TABLA = { tarea: 'tasks', entregable: 'deliverables' };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const NOMBRE_TIPO = Object.fromEntries(ORDEN_TIPOS.map((t) => [t, TIPOS_ICS[t].etiqueta]));

export const PASOS_IPHONE = [
  'En el iPhone abre Calendarios, toca "Calendarios" abajo y luego "Añadir calendario" para crear cuatro calendarios nuevos: AL Entregables, AL Tareas, AL Puertas y AL Decisiones.',
  'Toca la "i" de cada calendario y elige un color distinto para cada uno (por ejemplo azul, verde, naranja y morado). Así ves el tipo de un vistazo.',
  'Aquí, en esta pantalla, elige los filtros y toca "Agregar todo al calendario": se descargan los archivos AL-entregables.ics, AL-tareas.ics, AL-puertas.ics y AL-decisiones.ics.',
  'Abre cada archivo desde Archivos o desde el correo y, cuando el iPhone pregunte en qué calendario, elige el que tiene el mismo nombre (AL-tareas.ics va en "AL Tareas", y así los demás). Toca "Añadir todo".',
  'Si cambias una fecha, vuelve a descargar y a abrir el archivo: cada evento tiene un identificador fijo, así que se actualiza y no se duplica. (Compruébalo en tu celular la primera vez.)',
];

export default async function calendario(app, q = {}) {
  const hoy = app.hoy();
  const tipo = ['todos', ...ORDEN_TIPOS].includes(q.tipo) ? q.tipo : 'todos', periodo = PERIODOS.some(([k]) => k === q.periodo) ? q.periodo : 'todo', soloPend = q.pend !== '0';
  const ir = (patch) => { const p = new URLSearchParams({ tipo, periodo, pend: soloPend ? '1' : '0', ...patch }); location.hash = '#/calendario?' + p; };
  const D = await loadTables(app.db, { tasks: {}, deliverables: {}, gates: { order: ['numero'] }, decisions: {} });
  const nombre = (id) => String((app.perfiles.find((p) => p.id === id) || {}).full_name || '').replace(/\s*\(demo\)/i, '');
  const todos = itemsDePendientes({ tareas: D.tasks, entregables: D.deliverables, puertas: D.gates, decisiones: D.decisions, nombre });
  const lista = filtrarItems(todos, { tipo, periodo, soloPendientes: soloPend, hoy });
  const sinFecha = itemsSinFecha(todos, { soloPendientes: soloPend }).filter((i) => tipo === 'todos' || i.tipo === tipo);
  const ahora = () => new Date().toISOString();

  const descargarTodo = async () => {
    const archivos = archivosIcs(lista, { ahora: ahora(), negocio: nombreNegocio(app.params) });
    if (!archivos.length) return toast('No hay nada con fecha para agregar con estos filtros.', 'error');
    try {
      for (const a of archivos) { downloadText(a.archivo, a.texto, MIME); await pausa(350); }
      toast(`Descargado ✔ · ${archivos.map((a) => `${a.archivo} (${a.n})`).join(', ')}`, 'ok', 9000);
    } catch (e) { toast('No se pudo descargar: ' + friendlyError(e), 'error'); }
  };
  const descargarUno = (it) => {
    const nombreArch = `AL-${it.tipo}-${it.id}.ics`.replace(/[^\w.-]/g, '');
    try { downloadText(nombreArch, calendarioIcs(it.tipo, [it], { ahora: ahora(), negocio: nombreNegocio(app.params) }), MIME); toast(`Descargado ✔ · ${nombreArch}`); } catch (e) { toast(`No se pudo descargar ${nombreArch}: ${friendlyError(e)}`, 'error'); }
  };
  const ponerFecha = async (it, valor) => {
    if (!valor) return toast('Elige una fecha primero.', 'error');
    try { await app.db.update(TABLA[it.tipo], it.id, { fecha_limite: valor }); toast(`Guardado ✔ · ${it.titulo}: ${fmtDate(valor)}.`); app.route(); } catch (e) { toast(friendlyError(e), 'error'); }
  };
  const comoUsarlo = () => openModal({ title: 'Cómo agregar los pendientes al calendario del iPhone', size: 'lg', content: h('div', { id: 'guia-calendario' }, h('ol', {}, PASOS_IPHONE.map((p) => h('li', {}, p))), h('p', { class: 'muted' }, 'La guía completa está en docs/CALENDARIO_IPHONE.md.')), actions: [{ label: 'Entendido', variant: 'primary' }] });

  const cuentaTipos = ORDEN_TIPOS.map((t) => [t, lista.filter((i) => i.tipo === t).length]).filter(([, n]) => n);
  const filtros = h('div', { class: 'filters' },
    h('div', { class: 'field' }, h('label', { for: 'cal-tipo' }, 'Tipo'), h('select', { id: 'cal-tipo', onchange: (e) => ir({ tipo: e.target.value }) }, [['todos', 'Todos'], ...ORDEN_TIPOS.map((t) => [t, TIPOS_ICS[t].plural[0].toUpperCase() + TIPOS_ICS[t].plural.slice(1)])].map(([k, l]) => h('option', { value: k, selected: k === tipo }, l)))),
    h('div', { class: 'field' }, h('label', { for: 'cal-periodo' }, 'Periodo'), h('select', { id: 'cal-periodo', onchange: (e) => ir({ periodo: e.target.value }) }, PERIODOS.map(([k, l]) => h('option', { value: k, selected: k === periodo }, l)))),
    h('div', { class: 'field field-check' }, h('label', { for: 'cal-pend' }, h('input', { id: 'cal-pend', type: 'checkbox', checked: soloPend, onchange: (e) => ir({ pend: e.target.checked ? '1' : '0' }) }), ' Solo pendientes')));

  const tabla = dataTable({ rows: lista, pageSize: 25, caption: 'Pendientes con fecha', codigo: (i) => i.fecha, filaId: (i) => `${i.tipo}-${i.id}`,
    rowClass: (i) => (i.pendiente && i.fecha < hoy ? 'row-bad' : ''), empty: { title: 'No hay pendientes con fecha con estos filtros', text: 'Cambia el tipo, el periodo o quita "Solo pendientes".', example: 'Todos · Todo · Solo pendientes' },
    columns: [
      { key: 'tipo', label: 'Tipo', valor: (i) => NOMBRE_TIPO[i.tipo], render: (i) => badge(NOMBRE_TIPO[i.tipo], { entregable: 'info', tarea: 'neutral', puerta: 'amarillo', decision: 'verde' }[i.tipo]) },
      { key: 'titulo', label: 'Qué', valor: (i) => i.titulo, render: (i) => h('div', {}, h('strong', {}, i.titulo), i.nota ? h('div', { class: 'muted' }, i.nota) : null) },
      { key: 'fecha', label: 'Fecha', tipo: 'fecha', valor: (i) => i.fecha, nowrap: true, render: (i) => h('span', {}, fmtDate(i.fecha), i.pendiente && i.fecha < hoy ? ' ⚠ vencido' : '') },
      { key: 'responsable', label: 'Responsable', valor: (i) => i.responsable }, { key: 'estado', label: 'Estado', valor: (i) => i.estado },
      { key: 'a', label: '', sortable: false, class: 'right', render: (i) => h('button', { type: 'button', class: 'btn btn-sm', 'data-agregar-uno': `${i.tipo}-${i.id}`, onclick: () => descargarUno(i) }, 'Agregar al calendario') },
    ] });
  const tablaSin = dataTable({ rows: sinFecha, pageSize: 15, dense: true, caption: 'Sin fecha', filaId: (i) => `${i.tipo}-${i.id}`, empty: { title: 'Todo tiene fecha', text: 'Lo que no tenga fecha aparecerá aquí para ponérsela.' },
    columns: [
      { key: 'tipo', label: 'Tipo', valor: (i) => NOMBRE_TIPO[i.tipo], render: (i) => badge(NOMBRE_TIPO[i.tipo], i.tipo === 'entregable' ? 'info' : 'neutral') },
      { key: 'titulo', label: 'Qué', valor: (i) => i.titulo, render: (i) => h('strong', {}, i.titulo) }, { key: 'responsable', label: 'Responsable', valor: (i) => i.responsable },
      { key: 'f', label: 'Ponle fecha', sortable: false, render: (i) => { const inp = h('input', { type: 'date', 'aria-label': `Fecha de ${i.titulo}`, 'data-fecha-sin': `${i.tipo}-${i.id}` }); return h('div', { class: 'btn-row' }, inp, h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-guardar-fecha': `${i.tipo}-${i.id}`, onclick: () => ponerFecha(i, inp.value) }, 'Guardar fecha')); } },
    ] });

  return h('div', {},
    pageHeader('Calendario y fechas', { subtitle: 'Lo pendiente con fecha, para llevarlo al calendario del iPhone', actions: [h('button', { type: 'button', class: 'btn', id: 'cal-como', onclick: comoUsarlo }, 'Cómo usarlo')], help: 'Aquí ves, en una sola lista, los entregables, las tareas, las puertas y las decisiones que tienen fecha. "Agregar al calendario" baja un archivo con ese evento; "Agregar todo al calendario" baja un archivo por tipo (así el iPhone les pone un color distinto a cada uno). Lo que no tiene fecha no entra: ponle fecha en la lista "Sin fecha". Las puertas y las decisiones siempre tienen fecha.' }),
    filtros,
    card(null, h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'cal-todo', disabled: !lista.length, onclick: descargarTodo }, 'Agregar todo al calendario'),
      h('span', { id: 'cal-resumen', class: 'muted' }, lista.length ? `${lista.length} evento${lista.length === 1 ? '' : 's'}: ${cuentaTipos.map(([t, n]) => `${n} ${n === 1 ? TIPOS_ICS[t].etiqueta.toLowerCase() : TIPOS_ICS[t].plural}`).join(' · ')}. ${cuentaTipos.length === 1 ? 'Se descarga 1 archivo' : `Se descargan ${cuentaTipos.length} archivos`}.` : 'No hay nada con fecha con estos filtros.')),
      h('p', { class: 'muted' }, 'Las alarmas avisan 1 día antes (entregables, tareas y puertas) y 3 días antes (decisiones). Los archivos no llevan datos personales de socios.'), tabla),
    card('Sin fecha', h('p', { class: 'muted' }, 'Estas tareas y entregables no tienen fecha, así que no entran a los archivos. Ponle fecha aquí mismo.'), tablaSin));
}
