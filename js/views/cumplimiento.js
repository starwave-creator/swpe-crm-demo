// Cumplimiento del equipo (módulo 18, SOLO administrador). Se calcula solo con datos APROBADOS.
// Sin meta cargada: solo lo hecho, sin porcentaje ni semáforo. Sin comisiones ni cálculos de pago.
import { esCierre } from '../lib/cierres.js';
import { ventanaOla } from '../lib/olas.js';
import { h, downloadText } from '../ui/dom.js';
import { pageHeader, card, tabs, dataTable, semBadge, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { openModal, confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { cumplimientoRango, resumenRango, metaVigente, versionarMeta, METRICAS } from '../lib/compliance.js';
import { semaforo, pct, fmtPct } from '../lib/calc.js';
import { toCSV } from '../lib/csv.js';
import { fmtDate, fmtDay, fmtDateTime, addDays, weekStart, weeksBetween, tsToISO, inRange } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { trabajadores, nombrePerfil } from './_common.js';
import vistaPlanMetas from './plan-metas.js';
import { loadRef, REGISTROS, TABLAS_OPERATIVAS, TIPO_LABEL, abrirRegistro } from './formularios.js';

const TIPO = { kpi_entries: 'kpi', headcount_counts: 'headcount', prospects: 'prospect', members: 'member', memberships: 'sale', member_contacts: 'contact', task_updates: 'task', change_requests: 'change' };

async function vistaDueno(app) {
  const P = app.params;
  const rows = await app.db.rpc('resumen_equipo_dueno', { p_desde: P.fecha_inicio_plan || '2026-01-01', p_hasta: P.fecha_fin_plan || '2026-12-31' });
  return h('div', {}, pageHeader('Resumen del equipo', { help: 'El administrador activó este resumen para ti. Es solo de lectura y muestra lo hecho por persona: cierres y tareas. No incluye metas.' }),
    card(null, dataTable({ rows, empty: { title: 'Sin datos para mostrar', text: 'Aparecerán cuando haya personas del equipo activas y el administrador haya activado este resumen en Ajustes.' }, columns: [{ key: 'nombre', label: 'Persona', render: (r) => [r.nombre, r.cargo].filter(Boolean).join(', ') }, { key: 'cierres', label: 'Cierres aprobados' }, { key: 'tareas_asignadas', label: 'Tareas asignadas' }, { key: 'tareas_hechas', label: 'Tareas hechas' }, { key: 'tareas_a_tiempo', label: 'Hechas a tiempo' }] })));
}

export default async function cumplimiento(app, q) {
  if (app.role === 'owner') return vistaDueno(app);
  const hoy = app.hoy(), P = app.params;
  const um = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const D = await loadTables(app.db, { staff_goals: { order: ['vigente_desde'] }, staff_goal_logros: {}, tasks: {}, waves: { order: ['orden'] }, offers: {}, contact_reservations: {}, ...Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, {}])) });
  const ref = await loadRef();
  // Un "cierre" = cada inscripción pagada (lib/cierres.js: nueva, renovación o reingreso; no la segunda cuota ni lo importado). Se adapta para reutilizar el cálculo de cumplimiento.
  const nombreSocio = (id) => { const m = ref.memberById.get(id); return m ? `${m.nombres} ${m.apellidos}` : 'socio'; };
  const cierres = D.memberships.filter((m) => esCierre(m)).map((m) => ({ ...m, fecha: m.fecha_inicio, monto: m.monto_cobrado, cliente_nombre: nombreSocio(m.member_id) }));
  const gente = trabajadores();
  const vista = q.vista === 'ola' ? 'ola' : q.vista === 'plan' ? 'plan' : 'semana';
  const semana = q.semana || weekStart(hoy);
  const ola = D.waves.find((w) => w.id === q.ola) || D.waves.find((w) => inRange(hoy, w.fecha_inicio, w.fecha_fin)) || D.waves[0];
  const desde = vista === 'ola' ? weekStart(ventanaOla(D.waves, ola).desde) : semana, hasta = vista === 'ola' ? ola.fecha_fin : addDays(semana, 6);
  const drafts = TABLAS_OPERATIVAS.flatMap((t) => D[t].map((r) => ({ ...r, _tipo: TIPO[t], _t: t })));
  const datos = { sales: cierres, kpis: D.kpi_entries, prospects: D.prospects, conteos: D.headcount_counts, reservas: D.contact_reservations, tasks: D.tasks, goals: D.staff_goals, logros: D.staff_goal_logros, drafts, umbral: um };
  const go = (patch) => { const p = new URLSearchParams({ vista, semana, ola: ola?.id || '', ...patch }); location.hash = '#/cumplimiento?' + p; };
  const logradoDe = (res, m) => ({ cierres: res.cierres.length, consultas: res.consultas, visitas: res.visitas, inscripciones: res.inscripciones, tareas: res.tareas.hechas }[m]);

  const filas = gente.map((p) => {
    const semanas = cumplimientoRango(datos, p, desde, hasta, hoy).filter((s) => vista === 'ola' || s.semana === semana);
    const res = resumenRango(semanas);
    const metas = Object.values(res.metas).map((m) => ({ ...m, pct: pct(m.logrado, m.meta), sem: semaforo(m.logrado, m.meta, um) }));
    if (vista === 'ola') for (const g of D.staff_goals.filter((x) => x.trabajador_id === p.id && x.periodo === 'ola' && x.wave_id === ola.id && x.metrica !== 'otra')) { const lg = logradoDe(res, g.metrica); metas.push({ nombre: METRICAS[g.metrica].label + ' (meta de la ola)', unidad: g.unidad || METRICAS[g.metrica].unidad, meta: g.valor, logrado: lg, pct: pct(lg, g.valor), sem: semaforo(lg, g.valor, um) }); }
    return { p, res, metas };
  });
  const detalle = (p) => {
    const rows = drafts.filter((r) => r.creado_por === p.id && inRange(tsToISO(r.creado_en), desde, hasta)).sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
    openModal({ title: `Detalle: ${p.full_name}`, size: 'lg', content: h('div', {}, h('p', { class: 'muted' }, `${fmtDate(desde)} al ${fmtDate(hasta)}. Cada fila lleva su etiqueta de autoría (la pone la base de datos). Con "Editar o reatribuir" cambias a quién se le cuenta un registro; el cambio queda en el historial.`),
      dataTable({ rows, pageSize: 10, dense: true, empty: { title: 'Sin registros en este periodo', text: 'Esta persona no registró nada.' }, columns: [{ key: '_t', label: 'Tipo', render: (r) => TIPO_LABEL[r._t] }, { key: 'x', label: 'Detalle', sortable: false, render: (r) => REGISTROS[r._t].describe(r, ref) }, { key: 'creado_en', label: 'Etiqueta', render: (r) => `Registrado por: ${app.persona(r.creado_por)}, ${fmtDateTime(r.creado_en)}${r.atribuido_a !== r.creado_por ? ' · contado a: ' + app.persona(r.atribuido_a) : ''}` }, { key: 'estado', label: 'Estado' }, { key: 'ed', label: '', sortable: false, render: (r) => (['change_requests', 'member_contacts'].includes(r._t) ? '' : h('button', { type: 'button', class: 'btn btn-sm', 'data-editar-registro': r._t, onclick: () => { abrirRegistro(r._t, { existing: r, ref, keepEstado: true, onDone: () => app.route() }); } }, 'Editar o reatribuir')) }] })), actions: [{ label: 'Cerrar', variant: 'primary' }] });
  };

  const tabla = dataTable({ rows: filas, pageSize: 20,
    empty: { title: 'Aún no hay personas del equipo activas', text: 'Crea los usuarios en Supabase y actívalos con users_template.sql (guía de configuración). Cuando existan, aquí verás una fila por persona.', example: 'Recepción 1: 2 cierres, 5 tareas hechas · Comercial 1: 3 cierres' },
    columns: [
      { key: 'p', label: 'Persona', render: (f) => h('button', { type: 'button', class: 'btn btn-link', onclick: () => detalle(f.p) }, app.persona(f.p.id) || '(sin nombre)') },
      { key: 'c', label: 'Cierres', sortable: false, render: (f) => h('div', {}, h('strong', {}, f.res.cierres.length), f.res.cierres.length ? h('ul', { style: { margin: '.2rem 0 0', paddingLeft: '1rem', fontSize: '.85rem' } }, f.res.cierres.map((s) => h('li', {}, `${s.cliente_nombre} · ${ref.offerById.get(s.offer_id)?.nombre.split(':')[0].split(' (')[0] || ''} · ${fmtSoles(s.monto)} · ${fmtDay(s.fecha)}`))) : h('div', { class: 'muted' }, 'Sin cierres')) },
      { key: 't', label: 'Tareas', sortable: false, render: (f) => { const t = f.res.tareas; return h('div', {}, `${t.hechas} hechas de ${t.asignadas}`, h('div', { class: 'muted' }, `${t.en_curso} en curso · ${t.bloqueadas} bloqueadas · ${t.vencidas} vencidas`), t.hechas ? h('div', { class: 'muted' }, `A tiempo: ${t.a_tiempo} de ${t.hechas} (${fmtPct((t.a_tiempo / t.hechas) * 100)})`) : null); } },
      { key: 'm', label: 'Metas', sortable: false, render: (f) => (f.metas.length ? h('div', {}, f.metas.map((m) => h('div', { style: { marginBottom: '.3rem' } }, `${m.nombre}: ${m.logrado} de ${m.meta}${m.unidad ? ' ' + m.unidad : ''} `, semBadge(m.sem, fmtPct(m.pct), true)))) : badge('Sin meta definida', 'neutral')) },
      { key: 'q', label: 'Calidad de lo que guarda', sortable: false, render: (f) => { const b = f.res.borradores; return h('div', {}, `${b.enviados} guardados`, h('div', { class: 'muted' }, `${b.aprobados} aprobados · ${b.rechazados} rechazados · ${b.pendientes} pendientes`), h('div', { class: 'muted' }, `Días con hoja llena: ${f.res.diasLlenos}`)); } },
    ] });

  // --- gestión de metas
  const fG = { trab: q.gt || '', desde: q.gd || '', hasta: q.gh || '' };
  const metasVis = D.staff_goals.filter((g) => (!fG.trab || g.trabajador_id === fG.trab) && (!fG.hasta || g.vigente_desde <= fG.hasta) && (!fG.desde || !g.vigente_hasta || g.vigente_hasta >= fG.desde));
  const goalFields = [
    { name: 'trabajador_id', label: 'Persona', type: 'select', required: true, options: gente.map((p) => ({ value: p.id, label: p.full_name })), full: true },
    { name: 'metrica', label: 'Métrica', type: 'select', required: true, default: 'cierres', options: Object.entries(METRICAS).map(([value, m]) => ({ value, label: m.label })) },
    { name: 'periodo', label: 'Periodo de la meta', type: 'select', required: true, default: 'semana', options: [{ value: 'semana', label: 'Por semana' }, { value: 'ola', label: 'Por ola' }] },
    { name: 'nombre_metrica', label: 'Nombre (solo si la métrica es "Otra")', type: 'text', maxlength: 60 }, { name: 'unidad', label: 'Unidad (opcional)', type: 'text', maxlength: 30, placeholder: 'reseñas, llamadas…' },
    { name: 'wave_id', label: 'Ola (si el periodo es por ola)', type: 'select', options: D.waves.map((w) => ({ value: w.id, label: w.nombre })) }, { name: 'valor', label: 'Valor de la meta', type: 'number', required: true, min: 0 },
    { name: 'vigente_desde', label: 'Vigente desde', type: 'date', required: true, default: weekStart(hoy) }, { name: 'vigente_hasta', label: 'Vigente hasta (vacío = sigue)', type: 'date' }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
  ];
  const validar = (v) => { if (v.metrica === 'otra' && !v.nombre_metrica) throw new Error('Si la métrica es "Otra", ponle un nombre.'); if (v.vigente_hasta && v.vigente_hasta < v.vigente_desde) throw new Error('"Hasta" debe ser después de "desde".'); if (v.periodo === 'ola' && !v.wave_id) throw new Error('Elige la ola de la meta.'); };
  const nueva = () => openForm({ title: 'Nueva meta', intro: 'Las metas arrancan vacías: tú las creas cuando tengas las métricas. Cada semana se mide contra la meta vigente esa semana.', fields: goalFields, size: 'lg',
    onSubmit: async (v) => {
      validar(v);
      const previa = D.staff_goals.find((g) => g.trabajador_id === v.trabajador_id && g.metrica === v.metrica && g.periodo === v.periodo && (g.metrica !== 'otra' || g.nombre_metrica === v.nombre_metrica) && !g.vigente_hasta && g.vigente_desde < v.vigente_desde);
      if (previa) await app.db.update('staff_goals', previa.id, { vigente_hasta: addDays(v.vigente_desde, -1) });
      await app.db.insert('staff_goals', { ...v, wave_id: v.periodo === 'ola' ? v.wave_id : null }); toast('Meta creada.'); app.route();
    } });
  const cambiarDesde = (g) => openForm({ title: 'Cambiar el valor de la meta', intro: 'La meta anterior se cierra el día antes y se crea una nueva. Las semanas anteriores NO se recalculan.', fields: [{ name: 'valor', label: 'Nuevo valor', type: 'number', required: true, min: 0 }, { name: 'desde', label: 'Rige desde', type: 'date', required: true, default: weekStart(hoy) }], values: { valor: g.valor },
    onSubmit: async (v) => { if (v.desde <= g.vigente_desde) throw new Error('La fecha debe ser posterior al inicio de la meta actual. Para corregir una meta, usa "Corregir".'); const { cierre, nueva: n } = versionarMeta(g, v.valor, v.desde); await app.db.update('staff_goals', g.id, cierre.patch); await app.db.insert('staff_goals', n); toast('Meta cambiada desde ' + fmtDate(v.desde) + '.'); app.route(); } });
  const corregir = (g) => openForm({ title: 'Corregir meta (afecta todo su periodo)', intro: 'Úsalo solo para corregir un error: cambia el valor en TODAS las semanas que cubre. Para un cambio real, usa "Cambiar desde…".', fields: goalFields, values: g, size: 'lg', submitLabel: 'Guardar corrección', onSubmit: async (v) => { validar(v); await app.db.update('staff_goals', g.id, { ...v, wave_id: v.periodo === 'ola' ? v.wave_id : null }); toast('Meta corregida.'); app.route(); } });
  const retro = (g) => openForm({ title: 'Aplicar esta meta a semanas anteriores', intro: 'Acción explícita: la meta empezará a regir desde la fecha que elijas y las semanas anteriores se recalcularán contra ella.', fields: [{ name: 'desde', label: 'Aplicar desde', type: 'date', required: true, max: g.vigente_desde }], values: { desde: g.vigente_desde }, submitLabel: 'Aplicar',
    onSubmit: async (v) => { if (!(await confirmDialog({ title: 'Confirmar', message: `Las semanas desde el ${fmtDate(v.desde)} se compararán contra esta meta. ¿Seguro?`, confirmLabel: 'Sí, aplicar' }))) throw new Error('Cancelado.'); await app.db.update('staff_goals', g.id, { vigente_desde: v.desde }); toast('Meta aplicada a semanas anteriores.'); app.route(); } });
  const anotar = (g) => openForm({ title: `Anotar logrado: ${g.nombre_metrica}`, fields: [{ name: 'semana_inicio', label: 'Semana (lunes)', type: 'date', required: true, default: semana }, { name: 'valor', label: 'Logrado', type: 'number', required: true, min: 0 }],
    onSubmit: async (v) => { const sem = weekStart(v.semana_inicio); await app.db.upsert('staff_goal_logros', { goal_id: g.id, semana_inicio: sem, valor: v.valor }, ['goal_id', 'semana_inicio']); toast('Anotado.'); app.route(); } });
  const borrar = async (g) => { if (!(await confirmDialog({ title: 'Borrar meta', message: 'Borrar la meta quita su porcentaje de todas las semanas que cubría. ¿Seguro?', danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove('staff_goals', g.id); toast('Meta borrada.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const goalTabla = dataTable({ rows: metasVis, pageSize: 10, dense: true,
    empty: { title: 'No hay metas cargadas', text: 'Ninguna meta por trabajador viene cargada. Cuando tengas las métricas, crea la primera con "Nueva meta".', example: 'Recepción 1 · Cierres · 3 por semana · desde 23/03' },
    columns: [{ key: 't', label: 'Persona', render: (g) => nombrePerfil(g.trabajador_id) }, { key: 'm', label: 'Métrica', render: (g) => (g.metrica === 'otra' ? g.nombre_metrica : METRICAS[g.metrica].label) }, { key: 'valor', label: 'Meta', render: (g) => `${g.valor}${g.unidad ? ' ' + g.unidad : ''} / ${g.periodo === 'semana' ? 'semana' : 'ola'}` }, { key: 'v', label: 'Vigencia', render: (g) => `${fmtDate(g.vigente_desde)} → ${g.vigente_hasta ? fmtDate(g.vigente_hasta) : 'sigue'}` },
      { key: 'a', label: '', sortable: false, class: 'right', render: (g) => h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => cambiarDesde(g) }, 'Cambiar desde…'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => corregir(g) }, 'Corregir'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => retro(g) }, 'Aplicar a semanas anteriores'), g.metrica === 'otra' && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => anotar(g) }, 'Anotar logrado'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrar(g) }, 'Borrar')) }] });
  const gsel = h('div', { class: 'filters' },
    h('div', { class: 'field' }, h('label', { for: 'gt' }, 'Persona'), h('select', { id: 'gt', onchange: (e) => go({ gt: e.target.value, gd: fG.desde, gh: fG.hasta }) }, [['', 'Todas'], ...gente.map((p) => [p.id, p.full_name])].map(([v, l]) => h('option', { value: v, selected: v === fG.trab }, l)))),
    h('div', { class: 'field' }, h('label', { for: 'gd' }, 'Vigentes desde'), h('input', { id: 'gd', type: 'date', value: fG.desde, onchange: (e) => go({ gt: fG.trab, gd: e.target.value, gh: fG.hasta }) })), h('div', { class: 'field' }, h('label', { for: 'gh' }, 'Vigentes hasta'), h('input', { id: 'gh', type: 'date', value: fG.hasta, onchange: (e) => go({ gt: fG.trab, gd: fG.desde, gh: e.target.value }) })));

  const csv = () => downloadText(`cumplimiento-${desde}-${hasta}.csv`, toCSV(filas, [{ key: 'p', label: 'persona', get: (f) => f.p.full_name }, { key: 'cierres', label: 'cierres', get: (f) => f.res.cierres.length }, { key: 'clientes', label: 'clientes cerrados', get: (f) => f.res.cierres.map((s) => s.cliente_nombre).join(' | ') },
    { key: 'ta', label: 'tareas asignadas', get: (f) => f.res.tareas.asignadas }, { key: 'th', label: 'tareas hechas', get: (f) => f.res.tareas.hechas }, { key: 'tv', label: 'tareas vencidas', get: (f) => f.res.tareas.vencidas },
    { key: 'm', label: 'metas', get: (f) => (f.metas.length ? f.metas.map((m) => `${m.nombre}: ${m.logrado}/${m.meta} (${fmtPct(m.pct)})`).join(' | ') : 'Sin meta definida') },
    { key: 'be', label: 'registros guardados', get: (f) => f.res.borradores.enviados }, { key: 'ba', label: 'aprobados', get: (f) => f.res.borradores.aprobados }, { key: 'br', label: 'rechazados', get: (f) => f.res.borradores.rechazados }, { key: 'dl', label: 'días con hoja llena', get: (f) => f.res.diasLlenos }]), 'text/csv;charset=utf-8');

  const semanasOpts = weeksBetween(P.fecha_inicio_plan || '2026-01-01', hoy > (P.fecha_fin_plan || '2026-12-31') ? P.fecha_fin_plan : hoy).reverse();
  return h('div', {},
    pageHeader('Cumplimiento del equipo', { actions: [h('button', { type: 'button', class: 'btn', onclick: csv }, 'Exportar CSV'), h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Imprimir resumen semanal')],
      help: 'Solo tú ves esta pantalla. Cuenta únicamente lo APROBADO. Si no hay meta cargada para una persona, solo ves lo hecho (cierres, tareas, registros guardados) con el texto "Sin meta definida", sin porcentaje ni semáforo. Con meta, se mide contra la meta vigente esa semana: verde desde 90%, amarillo de 60% a 89%, rojo menos de 60%. Toca el nombre de una persona para ver cada registro suyo. Aquí no hay comisiones ni cálculos de pago.' }),
    h('p', { class: 'print-only' }, `Cumplimiento del equipo · ${fmtDate(desde)} al ${fmtDate(hasta)}`),
    tabs([['semana', 'Por semana'], ['ola', 'Por ola'], ['plan', 'Plan de metas sugerido']], vista, (v) => go({ vista: v })),
    vista === 'plan' ? await vistaPlanMetas(app) : h('div', {},     h('div', { class: 'filters' }, vista === 'semana' ? h('div', { class: 'field' }, h('label', { for: 'sw' }, 'Semana (lunes)'), h('select', { id: 'sw', onchange: (e) => go({ semana: e.target.value }) }, semanasOpts.map((w) => h('option', { value: w, selected: w === semana }, `${fmtDay(w)} al ${fmtDay(addDays(w, 6))}`)))) : h('div', { class: 'field' }, h('label', { for: 'so' }, 'Ola'), h('select', { id: 'so', onchange: (e) => go({ ola: e.target.value }) }, D.waves.map((w) => h('option', { value: w.id, selected: w.id === ola.id }, w.nombre))))),
    card(vista === 'semana' ? `Semana del ${fmtDate(desde)} al ${fmtDate(hasta)}` : `Ola "${ola.nombre}"`, tabla)),
    ...(vista === 'plan' ? [] : [card('Gestión de metas', h('div', { class: 'btn-row no-print', style: { marginBottom: '.6rem' } }, h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-nueva-meta', onclick: nueva }, '+ Nueva meta')), gsel, goalTabla)]));
}
