// Historial de cambios (solo administrador): quién cambió qué y cuándo, con valor anterior y nuevo.
import { h } from '../ui/dom.js';
import { pageHeader, dataTable } from '../ui/table.js';
import { fmtDateTime } from '../lib/dates.js';
import { nombrePerfil } from './_common.js';

const ACC = { INSERT: 'Creó', UPDATE: 'Cambió', DELETE: 'Borró' };
const OCULTAS = new Set(['actualizado_en', 'creado_en']);
const corto = (v) => { if (v == null) return '∅'; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > 60 ? s.slice(0, 59) + '…' : s; };
export default async function historial(app, q) {
  const rows = await app.db.list('audit_log', { order: [['en', 'desc']], limit: 600 });
  const tablas = [...new Set(rows.map((r) => r.tabla))].sort();
  const f = { tabla: q.tabla || '', usuario: q.usuario || '' };
  const go = (patch) => { const p = new URLSearchParams({ ...f, ...patch }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); location.hash = '#/historial' + (p.toString() ? '?' + p : ''); };
  const vis = rows.filter((r) => (!f.tabla || r.tabla === f.tabla) && (!f.usuario || r.usuario === f.usuario));
  const resumen = (r) => {
    if (r.accion === 'UPDATE') { const cs = Object.keys(r.despues || {}).filter((k) => !OCULTAS.has(k) && JSON.stringify(r.antes?.[k]) !== JSON.stringify(r.despues[k])); return h('ul', { style: { margin: 0, paddingLeft: '1rem' } }, cs.slice(0, 5).map((k) => h('li', {}, `${k}: `, h('s', {}, corto(r.antes?.[k])), ' → ', h('strong', {}, corto(r.despues[k])))), cs.length > 5 && h('li', {}, `… y ${cs.length - 5} cambios más`)); }
    const d = r.despues || r.antes || {};
    return d.codigo || d.titulo || d.nombre || d.nombres && (d.nombres + ' ' + (d.apellidos || '')) || d.concepto || d.clave || d.descripcion || r.registro_id;
  };
  const sel = (id, l, o, v, k) => h('div', { class: 'field' }, h('label', { for: id }, l), h('select', { id, onchange: (e) => go({ [k]: e.target.value }) }, o.map(([a, b]) => h('option', { value: a, selected: a === v }, b))));
  return h('div', {}, pageHeader('Historial de cambios', { help: 'Cada cambio queda guardado automáticamente por la base de datos: quién, cuándo, qué tabla y el valor anterior y el nuevo. Solo tú lo ves. Se muestran los 600 más recientes.' }),
    h('div', { class: 'filters' }, sel('ht', 'Tabla', [['', 'Todas'], ...tablas.map((t) => [t, t])], f.tabla, 'tabla'), sel('hu', 'Persona', [['', 'Todas'], ...app.perfiles.map((p) => [p.id, app.persona(p.id)])], f.usuario, 'usuario')),
    dataTable({ rows: vis, pageSize: 25, dense: true, empty: { title: 'Aún no hay cambios', text: 'Cuando alguien cambie o apruebe algo, quedará aquí.', example: 'El administrador cambió settings: piso_precio_mes 57 → 58' },
      columns: [{ key: 'en', label: 'Cuándo', render: (r) => fmtDateTime(r.en), nowrap: true }, { key: 'usuario', label: 'Quién', render: (r) => app.persona(r.usuario) || nombrePerfil(r.usuario) || '—' }, { key: 'accion', label: 'Acción', render: (r) => ACC[r.accion] || r.accion }, { key: 'tabla', label: 'Tabla' }, { key: 'x', label: 'Qué', sortable: false, render: resumen }] }));
}
