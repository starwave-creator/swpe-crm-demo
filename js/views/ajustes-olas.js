// Ajustes › Metas por ola (solo administrador, ronda 9; cuarta meta en la ronda 10): las cuatro metas de cada ola (consultas, visitas, inscripciones y consultas por semana). Las olas NO se crean ni se borran, y de cada ola
// solo se cambian esas cuatro metas: lo hace valer la base (trigger tg_waves_solo_metas), no solo esta pantalla. Cada cambio queda en el Historial de cambios (quién, cuándo, antes y después).
import { h } from '../ui/dom.js';
import { card, dataTable } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { fmtDate } from '../lib/dates.js';

export const METAS_OLA = [
  ['meta_consultas', 'Consultas', 'Cuántas personas nuevas preguntan por el negocio durante la ola.'],
  ['meta_visitas', 'Visitas o pruebas', 'Cuántas personas vienen a conocer o probar durante la ola.'],
  ['meta_inscripciones', 'Inscripciones', 'Cuántas personas se inscriben durante la ola.'],
  ['meta_consultas_semana', 'Consultas por semana', 'Cuántas consultas se esperan cada semana de la ola. La usan el semáforo semanal, el informe semanal, la alerta "ola en rojo" y el cierre de la semana.'],
];
/** Mensaje de error si algún valor no es un número entero de 0 o más; null si todo está bien. */
export function validarMetasOla(v) {
  for (const [k, etiqueta] of METAS_OLA) {
    const n = Number(v[k]);
    if (v[k] === '' || v[k] == null || !Number.isInteger(n) || n < 0) return `${etiqueta}: escribe un número entero de 0 o más.`;
  }
  return null;
}

export async function metasOlaTab(app) {
  const olas = await app.db.list('waves', { order: ['orden'] });
  const editar = (o) => openForm({
    title: `Metas de la ola: ${o.nombre}`, size: 'md',
    intro: `Del ${fmtDate(o.fecha_inicio)} al ${fmtDate(o.fecha_fin)}. Solo se cambian estas cuatro metas; el nombre y las fechas de la ola no se tocan aquí.`,
    fields: METAS_OLA.map(([name, label, help]) => ({ name, label: `${label} (meta de la ola)`, type: 'number', integer: true, min: 0, required: true, help, validate: (val) => (Number.isInteger(Number(val)) && Number(val) >= 0 ? '' : 'Escribe un número entero de 0 o más.') })),
    values: Object.fromEntries(METAS_OLA.map(([k]) => [k, o[k]])), submitLabel: 'Guardar',
    onSubmit: async (v) => {
      const msg = validarMetasOla(v); if (msg) throw new Error(msg);
      await app.db.update('waves', o.id, Object.fromEntries(METAS_OLA.map(([k]) => [k, Number(v[k])])));
      toast(`Guardado ✔ · metas de "${o.nombre}" actualizadas.`); app.route();
    },
  });
  return card('Metas por ola', h('p', { class: 'muted' }, 'Las metas de cada ola salen en el Tablero, en el informe semanal y en el cierre de la semana. Cámbialas aquí cuando el dueño te dé los datos reales. No se pueden crear ni borrar olas.'),
    dataTable({ rows: olas, pageSize: 20, caption: 'Metas por ola', empty: { title: 'No hay olas cargadas', text: 'Las olas vienen con los datos de arranque.' },
      columns: [
        { key: 'nombre', label: 'Ola', render: (o) => h('div', {}, h('strong', {}, o.nombre), h('div', { class: 'muted' }, `${fmtDate(o.fecha_inicio)} al ${fmtDate(o.fecha_fin)}`)) },
        ...METAS_OLA.map(([k, label]) => ({ key: k, label, tipo: 'numero', valor: (o) => o[k], render: (o) => (o[k] == null ? '—' : String(o[k])) })),
        { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (o) => h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', 'data-editar-ola': o.codigo, onclick: () => editar(o) }, 'Editar metas')) },
      ] }));
}
