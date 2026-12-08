// Tabla editable genérica: agregar, editar, duplicar y borrar con diálogos propios. Solo el admin ve los botones;
// la seguridad real la hace la base de datos (RLS).
import { h } from './dom.js';
import { dataTable } from './table.js';
import { openForm } from './form.js';
import { confirmDialog, toast, friendlyError } from './modal.js';
import { app } from '../app.js';
import { menuAcciones, menuItem } from './menu.js';

/**
 * opts: { table, rows, columns, fields, canEdit, addLabel, empty, defaults, onChanged, prepare(values, existing)->values,
 *         extraActions(row)->[Node], itemName(row)->string, pageSize, canDelete, canDuplicate, formTitle, rowClass, afterSave }
 */
export function crudTable(opts) {
  const { table, rows, columns, fields, canEdit = app.isAdmin(), canDelete = true, canDuplicate = true, onChanged = () => app.route(), pageSize = 25 } = opts;
  const name = opts.itemName || ((r) => r.nombre || r.titulo || r.necesidad || r.texto || 'este registro');

  const save = (existing, dup) => (values) => {
    const v = opts.prepare ? opts.prepare(values, existing) : values;
    return (existing && !dup ? app.db.update(table, existing.id, v) : app.db.insert(table, { ...opts.defaults, ...v })).then(async (r) => {
      toast(existing && !dup ? 'Guardado ✔' : 'Guardado ✔ · agregado.');
      if (opts.afterSave) await opts.afterSave(r, existing);
      onChanged();
      return r;
    });
  };
  const openEdit = (row, dup) => openForm({
    title: dup ? 'Duplicar' : row ? 'Editar' : (opts.addLabel || 'Agregar'),
    fields: typeof fields === 'function' ? fields(row) : fields,
    values: row ? { ...row, ...(dup && opts.dupPatch ? opts.dupPatch(row) : {}) } : { ...(opts.defaults || {}) },
    submitLabel: dup ? 'Crear copia' : 'Guardar', onSubmit: save(row, dup), size: opts.formSize || 'md',
  });
  const cols = columns.slice();
  if (canEdit) {
    cols.push({
      key: '_acc', label: 'Acciones', sortable: false, class: 'right',
      render: (r) => {
        const borrar = async () => {
          if (!(await confirmDialog({ title: 'Borrar', message: `¿Borrar "${name(r)}"? Esto no se puede deshacer (queda en el historial).`, danger: true, confirmLabel: 'Sí, borrar' }))) return;
          try { await app.db.remove(table, r.id); toast('Guardado ✔ · borrado.'); onChanged(); } catch (e) { toast(friendlyError(e), 'error'); }
        };
        // Con menu: todo va dentro de un menú "Acciones" (el borrado queda dentro, con su propia confirmación).
        if (opts.bloqueada && opts.bloqueada(r)) return menuAcciones([...(opts.extraActions ? opts.extraActions(r) : [])]);   // candado: solo las acciones permitidas
        if (opts.menu) return menuAcciones([...(opts.extraActions ? opts.extraActions(r) : []), menuItem('Editar', () => openEdit(r)), canDuplicate && menuItem('Duplicar', () => openEdit(r, true)), canDelete && menuItem('Borrar', borrar, { peligro: true })]);
        return h('div', { class: 'row-actions' }, ...(opts.extraActions ? opts.extraActions(r) : []),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openEdit(r) }, 'Editar'),
          canDuplicate && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openEdit(r, true) }, 'Duplicar'),
          canDelete && h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: borrar }, 'Borrar'));
      },
    });
  }
  return h('div', {},
    canEdit && h('div', { class: 'btn-row', style: { marginBottom: '.6rem' } }, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openEdit(null) }, '+ ' + (opts.addLabel || 'Agregar')), ...(opts.toolbar || [])),
    dataTable({ columns: cols, rows, pageSize, empty: opts.empty, rowClass: opts.rowClass, dense: opts.dense, codigo: opts.codigo }));
}
