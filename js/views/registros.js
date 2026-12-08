// Mis registros (equipo): todo lo que guardé, su estado y el comentario del administrador. Sin metas ni resultados de nadie. Solo lo propio (lo impone RLS).
// Ronda 6: la columna "Detalle" muestra SOLO el nombre (lo demás va en "Ver detalle").
// Ronda 5: cabeceras claras ("Tipo de registro", "Detalle", "Fecha del registro"...), orden por defecto con lo "Recibido" primero y luego lo más reciente,
// agrupado (Hoy, Ayer, Esta semana, Antes), filtros, detalle en columnas, fecha siempre con año y hora, clic en una fila = detalle en solo lectura,
// "Editar" solo mientras está "Recibido" y contadores por tipo y por estado.
import { h } from '../ui/dom.js';
import { pageHeader, dataTable, estadoBadge, card, badge } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { fmtDateTimeFull, tsToISO, addDays, weekStart } from '../lib/dates.js';
import { abrirRegistro, loadRef, REGISTROS, TABLAS_OPERATIVAS } from './formularios.js';
import { abrirAltaSocio } from './_socios-forms.js';
import { abrirDetalle } from './_detalle.js';
import { nombreRegistro } from './_nombre-registro.js';

const ESTADO_TXT = { pendiente: 'Recibido (por revisar)', aprobado: 'Aprobado', rechazado: 'Por corregir' };
const ESTADO_ORDEN = { pendiente: 0, rechazado: 1, aprobado: 2 };

export default async function registros(app, q) {
  const D = await loadTables(app.db, Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, {}])));
  const ref = await loadRef();
  const yo = app.user.id, hoy = app.hoy();
  const todos = TABLAS_OPERATIVAS.flatMap((t) => D[t].filter((r) => r.creado_por === yo).map((r) => ({ ...r, _t: t })));
  const f = { tipo: q.tipo || '', estado: q.estado || '', origen: q.origen || '', desde: q.desde || '', hasta: q.hasta || '' };
  const go = (patch) => { const p = new URLSearchParams({ ...f, ...patch }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); location.hash = '#/registros' + (p.toString() ? '?' + p : ''); };
  // orden por defecto: primero los "Recibido" (por revisar) y luego el resto, del más reciente al más antiguo
  const rows = todos.filter((r) => (!f.tipo || r._t === f.tipo) && (!f.estado || r.estado === f.estado) && (!f.origen || !!r.desde_papel) && (!f.desde || tsToISO(r.creado_en) >= f.desde) && (!f.hasta || tsToISO(r.creado_en) <= f.hasta))
    .sort((a, b) => (a.estado === 'pendiente') !== (b.estado === 'pendiente') ? (a.estado === 'pendiente' ? -1 : 1) : a.creado_en < b.creado_en ? 1 : a.creado_en > b.creado_en ? -1 : 0);
  const refresh = () => app.route();
  const puedeCorregir = (r) => ['pendiente', 'rechazado'].includes(r.estado) && !['members', 'member_contacts', 'evidence_files'].includes(r._t);
  const grupoDe = (r) => {
    if (r.estado === 'pendiente') return 'Recibidos (por revisar)';
    const d = tsToISO(r.creado_en);
    return d === hoy ? 'Hoy' : d === addDays(hoy, -1) ? 'Ayer' : d >= weekStart(hoy) ? 'Esta semana' : 'Antes';
  };
  const abrir = (r) => abrirDetalle({ app, ref, lista: rows.slice(), indice: rows.findIndex((x) => x.id === r.id), equipo: true, onClose: refresh, puedeEditar: puedeCorregir,
    acciones: { editar: (x) => abrirRegistro(x._t, { existing: x, ref, onDone: refresh }) } });
  const tabla = dataTable({
    rows, pageSize: 20, grupo: grupoDe, onRowClick: abrir, caption: 'Mis registros', codigo: (r) => r.creado_en,
    empty: { title: todos.length ? 'No hay registros con esos filtros' : 'Todavía no guardaste nada', text: todos.length ? 'Cambia o quita los filtros para ver más.' : 'Todo lo que guardes aparecerá aquí con su estado: recibido, aprobado o por corregir.', example: 'Pase de día de Rosa Quispe: S/ 10.00.' },
    columns: [
      { key: '_t', label: 'Tipo de registro', class: 'col-estado', valor: (r) => REGISTROS[r._t].label, render: (r) => REGISTROS[r._t].label },
      { key: 'x', label: 'Detalle', valor: (r) => nombreRegistro(r, ref), render: (r) => h('span', {}, h('strong', { class: 'nombre-registro', 'data-nombre-registro': '' }, nombreRegistro(r, ref)), r.desde_papel ? h('span', { class: 'etiqueta-papel', 'data-desde-papel': '' }, ' ', badge('Desde hoja en papel', 'info')) : null) },
      { key: 'creado_en', label: 'Fecha del registro', tipo: 'fecha', valor: (r) => r.creado_en, class: 'nowrap', render: (r) => fmtDateTimeFull(r.creado_en) },
      { key: 'estado', label: 'Estado', class: 'col-estado', valor: (r) => ESTADO_ORDEN[r.estado] + ESTADO_TXT[r.estado], render: (r) => estadoBadge(r.estado, true) },
      { key: 'comentario_revision', label: 'Comentario del administrador', valor: (r) => r.comentario_revision || '', render: (r) => (r.comentario_revision ? h('span', { class: r.estado === 'rechazado' ? 'trend-down' : '' }, r.comentario_revision) : '') },
      { key: 'a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (r) => h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-detalle': r.id, onclick: () => abrir(r) }, 'Ver detalle'),
        puedeCorregir(r) && h('button', { type: 'button', class: 'btn btn-sm', 'data-editar-registro': r.id, onclick: () => abrirRegistro(r._t, { existing: r, ref, onDone: refresh }) }, r.estado === 'rechazado' ? 'Corregir' : 'Editar'),
        r._t === 'members' && r.estado === 'rechazado' && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrirAltaSocio({ ref, onDone: refresh, prefill: { nombres: r.nombres, apellidos: r.apellidos, celular: r.celular, correo: r.correo, distrito: r.distrito, fecha_nacimiento: r.fecha_nacimiento } }) }, 'Agregar de nuevo')) },
    ],
  });
  const porTipo = [...new Set(todos.map((r) => r._t))].map((t) => [t, todos.filter((r) => r._t === t).length]);
  const select = (id, label, opts, val, key) => h('div', { class: 'field' }, h('label', { for: id }, label), h('select', { id, onchange: (e) => go({ [key]: e.target.value }) }, opts.map(([v, l]) => h('option', { value: v, selected: v === val }, l))));
  return h('div', {},
    pageHeader('Mis registros', { help: 'Aquí ves todo lo que guardaste, empezando por lo "Recibido" (el administrador lo está revisando; puedes corregirlo mientras tanto). "Aprobado" = ya cuenta. "Por corregir" = lee el comentario, corrígelo y vuelve a guardarlo: pasa otra vez a revisión. Toca una fila para ver todos los datos.' }),
    h('div', { class: 'chips-conteo', id: 'conteo-estado', 'aria-label': 'Registros por estado' }, Object.entries(ESTADO_TXT).map(([e, l]) => h('span', { class: 'chip', 'data-chip-estado': e }, l, h('strong', {}, String(todos.filter((r) => r.estado === e).length))))),
    h('div', { class: 'chips-conteo', id: 'conteo-tipo', 'aria-label': 'Registros por tipo' }, porTipo.map(([t, n]) => h('span', { class: 'chip', 'data-chip-tipo': t }, REGISTROS[t].label, h('strong', {}, String(n))))),
    h('div', { class: 'filters' },
      select('f-tipo', 'Tipo de registro', [['', 'Todos'], ...porTipo.map(([t]) => [t, REGISTROS[t].label])], f.tipo, 'tipo'),
      ...(todos.some((r) => r.desde_papel) ? [select('f-origen', 'Origen', [['', 'Todos'], ['papel', 'Desde hoja en papel']], f.origen, 'origen')] : []),
      select('f-estado', 'Estado', [['', 'Todos los estados'], ...Object.entries(ESTADO_TXT)], f.estado, 'estado'),
      h('div', { class: 'field' }, h('label', { for: 'f-desde' }, 'Desde'), h('input', { id: 'f-desde', type: 'date', value: f.desde, onchange: (e) => go({ desde: e.target.value }) })),
      h('div', { class: 'field' }, h('label', { for: 'f-hasta' }, 'Hasta'), h('input', { id: 'f-hasta', type: 'date', value: f.hasta, onchange: (e) => go({ hasta: e.target.value }) }))),
    card(null, tabla));
}
