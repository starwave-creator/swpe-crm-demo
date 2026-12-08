// Elección del responsable único: candidatos, criterios con peso editable, puntaje de 1 a 5 y puntaje ponderado.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { puntajeCandidato } from '../lib/calc.js';
import { fmtDate } from '../lib/dates.js';
import { fmtDec } from '../lib/money.js';

export default async function responsable(app) {
  const admin = app.isAdmin();
  const D = await loadTables(app.db, { candidates: {}, criteria: { order: ['orden'] }, scores: {} });
  const P = app.params;
  const puntajesDe = (c) => Object.fromEntries(D.scores.filter((s) => s.candidate_id === c.id).map((s) => [s.criterion_id, s.puntaje]));
  const ranking = D.candidates.map((c) => ({ c, total: puntajeCandidato(puntajesDe(c), D.criteria) })).sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  const err = (e) => toast(friendlyError(e), 'error');

  const setPuntaje = async (c, cr, val) => {
    try {
      const ex = D.scores.find((s) => s.candidate_id === c.id && s.criterion_id === cr.id);
      const puntaje = val === '' ? null : Number(val);
      if (ex) await app.db.update('scores', ex.id, { puntaje }); else await app.db.insert('scores', { candidate_id: c.id, criterion_id: cr.id, puntaje });
      app.route();
    } catch (e) { err(e); }
  };
  const editCand = (c) => openForm({ title: c ? 'Editar candidato' : 'Agregar candidato', fields: [{ name: 'nombre', label: 'Nombre', type: 'text', required: true, maxlength: 80 }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true }], values: c || {},
    onSubmit: async (v) => { if (c) await app.db.update('candidates', c.id, v); else await app.db.insert('candidates', v); toast('Guardado.'); app.route(); } });
  const editCrit = (c) => openForm({ title: c ? 'Editar criterio' : 'Agregar criterio', intro: c?.sugerido ? 'Este criterio es sugerido; puedes cambiarlo o quitarlo.' : undefined, fields: [{ name: 'nombre', label: 'Criterio', type: 'text', required: true, maxlength: 80 }, { name: 'peso', label: 'Peso', type: 'number', required: true, min: 0, step: '0.5', help: 'Mientras más alto, más pesa en el puntaje.' }], values: c || { peso: 1 },
    onSubmit: async (v) => { if (c) await app.db.update('criteria', c.id, { ...v, sugerido: false }); else await app.db.insert('criteria', { ...v, sugerido: false, orden: D.criteria.length + 1 }); toast('Guardado.'); app.route(); } });
  const borrar = async (tabla, row, texto) => { if (!(await confirmDialog({ title: 'Borrar', message: texto, danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove(tabla, row.id); app.route(); } catch (e) { err(e); } };
  const decidir = () => openForm({ title: 'Decisión del responsable único', fields: [{ name: 'elegido', label: 'Responsable elegido', type: 'select', required: true, options: D.candidates.map((c) => ({ value: c.nombre, label: c.nombre })), full: true }, { name: 'fecha', label: 'Fecha de la decisión', type: 'date', required: true, default: app.hoy() }], values: { elegido: P.responsable_elegido, fecha: P.responsable_fecha || app.hoy() },
    onSubmit: async (v) => { const sets = await app.db.list('settings'); for (const [k, val] of [['responsable_elegido', v.elegido], ['responsable_fecha', v.fecha]]) { const s = sets.find((x) => x.clave === k); if (s) await app.db.update('settings', s.id, { valor: val }); } await app.refreshParams(); toast('Decisión guardada.'); app.route(); } });

  const tabla = D.candidates.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Candidato'), ...D.criteria.map((cr) => h('th', { scope: 'col' }, cr.nombre, h('div', { class: 'muted' }, 'peso ', cr.peso), cr.sugerido && h('div', {}, badge('sugerido', 'neutral')), admin && h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editCrit(cr) }, 'Editar'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrar('criteria', cr, `¿Borrar el criterio "${cr.nombre}" y sus puntajes?`) }, '✕')))), h('th', { scope: 'col' }, 'Puntaje ponderado'))),
    h('tbody', {}, ranking.map(({ c, total }, i) => { const pt = puntajesDe(c); return h('tr', {}, h('td', { 'data-label': 'Candidato' }, h('strong', {}, c.nombre), c.notas && h('div', { class: 'muted' }, c.notas), admin && h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editCand(c) }, 'Editar'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrar('candidates', c, `¿Borrar a ${c.nombre}?`) }, 'Borrar'))),
      ...D.criteria.map((cr) => h('td', { 'data-label': cr.nombre }, admin ? h('select', { 'aria-label': `${c.nombre}: ${cr.nombre}`, onchange: (e) => setPuntaje(c, cr, e.target.value) }, ['', 1, 2, 3, 4, 5].map((v) => h('option', { value: v, selected: String(pt[cr.id] ?? '') === String(v) }, v === '' ? '—' : v))) : (pt[cr.id] ?? '—'))),
      h('td', { 'data-label': 'Puntaje ponderado' }, h('strong', {}, total == null ? '—' : fmtDec(total, 2)), i === 0 && total != null && badge('Mejor puntaje', 'verde'))); })))) : h('p', { class: 'muted' }, 'Aún no hay candidatos. Agrega a las personas que podrían ser el responsable único.');
  return h('div', {}, pageHeader('Elección del responsable único', { actions: admin ? [h('button', { type: 'button', class: 'btn btn-primary', onclick: () => editCand(null) }, '+ Agregar candidato'), h('button', { type: 'button', class: 'btn', onclick: () => editCrit(null) }, '+ Agregar criterio')] : [],
    help: 'Pon a cada candidato un puntaje de 1 a 5 en cada criterio. El puntaje ponderado usa los pesos (los puedes cambiar). Los criterios marcados "sugerido" los propone la herramienta: cámbialos o quítalos. El puntaje ayuda a decidir, pero la decisión la toma el dueño: regístrala abajo.' }),
    card('Candidatos y criterios', tabla), card('Decisión', h('p', {}, P.responsable_elegido ? h('span', {}, h('strong', {}, 'Responsable elegido: '), P.responsable_elegido, ' · ', fmtDate(P.responsable_fecha)) : 'Todavía no se eligió al responsable. La regla por defecto de esta decisión está en "Puertas y decisiones".'), admin && h('button', { type: 'button', class: 'btn btn-primary', onclick: decidir, disabled: !D.candidates.length }, 'Registrar decisión')));
}
