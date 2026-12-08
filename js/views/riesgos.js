// Riesgos (5.4): matriz editable y mapa de calor probabilidad por impacto, con fecha de última revisión.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { riskHeatmap, nivelRiesgo } from '../charts/heatmap.js';
import { fmtDate, diffDays } from '../lib/dates.js';
import { perfilOpts, nombrePerfil, codigoLink } from './_common.js';

const EST = { abierto: ['Abierto', 'amarillo'], mitigado: ['Mitigado', 'info'], cerrado: ['Cerrado', 'verde'] };
export default async function riesgos(app) {
  const admin = app.isAdmin();
  const rows = await app.db.list('risks', { order: ['orden'] });
  const ult = rows.map((r) => r.ultima_revision).filter(Boolean).sort().pop();
  const marcar = async () => {
    if (!(await confirmDialog({ title: 'Marcar como revisada', message: 'Se anotará hoy como fecha de última revisión de todos los riesgos abiertos.', confirmLabel: 'Marcar revisada' }))) return;
    try { for (const r of rows.filter((x) => x.estado !== 'cerrado')) await app.db.update('risks', r.id, { ultima_revision: app.hoy() }); toast('Revisión anotada.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); }
  };
  const tabla = crudTable({
    table: 'risks', rows, canEdit: admin, addLabel: 'Agregar riesgo', pageSize: 20, itemName: (r) => r.nombre, defaults: { estado: 'abierto', del_dueno: false, orden: rows.length + 1 },
    empty: { title: 'Sin riesgos', text: 'Anota lo que puede salir mal, qué señal lo avisa y el plan B.', example: 'Un proveedor no entrega a tiempo · Media · Alto' },
    fields: [
      { name: 'nombre', label: 'Riesgo', type: 'text', required: true, full: true, maxlength: 200 },
      { name: 'probabilidad', label: 'Probabilidad', type: 'select', required: true, options: ['baja', 'media', 'alta'] }, { name: 'impacto', label: 'Impacto', type: 'select', required: true, options: ['bajo', 'medio', 'alto'] },
      { name: 'senal', label: 'Señal que lo avisa', type: 'text', full: true }, { name: 'plan_b', label: 'Plan B', type: 'textarea', rows: 2, full: true },
      { name: 'responsable_id', label: 'Responsable', type: 'select', options: perfilOpts(app.perfiles, ['staff', 'admin', 'owner']) }, { name: 'estado', label: 'Estado', type: 'select', required: true, options: Object.entries(EST).map(([value, [label]]) => ({ value, label })) },
      { name: 'ultima_revision', label: 'Última revisión', type: 'date' }, { name: 'del_dueno', label: 'Es un riesgo que le toca al dueño', type: 'checkbox' },
    ],
    columns: [
      { key: 'informe_ref', label: 'Código', nowrap: true, render: (r) => codigoLink(r.informe_ref) || '—' },
      { key: 'nombre', label: 'Riesgo', render: (r) => h('div', {}, h('strong', {}, r.nombre), r.del_dueno && h('div', {}, badge('Del dueño', 'neutral'))) },
      { key: 'probabilidad', label: 'Prob.', render: (r) => r.probabilidad }, { key: 'impacto', label: 'Impacto', render: (r) => r.impacto },
      { key: 'n', label: 'Nivel', sortable: false, render: (r) => [badge('Bajo', 'verde'), badge('Medio', 'amarillo'), badge('Alto', 'rojo')][nivelRiesgo(r.probabilidad, r.impacto)] },
      { key: 'senal', label: 'Señal' }, { key: 'plan_b', label: 'Plan B' }, { key: 'responsable_id', label: 'Responsable', sortable: false, render: (r) => nombrePerfil(r.responsable_id) || '—' },
      { key: 'estado', label: 'Estado', render: (r) => badge(...EST[r.estado]) },
    ],
  });
  return h('div', {}, pageHeader('Riesgos', { actions: admin ? [h('button', { type: 'button', class: 'btn', onclick: marcar }, 'Marcar revisada hoy')] : [],
    help: 'La matriz del informe (5.4): para cada riesgo, qué tan probable es, cuánto daña, la señal que lo avisa y el plan B. Corrige probabilidades y estados cuando cambie la situación. El mapa de calor se actualiza solo. Revisa la matriz cada lunes y marca la fecha.' }),
    card(null, h('p', {}, h('strong', {}, 'Última revisión: '), ult ? `${fmtDate(ult)} (hace ${diffDays(ult, app.hoy())} día(s))` : 'Todavía no se revisó.')),
    card('Mapa de calor', riskHeatmap(rows)), card('Matriz de riesgos', tabla));
}
