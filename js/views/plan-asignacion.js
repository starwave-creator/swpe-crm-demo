// Plan de trabajo, pestaña "Asignación y carga" (solo admin): asignación sugerida por frente con vista previa, vista de carga por persona,
// semana y día, y asignación masiva con "Desde". Todo es editable después tarea por tarea (menos los compromisos del plan del admin).
import { h } from '../ui/dom.js';
import { card, dataTable, badge } from '../ui/table.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { conservarVista } from '../ui/vista.js';
import { fmtDay, fmtDate } from '../lib/dates.js';
import { proponerAsignacion, cargaPorPersona, personasRecepcion, excesoRecepcion } from '../lib/asignacion.js';
import { codigoLink, tareaLink } from './_common.js';

export default function vistaAsignacion({ app, D, hoy }) {
  const root = h('div', {});
  const F = new Map(D.fronts.map((f) => [f.id, f]));
  const nombre = (id) => (id ? app.persona(id).replace(' (demo)', '') : 'Sin asignar');
  const estado = { frente: '', propuesta: null, masivaFrente: '', desde: '', persona: '', sel: new Set() };

  async function aplicar(filas) {
    let n = 0, fallos = 0;
    for (const f of filas) { try { await app.db.update('tasks', f.tarea.id, { responsable_id: f.responsable_id }); n++; } catch (e) { fallos++; console.error(e); } }
    toast(`Guardado ✔ · ${n} tarea(s) asignadas${fallos ? `; ${fallos} no se pudieron cambiar (los compromisos del plan no cambian de responsable)` : ''}.`, fallos ? 'error' : 'ok');
    app.route();
  }

  function bloqueSugerida() {
    const delFrente = (t) => !estado.frente || t.front_id === estado.frente;
    const maxDia = Number(app.params.max_tareas_dia_recepcion ?? 2);
    const verPropuesta = () => { estado.propuesta = proponerAsignacion({ tareas: D.tasks.filter(delFrente), perfiles: app.perfiles, maxPorDia: maxDia }); pintar(); };
    const prop = estado.propuesta;
    const aAsignar = prop ? prop.filter((p) => p.responsable_id) : [];
    return card('Asignación sugerida por frente', h('p', { class: 'muted' }, 'Recepción y hoja: Camila y Mateo, equilibrado por semana y por día. Lo que hace el proveedor y toda tarea tuya: Admin (compromisos del plan). Decisiones: Dueño, sin carga de trabajo. Coordinación general, instructores y lo "a nombrar": sin asignar. Comercial nunca recibe asignación automática. Solo se proponen las tareas que aún no tienen responsable.'),
      h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'as-frente' }, 'Frente'), h('select', { id: 'as-frente', onchange: (e) => { estado.frente = e.target.value; estado.propuesta = null; pintar(); } }, h('option', { value: '' }, 'Todos los frentes'), D.fronts.map((f) => h('option', { value: f.id, selected: f.id === estado.frente }, f.nombre)))),
        h('div', { class: 'field' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-primary', id: 'as-ver', onclick: verPropuesta }, 'Ver propuesta'))),
      prop && (prop.length ? h('div', {}, h('p', { id: 'as-resumen' }, h('strong', {}, `${aAsignar.length} tarea(s) se asignarían`), ` · ${prop.length - aAsignar.length} quedan sin asignar.`),
        dataTable({ rows: prop, pageSize: 12, dense: true, caption: 'Vista previa de la asignación', codigo: (r) => r.tarea.codigo, columns: [
          { key: 'cod', label: 'Código', valor: (r) => r.tarea.codigo, tipo: 'codigo', render: (r) => tareaLink(r.tarea) }, { key: 'titulo', label: 'Tarea', valor: (r) => r.tarea.titulo, render: (r) => r.tarea.titulo },
          { key: 'fecha', label: 'Fecha', tipo: 'fecha', valor: (r) => r.tarea.fecha_limite, render: (r) => fmtDay(r.tarea.fecha_limite), nowrap: true },
          { key: 'quien', label: 'Responsable propuesto', valor: (r) => nombre(r.responsable_id), render: (r) => (r.responsable_id ? h('strong', {}, nombre(r.responsable_id)) : h('span', { class: 'muted' }, 'Sin asignar')) },
          { key: 'motivo', label: 'Motivo', sortable: false, render: (r) => h('span', {}, r.advertencia ? '⚠ ' : '', r.motivo, r.etiqueta ? h('span', { class: 'etq-mini' }, r.etiqueta) : null) }] }),
        h('div', { class: 'btn-row', style: { marginTop: '.6rem' } }, h('button', { type: 'button', class: 'btn btn-primary', id: 'as-aplicar', disabled: !aAsignar.length, onclick: async () => { if (await confirmDialog({ title: 'Aplicar la asignación sugerida', message: `Se asignarán ${aAsignar.length} tarea(s). Después puedes cambiar cada una. ¿Aplicar?`, confirmLabel: 'Sí, aplicar' })) aplicar(aAsignar); } }, 'Aplicar asignación sugerida'),
          h('button', { type: 'button', class: 'btn', onclick: () => { estado.propuesta = null; pintar(); } }, 'Descartar'))) : h('p', { class: 'muted' }, 'No hay tareas sin responsable en este frente.')));
  }

  function bloqueCarga() {
    const c = cargaPorPersona({ tareas: D.tasks, perfiles: app.perfiles, hoy });
    const cel = (m) => { const x = m && m.abiertas ? m : null; return x ? h('span', {}, String(x.abiertas), x.vencidas ? h('span', { class: 'trend-down' }, ` (${x.vencidas} vencidas)`) : '') : '—'; };
    const tabla = (cols, getter, etiqueta) => h('div', { class: 'table-scroll', 'data-fk': 'carga-' + etiqueta }, h('table', { class: 'table dense' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Persona'), cols.map((k) => h('th', { scope: 'col' }, etiqueta === 'semana' ? 'Sem. ' + fmtDay(k) : fmtDay(k))), h('th', { scope: 'col' }, 'Total'))),
      h('tbody', {}, c.filas.map((f) => h('tr', {}, h('th', { scope: 'row' }, nombre(f.persona.id), h('div', { class: 'muted' }, f.persona.cargo || '')), cols.map((k) => h('td', { 'data-label': fmtDay(k) }, cel(getter(f).get(k)))), h('td', {}, h('strong', {}, String(f.total), f.vencidas ? ` · ${f.vencidas} vencidas` : '')))))));
    const diasVisibles = c.dias.filter((d) => d >= hoy && d <= fmtLimite(hoy, 14));
    const maxDia = Number(app.params.max_tareas_dia_recepcion ?? 2);
    const exceso = excesoRecepcion({ tareas: D.tasks, entregables: D.deliverables || [], perfiles: app.perfiles, maxPorDia: maxDia });
    return card('Carga de trabajo', h('p', { class: 'muted' }, 'Tareas abiertas por persona (las decisiones del dueño no cuentan). En rojo, las vencidas. Sirve para ver quién está sobrecargado.'),
      exceso.length ? h('div', { class: 'alert alert-amarillo', role: 'alert', id: 'exceso-recepcion' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, `Más de ${maxDia} cosas en un día para Recepción`), h('ul', {}, exceso.slice(0, 8).map((e) => h('li', {}, `${nombre(e.persona.id)}: ${e.n} el ${fmtDate(e.fecha)}`))), h('p', { class: 'muted' }, 'El máximo se cambia en Ajustes (max_tareas_dia_recepcion). Reasigna o mueve alguna.'))) : null,
      h('h3', {}, 'Por semana'), c.semanas.length ? tabla(c.semanas, (f) => f.semanas, 'semana') : h('p', { class: 'muted' }, 'Todavía no hay tareas asignadas.'),
      h('h3', {}, 'Por día (próximos 14 días)'), diasVisibles.length ? tabla(diasVisibles, (f) => f.dias, 'dia') : h('p', { class: 'muted' }, 'No hay tareas asignadas en los próximos 14 días.'));
  }

  function bloqueMasiva() {
    const abiertas = D.tasks.filter((t) => t.estado !== 'hecho' && (!estado.masivaFrente || t.front_id === estado.masivaFrente)).sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true }));
    const gente = app.perfiles.filter((p) => p.active && p.role !== 'owner');
    const aplicables = [...estado.sel].map((id) => D.tasks.find((t) => t.id === id)).filter((t) => t && (!estado.desde || (t.fecha_limite && t.fecha_limite >= estado.desde)));
    const bloqueadas = aplicables.filter((t) => t.compromiso_plan && t.responsable_id);
    return card('Asignación masiva', h('p', { class: 'muted' }, 'Marca varias tareas, elige a la persona y, si quieres, "Desde": solo se asignan las que tienen fecha límite desde ese día.'),
      h('div', { class: 'filters' },
        h('div', { class: 'field' }, h('label', { for: 'am-frente' }, 'Frente'), h('select', { id: 'am-frente', onchange: (e) => { estado.masivaFrente = e.target.value; pintar(); } }, h('option', { value: '' }, 'Todos'), D.fronts.map((f) => h('option', { value: f.id, selected: f.id === estado.masivaFrente }, f.nombre)))),
        h('div', { class: 'field' }, h('label', { for: 'am-persona' }, 'Asignar a'), h('select', { id: 'am-persona', onchange: (e) => { estado.persona = e.target.value; } }, h('option', { value: '' }, 'Elige a una persona'), gente.map((p) => h('option', { value: p.id, selected: p.id === estado.persona }, app.persona(p.id).replace(' (demo)', ''))))),
        h('div', { class: 'field' }, h('label', { for: 'am-desde' }, 'Desde (fecha límite)'), h('input', { id: 'am-desde', type: 'date', value: estado.desde, onchange: (e) => { estado.desde = e.target.value; pintar(); } })),
        h('div', { class: 'field' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-primary', id: 'am-asignar', onclick: async () => {
          if (!estado.persona) return toast('Elige a la persona.', 'error');
          const lista = aplicables.filter((t) => !(t.compromiso_plan && t.responsable_id));
          if (!lista.length) return toast('No hay tareas para asignar con esa selección.', 'error');
          if (!(await confirmDialog({ title: 'Asignar tareas', message: `Se asignarán ${lista.length} tarea(s) a ${nombre(estado.persona)}${bloqueadas.length ? `; ${bloqueadas.length} compromiso(s) del plan no cambian de responsable` : ''}.`, confirmLabel: 'Sí, asignar' }))) return;
          estado.sel = new Set(); aplicar(lista.map((t) => ({ tarea: t, responsable_id: estado.persona })));
        } }, `Asignar ${aplicables.length} seleccionada(s)`))),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { abiertas.forEach((t) => estado.sel.add(t.id)); pintar(); } }, 'Marcar todas las visibles'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { estado.sel = new Set(); pintar(); } }, 'Quitar marcas')),
      h('div', { class: 'table-scroll', 'data-fk': 'masiva', style: { maxHeight: '22rem' } }, h('table', { class: 'table dense' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Código'), h('th', {}, 'Tarea'), h('th', {}, 'Fecha'), h('th', {}, 'Responsable'))),
        h('tbody', {}, abiertas.map((t) => h('tr', {}, h('td', {}, h('input', { type: 'checkbox', 'aria-label': 'Marcar ' + t.codigo, checked: estado.sel.has(t.id), onchange: (e) => { if (e.target.checked) estado.sel.add(t.id); else estado.sel.delete(t.id); pintar(); } })),
          h('td', { class: 'nowrap' }, t.codigo), h('td', {}, t.titulo, t.compromiso_plan && h('span', { class: 'badge badge-info', title: 'Compromiso del plan: el responsable no cambia' }, ' 🔒')), h('td', { class: 'nowrap' }, fmtDate(t.fecha_limite)), h('td', {}, nombre(t.responsable_id))))))));
  }
  const fmtLimite = (hoy0, n) => { const d = new Date(Date.parse(hoy0 + 'T00:00:00Z') + n * 864e5); return d.toISOString().slice(0, 10); };

  function pintar() { conservarVista(root, () => root.replaceChildren(bloqueSugerida(), bloqueCarga(), bloqueMasiva())); }
  root.replaceChildren(bloqueSugerida(), bloqueCarga(), bloqueMasiva());
  return root;
}
