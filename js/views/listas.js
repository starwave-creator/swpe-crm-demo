// Listas de verificación (1.7 a 1.10) y autorizaciones de imagen (sin DNI). Solo el administrador las edita; el dueño las lee si Ajustes lo permite.
// Cada lista tiene su propio interruptor "El dueño la ve". No es asesoría legal.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { fmtDate } from '../lib/dates.js';
import { perfilOpts, nombrePerfil, ayudaItem, codigoLink } from './_common.js';

export default async function listas(app) {
  const admin = app.isAdmin();
  const D = await loadTables(app.db, { checklists: { order: ['orden'] }, checklist_items: { order: ['orden'] }, image_authorizations: { order: [['fecha', 'desc']] } });
  const toggle = async (it, on) => { try { await app.db.update('checklist_items', it.id, { hecho: on, fecha: on ? app.hoy() : null }); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const editarItem = (it, lista) => openForm({ title: it ? 'Editar punto' : 'Agregar punto', fields: [{ name: 'texto', label: 'Punto', type: 'textarea', required: true, rows: 3, full: true }, { name: 'responsable_id', label: 'Responsable', type: 'select', options: perfilOpts(app.perfiles, ['staff', 'admin', 'owner']) }, { name: 'fecha', label: 'Fecha', type: 'date' }, { name: 'notas', label: 'Notas', type: 'text', full: true }], values: it || {},
    onSubmit: async (v) => { if (it) await app.db.update('checklist_items', it.id, v); else await app.db.insert('checklist_items', { ...v, checklist_id: lista.id, orden: D.checklist_items.length + 1, hecho: false }); toast('Guardado ✔'); app.route(); } });
  const borrarItem = async (it) => { if (!(await confirmDialog({ title: 'Borrar punto', message: '¿Borrar este punto de la lista?', danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove('checklist_items', it.id); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const interruptor = async (l, on) => { try { await app.db.update('checklists', l.id, { dueno_visible: on }); toast('Guardado ✔ · ' + (on ? 'el dueño ve esta lista.' : 'el dueño ya no ve esta lista.')); } catch (e) { toast(friendlyError(e), 'error'); } };
  const bloque = (l) => {
    const items = D.checklist_items.filter((i) => i.checklist_id === l.id);
    const hechos = items.filter((i) => i.hecho).length;
    return card(l.titulo, h('p', { class: 'muted' }, h('strong', {}, 'Nota: '), l.nota, ' ', codigoLink(l.informe_ref, 'Ver en el informe', { clase: 'ver-informe' })), h('p', {}, `${hechos} de ${items.length} puntos listos`),
      admin && h('div', { class: 'field field-check' }, h('label', { for: 'dv-' + l.id }, h('input', { type: 'checkbox', id: 'dv-' + l.id, checked: l.dueno_visible !== false, onchange: (e) => interruptor(l, e.target.checked) }), ' El dueño ve esta lista (solo si "El dueño ve las listas" está encendido en Ajustes)')),
      h('ul', { class: 'checklist' }, items.map((it) => h('li', {}, h('input', { type: 'checkbox', id: 'ck-' + it.id, checked: it.hecho, disabled: !admin, onchange: (e) => toggle(it, e.target.checked) }),
        h('label', { for: 'ck-' + it.id, style: { flex: 1 } }, it.texto, h('div', { class: 'muted' }, [it.responsable_id && 'Responsable: ' + nombrePerfil(it.responsable_id), it.fecha && 'Fecha: ' + fmtDate(it.fecha), it.notas].filter(Boolean).join(' · ')), it.ayuda && h('div', { class: 'muted ayuda-item' }, ayudaItem(it.ayuda, it.informe_ref))),
        admin && h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editarItem(it, l) }, 'Editar'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrarItem(it) }, 'Borrar'))))),
      admin && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editarItem(null, l) }, '+ Agregar punto'));
  };
  const aut = crudTable({ table: 'image_authorizations', rows: D.image_authorizations, canEdit: admin, canDuplicate: false, addLabel: 'Registrar autorización de imagen', itemName: (a) => a.persona_nombre, pageSize: 10, dense: true, defaults: { firmada: true },
    empty: { title: 'Aún no hay autorizaciones registradas', text: 'Registra a cada persona que firmó para salir en videos. Solo nombre, fecha y si está firmada; nunca DNI.', example: 'Ana Pérez · 21/03 · firmada' },
    fields: [{ name: 'persona_nombre', label: 'Nombre de la persona', type: 'text', required: true, maxlength: 80, full: true }, { name: 'fecha', label: 'Fecha de la firma', type: 'date', required: true, default: app.hoy() }, { name: 'firmada', label: 'Ya está firmada', type: 'checkbox', default: true }, { name: 'menor', label: 'Es menor de edad (firma su padre o madre)', type: 'checkbox' }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true, help: 'No guardes DNI ni documentos.' }],
    columns: [{ key: 'persona_nombre', label: 'Persona' }, { key: 'fecha', label: 'Fecha', render: (a) => fmtDate(a.fecha) }, { key: 'firmada', label: 'Firmada', render: (a) => (a.firmada ? badge('Firmada', 'verde') : badge('Sin firmar', 'rojo')) }, { key: 'menor', label: 'Menor', render: (a) => (a.menor ? 'Sí (padre o madre)' : 'No') }] });
  return h('div', {}, pageHeader('Listas de verificación', {
    help: 'Listas para no olvidar nada: autorizaciones de imagen, contrato corto, revisión legal y ajustes al plan de fidelidad. El administrador marca lo que ya está listo. Esta herramienta no da asesoría legal: lo revisa un abogado.' + (admin ? ' Cada lista tiene su interruptor "El dueño la ve".' : '') }),
    h('div', { class: 'form-error', role: 'note', style: { background: 'var(--amarillo-bg)', color: 'var(--amarillo)' } }, 'No es asesoría legal; lo revisa un abogado.'),
    D.checklists.map(bloque), card('Registro de autorizaciones de imagen firmadas', h('p', { class: 'muted' }, 'Solo nombre, fecha y si está firmada. No guardes DNI ni documentos.'), aut));
}
