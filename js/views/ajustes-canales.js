// Ajustes › Canales (solo administrador, ronda 9): los canales de "Cómo llegó". Se pueden agregar, renombrar, reordenar y editar su texto prellenado.
// Los canales de campañas cortas (campañas cortas) se ARCHIVAN en vez de borrarse: dejan de salir en los formularios
// pero siguen en las consultas y los reportes antiguos. Vigencia opcional (desde y hasta): salen en los formularios solo dentro de ese rango.
// La base hace valer lo importante: solo se borra un canal que nunca se usó y tres canales que la herramienta busca por su nombre no se renombran ni se borran.
import { h } from '../ui/dom.js';
import { card, dataTable, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { fmtDate } from '../lib/dates.js';
import { estadoCanal, ESTADO_CANAL_TXT, textoVigencia, canalEspecial } from '../lib/canales.js';

const KIND = { activo: 'verde', archivado: 'neutral', pronto: 'info', vencido: 'amarillo' };

export async function canalesTab(app, q, go) {
  const hoy = app.hoy(), verArchivados = q.archivados === '1';
  const [todos, prospectos, socios] = await Promise.all([app.db.list('channels', { order: ['orden'] }), app.db.list('prospects'), app.db.list('members')]);
  const usos = (c) => prospectos.filter((p) => p.canal_id === c.id).length + socios.filter((m) => m.como_llego === c.nombre).length;
  const nArchivados = todos.filter((c) => c.activo === false).length;
  const filas = todos.filter((c) => verArchivados || c.activo !== false);
  const refrescar = () => app.route();
  const fallo = (e) => toast(friendlyError(e), 'error');

  const editar = (c) => openForm({
    title: c ? 'Editar canal' : 'Agregar canal', size: 'md',
    intro: c && canalEspecial(c.nombre) ? 'La herramienta busca este canal por su nombre, así que el nombre no se cambia. Sí puedes cambiar su texto y su orden.' : 'Un canal es la forma en que llegó una persona: un cartel, un volante, una campaña. El texto prellenado es el primer mensaje que se escribe solo cuando abre WhatsApp desde ese material.',
    fields: [
      { name: 'nombre', label: 'Nombre del canal', type: 'text', required: true, maxlength: 80, full: true, readonly: !!(c && canalEspecial(c.nombre)) },
      { name: 'texto_prellenado', label: 'Texto prellenado de WhatsApp (opcional)', type: 'textarea', rows: 2, maxlength: 200, full: true, help: 'Por ejemplo: Hola, vi el volante de Halloween. Puede quedar vacío.' },
      { name: 'vigente_desde', label: 'Aparece desde (opcional)', type: 'date', help: 'Déjalo vacío si el canal aparece siempre.' },
      { name: 'vigente_hasta', label: 'Aparece hasta (opcional)', type: 'date', help: 'Pasada esta fecha se oculta solo de los formularios.', validate: (val, all) => (val && all.vigente_desde && val < all.vigente_desde ? 'La fecha "hasta" no puede ser anterior a la fecha "desde".' : '') },
    ],
    values: c ? { nombre: c.nombre, texto_prellenado: c.texto_prellenado || '', vigente_desde: c.vigente_desde || '', vigente_hasta: c.vigente_hasta || '' } : {},
    submitLabel: 'Guardar',
    onSubmit: async (v) => {
      const nombre = String(v.nombre || '').trim();
      if (!nombre) throw new Error('Escribe el nombre del canal.');
      if (todos.some((x) => x.id !== c?.id && x.nombre.toLowerCase() === nombre.toLowerCase())) throw new Error('Ya hay un canal con ese nombre (puede estar archivado: activa "Ver archivados").');
      const datos = { nombre, texto_prellenado: String(v.texto_prellenado || '').trim() || null, vigente_desde: v.vigente_desde || null, vigente_hasta: v.vigente_hasta || null };
      if (c) await app.db.update('channels', c.id, datos);
      else await app.db.insert('channels', { ...datos, activo: true, staff_visible: true, orden: Math.max(0, ...todos.map((x) => Number(x.orden) || 0)) + 1 });
      toast(c ? 'Guardado ✔ · canal actualizado.' : 'Guardado ✔ · canal agregado.'); refrescar();
    },
  });
  const archivar = async (c, activo) => {
    if (!activo && !(await confirmDialog({ title: 'Archivar canal', message: `"${c.nombre}" dejará de aparecer en los formularios. Las consultas y los reportes antiguos lo siguen mostrando, y lo puedes reactivar cuando quieras.`, confirmLabel: 'Archivar' }))) return;
    try { await app.db.update('channels', c.id, { activo }); toast(activo ? 'Guardado ✔ · canal reactivado.' : 'Guardado ✔ · canal archivado.'); refrescar(); } catch (e) { fallo(e); }
  };
  const borrar = async (c) => {
    if (!(await confirmDialog({ title: 'Borrar canal', message: `"${c.nombre}" nunca se usó, así que se puede borrar. Esto no se puede deshacer (queda en el historial).`, danger: true, confirmLabel: 'Sí, borrar' }))) return;
    try { await app.db.remove('channels', c.id); toast('Guardado ✔ · canal borrado.'); refrescar(); } catch (e) { fallo(e); }
  };
  // Reordenar: el canal sube o baja un lugar entre los que se ven; después se numera de 1 en adelante (solo se guardan los que cambian de número).
  const mover = async (c, delta) => {
    const i = filas.findIndex((x) => x.id === c.id), vecino = filas[i + delta]; if (!vecino) return;
    const lista = todos.slice(); lista.splice(lista.findIndex((x) => x.id === c.id), 1); const j = lista.findIndex((x) => x.id === vecino.id); lista.splice(delta < 0 ? j : j + 1, 0, c);
    try { for (const [k, x] of lista.entries()) if (Number(x.orden) !== k + 1) await app.db.update('channels', x.id, { orden: k + 1 }); toast('Guardado ✔ · orden actualizado.'); refrescar(); } catch (e) { fallo(e); }
  };

  return card('Canales (Cómo llegó)',
    h('p', { class: 'muted' }, 'Son las opciones de "Cómo llegó" en los formularios de consultas y de socios. Para una campaña corta, agrega el canal con sus fechas de vigencia y archívalo al terminar: no se borra el historial.'),
    h('div', { class: 'btn-row', style: { marginBottom: '.6rem' } },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-canal-nuevo', onclick: () => editar(null) }, '+ Agregar canal'),
      h('label', { class: 'check-inline', for: 'ver-archivados' }, h('input', { type: 'checkbox', id: 'ver-archivados', checked: verArchivados, onchange: (e) => go({ tab: 'canales', archivados: e.target.checked ? '1' : '0' }) }), ` Ver archivados (${nArchivados})`)),
    dataTable({ rows: filas, pageSize: 50, caption: 'Canales de Cómo llegó', dense: true, rowClass: (c) => (c.activo === false ? 'row-done' : ''),
      empty: { title: 'No hay canales para mostrar', text: verArchivados ? 'Agrega el primero con "Agregar canal".' : 'Si tienes canales archivados, activa "Ver archivados".' },
      columns: [
        { key: 'orden', label: 'Orden', tipo: 'numero', valor: (c) => c.orden, render: (c) => { const i = filas.findIndex((x) => x.id === c.id); return h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'btn btn-sm', 'data-subir-canal': c.id, disabled: i === 0, 'aria-label': `Subir ${c.nombre}`, onclick: () => mover(c, -1) }, '▲ Subir'),
          h('button', { type: 'button', class: 'btn btn-sm', 'data-bajar-canal': c.id, disabled: i === filas.length - 1, 'aria-label': `Bajar ${c.nombre}`, onclick: () => mover(c, 1) }, '▼ Bajar')); } },
        { key: 'nombre', label: 'Canal', valor: (c) => c.nombre, render: (c) => h('div', {}, h('strong', {}, c.nombre), c.texto_prellenado ? h('div', { class: 'muted' }, '"' + c.texto_prellenado + '"') : h('div', { class: 'muted' }, 'Sin texto prellenado')) },
        { key: 'vigencia', label: 'Vigencia', sortable: false, render: (c) => textoVigencia(c, fmtDate) },
        { key: 'estado', label: 'Estado', sortable: false, render: (c) => { const e = estadoCanal(c, hoy); return badge(ESTADO_CANAL_TXT[e], KIND[e]); } },
        { key: 'usos', label: 'Se ha usado', tipo: 'numero', valor: (c) => usos(c), render: (c) => { const n = usos(c); return n ? `${n} vez${n === 1 ? '' : 'es'}` : 'Nunca'; } },
        { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (c) => h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'btn btn-sm', 'data-editar-canal': c.id, onclick: () => editar(c) }, 'Editar'),
          c.activo === false ? h('button', { type: 'button', class: 'btn btn-sm', 'data-reactivar-canal': c.id, onclick: () => archivar(c, true) }, 'Reactivar')
            : c.nombre === 'No sabe / no dijo' ? null : h('button', { type: 'button', class: 'btn btn-sm', 'data-archivar-canal': c.id, onclick: () => archivar(c, false) }, 'Archivar'),
          !canalEspecial(c.nombre) && usos(c) === 0 ? h('button', { type: 'button', class: 'btn btn-sm btn-danger', 'data-borrar-canal': c.id, onclick: () => borrar(c) }, 'Borrar') : null) },
      ] }));
}
