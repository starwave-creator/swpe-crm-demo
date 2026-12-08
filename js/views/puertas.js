// Puertas de decisión (1.4) y decisiones del dueño (1.6) con regla por defecto y cuenta regresiva. Solo admin y dueño.
import { h } from '../ui/dom.js';
import { pageHeader, card, tabs, badge, semBadge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { openForm } from '../ui/form.js';
import { toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { fmtDate, diffDays } from '../lib/dates.js';
import { ayudaItem, codigoLink, anclaBadge, anclaCampo } from './_common.js';
import { bloqueDiasLlenos, datosHoja, evaluar } from './_hoja-ui.js';
import { configHoja } from '../lib/hoja.js';
import { addDays } from '../lib/dates.js';

export default async function puertas(app, q) {
  const admin = app.isAdmin(), tab = q.tab === 'decisiones' ? 'decisiones' : 'puertas', hoy = app.hoy();
  const D = await loadTables(app.db, { gates: { order: ['numero'] }, gate_items: { order: ['orden'] }, decisions: { order: ['fecha_limite'] }, prospects: {}, headcount_counts: {}, evidence_files: {} });
  const datos = datosHoja(D.prospects, D.headcount_counts, D.evidence_files);
  const toggle = async (it, on) => { try { await app.db.update('gate_items', it.id, { hecho: on }); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const editarPuerta = (g) => openForm({ title: `Puerta ${g.numero}: ${g.nombre}`, fields: [{ name: 'fecha', label: 'Fecha', type: 'date', required: true }, anclaCampo(), { name: 'semaforo', label: 'Semáforo de la puerta', type: 'select', options: [{ value: 'verde', label: 'Verde: adelante' }, { value: 'amarillo', label: 'Amarillo: con ajustes' }, { value: 'rojo', label: 'Rojo: no se avanza' }] }, { name: 'si_no_esta', label: 'Si no está listo', type: 'textarea', rows: 2, full: true }, { name: 'notas', label: 'Notas de la decisión', type: 'textarea', rows: 2, full: true }], values: g,
    onSubmit: async (v) => { await app.db.update('gates', g.id, v); toast('Guardado ✔ · puerta actualizada.'); app.route(); } });
  const agregarItem = (g) => openForm({ title: 'Agregar punto a la puerta', fields: [{ name: 'texto', label: 'Qué debe estar listo', type: 'text', required: true, full: true }], onSubmit: async (v) => { await app.db.insert('gate_items', { ...v, gate_id: g.id, hecho: false, orden: D.gate_items.length + 1 }); app.route(); } });
  const cuenta = (f) => { const n = diffDays(hoy, f); return n < 0 ? [`vencida hace ${-n} día${-n > 1 ? 's' : ''}`, 'rojo'] : n === 0 ? ['vence hoy', 'amarillo'] : [`faltan ${n} día${n > 1 ? 's' : ''}`, n <= 2 ? 'amarillo' : 'verde']; };

  let cuerpo;
  if (tab === 'puertas') {
    cuerpo = h('div', {}, D.gates.map((g) => {
      const items = D.gate_items.filter((i) => i.gate_id === g.id), ok = items.filter((i) => i.hecho).length, [t, s] = cuenta(g.fecha);
      return card(null, h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, `Puerta ${g.numero}: ${g.nombre} `, codigoLink(g.informe_ref, `(${g.informe_ref})`)), g.ayuda && h('p', { class: 'ayuda-item' }, ayudaItem(g.ayuda, g.informe_ref)), h('p', { class: 'muted' }, fmtDate(g.fecha), ' ', anclaBadge(g.ancla), ' · ', h('span', { class: 'countdown' }, g.fecha < hoy ? 'pasó hace ' + -diffDays(hoy, g.fecha) + ' día(s)' : t))),
        h('div', { class: 'page-actions' }, g.semaforo ? semBadge(g.semaforo) : badge('Sin decidir', 'neutral'), admin && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editarPuerta(g) }, 'Editar puerta'))),
        h('p', {}, `${ok} de ${items.length} puntos listos`), h('ul', { class: 'checklist' }, items.map((i) => h('li', {}, h('input', { type: 'checkbox', id: 'gi-' + i.id, checked: i.hecho, disabled: !admin, onchange: (e) => toggle(i, e.target.checked) }), h('label', { for: 'gi-' + i.id, style: { flex: 1 } }, i.texto, i.ayuda && h('div', { class: 'muted ayuda-item' }, ayudaItem(i.ayuda, i.informe_ref)), /^dias_llenos:/.test(i.calculo || '') && bloqueDiasLlenos(evaluar(app.params, datos, (() => { const c = configHoja(app.params), minimo = Number(i.calculo.split(':')[1]), ini = c.iniCon && c.iniSeg ? (c.iniCon < c.iniSeg ? c.iniCon : c.iniSeg) : c.iniSeg, tope = addDays(ini, minimo - 1), previo = addDays(g.fecha, -1); return { hoy, desdeFecha: ini, hastaFecha: previo < tope ? previo : tope, minimo }; })()), { verPendientes: admin }))))),
        admin && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => agregarItem(g) }, '+ Agregar punto'),
        h('p', { class: 'muted', style: { marginTop: '.6rem' } }, h('strong', {}, 'Si no está listo: '), g.si_no_esta || '—'), g.notas && h('p', {}, h('strong', {}, 'Decisión: '), g.notas));
    }));
  } else {
    cuerpo = crudTable({ table: 'decisions', rows: D.decisions, canEdit: admin, addLabel: 'Agregar decisión', canDuplicate: false, itemName: (d) => d.titulo, defaults: { estado: 'pendiente', orden: D.decisions.length + 1 }, pageSize: 20,
      rowClass: (d) => (d.estado !== 'resuelta' && d.fecha_limite < hoy ? 'row-warn' : d.estado === 'resuelta' ? 'row-done' : ''),
      empty: { title: 'Sin decisiones', text: 'Anota cada decisión del dueño con su fecha límite y la regla que se aplica si no se decide.', example: 'Aprobar el material impreso · 20/03 · se usa la versión actual' },
      fields: [{ name: 'titulo', label: 'Decisión', type: 'text', required: true, full: true }, { name: 'fecha_limite', label: 'Fecha límite', type: 'date', required: true }, anclaCampo(), { name: 'estado', label: 'Estado', type: 'select', required: true, options: [{ value: 'pendiente', label: 'Pendiente' }, { value: 'resuelta', label: 'Resuelta' }] },
        { name: 'regla_defecto', label: 'Si no se decide, se aplica', type: 'textarea', rows: 2, full: true }, { name: 'resolucion', label: 'Qué se decidió', type: 'textarea', rows: 2, full: true }, { name: 'resuelta_en', label: 'Fecha en que se decidió', type: 'date' }, { name: 'nota', label: 'Nota', type: 'text', full: true }],
      extraActions: (d) => (d.estado !== 'resuelta' ? [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => openForm({ title: 'Registrar decisión', intro: d.titulo, fields: [{ name: 'resolucion', label: 'Qué se decidió', type: 'textarea', rows: 3, required: true, full: true }, { name: 'resuelta_en', label: 'Fecha', type: 'date', default: hoy, required: true }], onSubmit: async (v) => { await app.db.update('decisions', d.id, { ...v, estado: 'resuelta' }); toast('Guardado ✔ · decisión registrada.'); app.route(); } }) }, 'Resolver')] : []),
      columns: [
        { key: 'titulo', label: 'Decisión', render: (d) => h('div', {}, h('strong', {}, d.titulo, ' ', codigoLink(d.informe_ref, `(${d.informe_ref})`)), d.nota && h('div', { class: 'muted' }, d.nota), d.ayuda && h('div', { class: 'muted ayuda-item' }, ayudaItem(d.ayuda, d.informe_ref)), d.resolucion && h('div', {}, h('strong', {}, 'Se decidió: '), d.resolucion)) },
        { key: 'fecha_limite', label: 'Fecha límite', render: (d) => h('div', {}, fmtDate(d.fecha_limite), h('div', {}, anclaBadge(d.ancla))), nowrap: true },
        { key: 'c', label: 'Cuenta regresiva', sortable: false, render: (d) => { if (d.estado === 'resuelta') return badge('Resuelta', 'verde'); const [t, s] = cuenta(d.fecha_limite); return h('div', {}, semBadge(s, t), d.fecha_limite < hoy && h('div', { class: 'trend-down' }, 'Se aplica la regla por defecto')); } },
        { key: 'regla_defecto', label: 'Si no se decide, se aplica' },
      ] });
  }
  return h('div', {}, pageHeader('Puertas y decisiones', { help: 'Cinco puertas cortas (15 minutos cada una, mirando el semáforo) y las decisiones que le tocan al dueño. Cada decisión tiene fecha límite y una regla por defecto: si pasa la fecha sin decidir, se aplica esa regla para que el silencio no frene el plan.' }),
    tabs([['puertas', 'Puertas de decisión'], ['decisiones', 'Decisiones del dueño']], tab, (t) => { location.hash = '#/puertas' + (t === 'decisiones' ? '?tab=decisiones' : ''); }), cuerpo);
}
