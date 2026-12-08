// Plan de trabajo (admin y dueño): lista, tablero por estado y cronograma. Orden natural por código (1.1-01, 1.1-02 ... 1.5-01, 1.6-04, 2.1-01),
// que se puede cambiar o filtrar sin perderlo. Cada fila tiene un menú "Acciones". Cada código abre el Informe en su sección.
import { h } from '../ui/dom.js';
import { pageHeader, tabs, tareaBadge, TAREA_ESTADO } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { menuItem } from '../ui/menu.js';
import { openForm } from '../ui/form.js';
import { toast, friendlyError } from '../ui/modal.js';
import { ganttSvg } from '../charts/gantt.js';
import { loadTables } from '../data/index.js';
import { fmtDate, fmtDay } from '../lib/dates.js';
import { compararCodigo, ordenarPorCodigo } from '../sort.js';
import { opt, byId, perfilOpts, nombrePerfil, codigoLink, tareaLink } from './_common.js';
import { badge } from '../ui/table.js';
import vistaAsignacion from './plan-asignacion.js';

export default async function plan(app, q) {
  const admin = app.isAdmin();
  const D = await loadTables(app.db, { tasks: {}, ...(admin ? { deliverables: {} } : {}), waves: { order: ['orden'] }, fronts: { order: ['orden'] }, phases: { order: ['numero'] }, gates: { order: ['numero'] } });
  const gates = D.gates;
  const hoy = app.hoy();
  const f = { resp: q.resp || '', ola: q.ola || '', frente: q.frente || '', estado: q.estado || '', filtro: q.filtro || '', vista: q.vista || 'lista', texto: q.texto || '', orden: q.orden === 'manual' ? 'manual' : 'codigo' };
  const go = (patch) => { const p = new URLSearchParams({ ...f, ...patch }); [...p.keys()].forEach((k) => (!p.get(k) || (k === 'vista' && p.get(k) === 'lista') || (k === 'orden' && p.get(k) === 'codigo')) && p.delete(k)); location.hash = '#/plan' + (p.toString() ? '?' + p : ''); };
  const W = byId(D.waves), F = byId(D.fronts);
  // orden natural por código (por defecto) u orden manual (el de "Subir" y "Bajar")
  const todas = f.orden === 'manual' ? D.tasks.slice().sort((a, b) => (a.orden - b.orden) || compararCodigo(a.codigo, b.codigo)) : ordenarPorCodigo(D.tasks);
  const rows = todas.filter((t) => (!f.resp || (f.resp === 'sin' ? !t.responsable_id : t.responsable_id === f.resp)) && (!f.ola || t.wave_id === f.ola) && (!f.frente || t.front_id === f.frente) && (!f.estado || t.estado === f.estado)
    && (f.filtro !== 'vencidas' || (t.fecha_limite < hoy && t.estado !== 'hecho')) && (!f.texto || (t.codigo + ' ' + t.titulo).toLowerCase().includes(f.texto.toLowerCase())));

  const move = async (t, dir) => {
    const manual = D.tasks.slice().sort((a, b) => (a.orden - b.orden) || compararCodigo(a.codigo, b.codigo));
    const idx = manual.findIndex((x) => x.id === t.id), o = manual[idx + dir];
    if (!o) return;
    try { await Promise.all([app.db.update('tasks', t.id, { orden: o.orden === t.orden ? t.orden + dir : o.orden }), app.db.update('tasks', o.id, { orden: t.orden === o.orden ? o.orden - dir : t.orden })]); app.route(); } catch (e) { toast(friendlyError(e), 'error'); }
  };
  const reasignar = (t) => openForm({
    title: 'Reasignar: ' + t.codigo, intro: t.titulo,
    fields: [{ name: 'responsable_id', label: 'Responsable', type: 'select', options: perfilOpts(app.perfiles, ['staff', 'admin', 'owner']), full: true, help: 'Vacío = sin asignar. El equipo solo ve las tareas asignadas a cada persona.' }, { name: 'fecha_limite', label: 'Fecha límite', type: 'date' }],
    values: t, submitLabel: 'Guardar', onSubmit: async (v) => { await app.db.update('tasks', t.id, v); toast('Guardado ✔ · tarea reasignada.'); app.route(); },
  });
  const fields = [
    { name: 'codigo', label: 'Código', type: 'text', required: true, maxlength: 20, help: 'Ejemplo: 1.5-03 (sección 1.5 del informe, paso 03)' }, { name: 'titulo', label: 'Tarea', type: 'text', required: true, maxlength: 200, full: true },
    { name: 'wave_id', label: 'Ola', type: 'select', options: opt(D.waves) }, { name: 'front_id', label: 'Frente', type: 'select', options: opt(D.fronts) },
    { name: 'fecha_inicio', label: 'Desde', type: 'date' }, { name: 'fecha_limite', label: 'Fecha límite', type: 'date' },
    { name: 'ancla', label: 'La fecha…', type: 'select', required: true, default: 'arranque', options: [{ value: 'arranque', label: 'Se corre con el arranque' }, { value: 'fija', label: 'Es fija (atada a una ola)' }], help: 'Con "Correr cronograma" solo se mueven las que se corren.' },
    { name: 'responsable_id', label: 'Responsable', type: 'select', options: perfilOpts(app.perfiles, ['staff', 'admin', 'owner']), help: 'El equipo solo ve las tareas que tiene asignadas.' }, { name: 'estado', label: 'Estado', type: 'select', required: true, default: 'pendiente', options: Object.entries(TAREA_ESTADO).map(([value, label]) => ({ value, label })) },
    { name: 'rol_sugerido', label: 'Rol sugerido', type: 'text', maxlength: 120 },
    { name: 'entregable', label: 'Entregable esperado', type: 'text', full: true, maxlength: 250 }, { name: 'listo_cuando', label: 'Listo cuando…', type: 'text', full: true, maxlength: 300 },
    { name: 'evidencia_url', label: 'Evidencia (enlace)', type: 'url', full: true }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
  ];
  // Compromisos del plan (candado): solo avance, marcar hecha y evidencia
  const avance = (t) => openForm({ title: 'Avance: ' + t.codigo, intro: t.titulo, fields: [{ name: 'estado', label: 'Estado', type: 'select', required: true, options: Object.entries(TAREA_ESTADO).map(([value, label]) => ({ value, label })) }, { name: 'evidencia_url', label: 'Evidencia (enlace)', type: 'url', full: true }], values: t, onSubmit: async (v) => { await app.db.update('tasks', t.id, v); toast('Guardado ✔ · avance anotado.'); app.route(); } });
  const hecha = async (t) => { try { await app.db.update('tasks', t.id, { estado: 'hecho' }); toast('Guardado ✔ · marcada como hecha.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const accionesCompromiso = (t) => [menuItem('Cambiar avance', () => avance(t)), menuItem('Marcar hecha', () => hecha(t), { desactivado: t.estado === 'hecho' }), menuItem('Agregar evidencia', () => avance(t))];
  const filtros = h('div', { class: 'filters' },
    ...[['resp', 'Responsable', [['', 'Todos'], ['sin', 'Sin asignar'], ...app.perfiles.filter((p) => p.active).map((p) => [p.id, app.persona(p.id)])]], ['ola', 'Ola', [['', 'Todas'], ...D.waves.map((x) => [x.id, x.nombre])]], ['frente', 'Frente', [['', 'Todos'], ...D.fronts.map((x) => [x.id, x.nombre])]], ['estado', 'Estado', [['', 'Todos'], ...Object.entries(TAREA_ESTADO)]], ['filtro', 'Vencimiento', [['', 'Todas'], ['vencidas', 'Solo vencidas']]], ['orden', 'Orden', [['codigo', 'Por código (1.1-01, 1.1-02…)'], ['manual', 'Orden manual (Subir y Bajar)']]]]
      .map(([k, l, o]) => h('div', { class: 'field' }, h('label', { for: 'pf-' + k }, l), h('select', { id: 'pf-' + k, onchange: (e) => go({ [k]: e.target.value }) }, o.map(([v, t]) => h('option', { value: v, selected: v === f[k] }, t))))),
    h('div', { class: 'field' }, h('label', { for: 'pf-texto' }, 'Buscar'), h('input', { id: 'pf-texto', type: 'text', value: f.texto, placeholder: 'código o palabra', onchange: (e) => go({ texto: e.target.value }) })));

  let cuerpo;
  if (f.vista === 'asignacion' && admin) cuerpo = vistaAsignacion({ app, D, hoy });
  else if (f.vista === 'tablero') {
    cuerpo = h('div', { class: 'board' }, Object.entries(TAREA_ESTADO).map(([k, l]) => {
      const col = rows.filter((t) => t.estado === k);
      return h('div', { class: 'board-col' }, h('h3', {}, l, h('span', { class: 'muted' }, col.length)),
        col.length ? col.map((t) => h('div', { class: 'task-card' }, h('div', { class: 'code' }, tareaLink(t), ' · ', fmtDay(t.fecha_limite)), h('div', {}, t.titulo), t.responsable_id && h('div', { class: 'muted' }, app.persona(t.responsable_id)),
          admin && h('select', { 'aria-label': 'Cambiar estado de ' + t.codigo, onchange: async (e) => { try { await app.db.update('tasks', t.id, { estado: e.target.value }); toast('Guardado ✔ · estado cambiado.'); app.route(); } catch (er) { toast(friendlyError(er), 'error'); } } }, Object.entries(TAREA_ESTADO).map(([v, tx]) => h('option', { value: v, selected: v === k }, tx))))) : h('p', { class: 'muted' }, 'Sin tareas'));
    }));
  } else if (f.vista === 'cronograma') {
    const ps = rows.filter((t) => t.fecha_limite);
    cuerpo = ps.length ? ganttSvg({ items: ps.map((t) => ({ label: `${t.codigo} ${t.titulo}`, title: t.titulo, start: t.fecha_inicio || t.fecha_limite, end: t.fecha_limite, cls: t.estado === 'hecho' ? 'done' : t.estado === 'bloqueado' ? 'bad' : t.fecha_limite < hoy ? 'warn' : '' })),
      from: app.params.fecha_inicio_plan || '2026-01-01', to: app.params.fecha_fin_plan || '2026-12-31', bf: app.params.fecha_black_friday, gates: gates.map((g) => ({ numero: g.numero, fecha: g.fecha, nombre: g.nombre })), today: hoy, rowH: 24, labelW: 300, aria: 'Cronograma de tareas' }) : h('p', { class: 'muted' }, 'No hay tareas con ese filtro.');
  } else {
    cuerpo = crudTable({
      table: 'tasks', rows, fields, canEdit: admin, menu: true, addLabel: 'Agregar tarea', pageSize: 20, itemName: (t) => `${t.codigo} ${t.titulo}`, defaults: { estado: 'pendiente', orden: D.tasks.length + 1 },
      dupPatch: (t) => ({ codigo: t.codigo + '-copia', estado: 'pendiente' }), rowClass: (t) => (t.estado === 'hecho' ? 'row-done' : t.fecha_limite < hoy ? 'row-bad' : ''),
      empty: { title: 'No hay tareas con estos filtros', text: 'Cambia los filtros o agrega una tarea nueva.', example: '1.5-03 · Pedir cartel con QR · vence 21/03' },
      bloqueada: (t) => !!t.compromiso_plan,
      extraActions: (t) => t.compromiso_plan ? accionesCompromiso(t) : [menuItem('Reasignar', () => reasignar(t)), menuItem('Subir', () => move(t, -1), { desactivado: f.orden !== 'manual', titulo: f.orden !== 'manual' ? 'Elige "Orden manual" para subir y bajar' : undefined }), menuItem('Bajar', () => move(t, 1), { desactivado: f.orden !== 'manual', titulo: f.orden !== 'manual' ? 'Elige "Orden manual" para subir y bajar' : undefined })],
      columns: [
        { key: 'codigo', label: 'Código', nowrap: true, tipo: 'codigo', valor: (t) => t.codigo, render: (t) => tareaLink(t) },
        { key: 'titulo', label: 'Tarea', valor: (t) => t.titulo, render: (t) => h('div', {}, h('strong', {}, t.titulo), t.compromiso_plan && h('div', {}, badge('🔒 Compromiso del plan', 'info', 'Es tuyo según el informe: solo se cambian el avance, el cierre y la evidencia. La fecha solo se mueve con "Correr cronograma".')), t.entregable && h('div', { class: 'muted' }, 'Entregable: ' + t.entregable), t.listo_cuando && h('div', { class: 'muted' }, 'Listo cuando: ' + t.listo_cuando)) },
        { key: 'wave_id', label: 'Ola', valor: (t) => W.get(t.wave_id)?.nombre, render: (t) => W.get(t.wave_id)?.nombre || '—' }, { key: 'front_id', label: 'Frente', valor: (t) => F.get(t.front_id)?.nombre, render: (t) => F.get(t.front_id)?.nombre || '—' },
        { key: 'fecha_limite', label: 'Fecha límite', tipo: 'fecha', valor: (t) => t.fecha_limite, render: (t) => h('div', {}, fmtDate(t.fecha_limite), h('div', {}, badge(t.ancla === 'fija' ? '📌 Fija' : '↔ Se corre', t.ancla === 'fija' ? 'neutral' : 'info', t.ancla === 'fija' ? 'Atada a una ola: no se mueve con "Correr cronograma"' : 'Se mueve con "Correr cronograma"'))), nowrap: true }, { key: 'responsable_id', label: 'Responsable', valor: (t) => app.persona(t.responsable_id), render: (t) => app.persona(t.responsable_id) || h('span', { class: 'muted' }, 'Sin asignar') },
        { key: 'estado', label: 'Estado', valor: (t) => TAREA_ESTADO[t.estado], render: (t) => tareaBadge(t.estado) },
      ],
    });
  }
  const topeAviso = admin ? await import('./_aviso-tope.js').then((m) => m.avisoTope(app, { tareas: D.tasks })).catch(() => null) : null;   // ronda 7: el aviso del tope también está en las tareas del administrador
  return h('div', {},
    pageHeader('Plan de trabajo', { help: 'Las tareas salen del informe, ordenadas por código (la sección y el paso del informe: 1.5-03 es el paso 03 de la sección 1.5; tócalo para verlo en el informe). Cada una tiene fecha límite, responsable, entregable y "listo cuando…". Usa el menú "Acciones" de cada fila para reasignar, editar, duplicar o borrar. Cada persona del equipo solo ve las tareas que le asignas.' }),
    topeAviso ? topeAviso('aviso-tope-plan') : null,
    tabs([['lista', 'Lista'], ['tablero', 'Tablero por estado'], ['cronograma', 'Cronograma'], ...(admin ? [['asignacion', 'Asignación y carga']] : [])], f.vista, (v) => go({ vista: v })), f.vista === 'asignacion' ? null : filtros,
    f.vista === 'asignacion' ? null : h('p', { class: 'muted' }, `${rows.length} tarea(s)`), cuerpo);
}
