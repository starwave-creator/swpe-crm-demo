// KPIs y embudo: seis indicadores semanales con semáforo, avance por ola, embudo real frente a supuestos y origen por canal.
import { h } from '../ui/dom.js';
import { pageHeader, card, tabs, dataTable, semBadge, badge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { semaforo, semaforoVideos, embudo, fmtPct, pct, sum } from '../lib/calc.js';
import * as M from '../lib/metrics.js';
import { ventanaOla, olaDeFecha } from '../lib/olas.js';
import { inscripcionesMeta, ingresosPasesMensualidades, metasPeriodo, avanceMeta, mesesMinimos } from '../lib/metas-inscripcion.js';
import { fmtSoles, fmtInt } from '../lib/money.js';
import { fmtDay, fmtDate, addDays, weeksBetween, weekStart, inRange } from '../lib/dates.js';
import { aprob, SEMAFORO_LEYENDA } from './_common.js';
import { abrirRegistro, REGISTROS, loadRef } from './formularios.js';
import { cargarDatosTablero } from './tablero.js';
import { ayudaItem } from './_common.js';
import { abrirCierreSemana, hojasCerradas } from './cierre-semana.js';

const ORDEN = { rojo: 0, amarillo: 1, verde: 2 };
export default async function kpis(app, q) {
  const admin = app.isAdmin();
  const tab = q.tab || 'semanal';
  const cierres = await app.db.list('week_closings');
  const D = await cargarDatosTablero(app);
  const K = D.k, P = app.params, hoy = app.hoy();   // K = filas unificadas: registro del día + lo calculado desde socios + datos de la red social y anuncios
  const um = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const desde = P.fecha_inicio_plan || '2026-01-01', hasta = P.fecha_fin_plan || '2026-12-31';
  const ultima = weekStart(hoy < hasta ? hoy : hasta);
  const go = (t) => { location.hash = '#/kpis' + (t === 'semanal' ? '' : '?tab=' + t); };

  const waveDe = (sem) => M.metaSemanalConsultas && D.waves.find((w) => inRange(addDays(sem, 2), w.fecha_inicio, w.fecha_fin)) || D.waves.find((w) => inRange(addDays(sem, 6), w.fecha_inicio, w.fecha_fin));
  const celda = (valor, meta, tipo) => {
    if (meta == null) return h('span', {}, fmtInt(valor));
    const s = tipo === 'videos' ? semaforoVideos(valor) : semaforo(valor, meta, um);
    return h('div', {}, fmtInt(valor), ' ', h('span', { class: 'muted' }, '/ ' + meta), h('div', {}, semBadge(s, fmtPct(pct(valor, meta)), true)));
  };
  const semanas = weeksBetween(desde, ultima).reverse();
  const filas = semanas.map((w) => {
    const rows = K.filter((k) => inRange(k.fecha, w, addDays(w, 6)));
    const v = Object.fromEntries(M.CAMPOS.map((c) => [c, sum(rows, (k) => k[c])]));
    const ola = waveDe(w);
    const metas = { consultas: ola?.meta_consultas_semana ?? null, reactivaciones: P.meta_reactivaciones ?? null, referidos: P.meta_referidos ?? null };
    const sems = [metas.consultas != null && semaforo(v.consultas, metas.consultas, um), metas.reactivaciones != null && semaforo(v.reactivaciones, metas.reactivaciones, um), metas.referidos != null && semaforo(v.referidos, metas.referidos, um), semaforoVideos(v.videos)].filter(Boolean);
    const peor = sems.sort((a, b) => ORDEN[a] - ORDEN[b])[0];
    return { w, v, ola, metas, peor, hayDatos: rows.length > 0 };
  });
  const tablaSemanal = dataTable({ rows: filas, pageSize: 12, dense: true,
    empty: { title: 'Aún no hay semanas', text: 'Aparecerán cuando empiece el plan.' },
    columns: [
      { key: 'w', label: 'Semana', render: (r) => h('div', {}, `${fmtDay(r.w)} al ${fmtDay(addDays(r.w, 6))}`, h('div', { class: 'muted' }, r.ola?.nombre || '')), nowrap: true },
      { key: 'c', label: 'Consultas', sortable: false, render: (r) => celda(r.v.consultas, r.metas.consultas) }, { key: 'vi', label: 'Visitas', sortable: false, render: (r) => fmtInt(r.v.visitas) },
      { key: 'i', label: 'Inscripciones', sortable: false, render: (r) => fmtInt(r.v.inscripciones) }, { key: 'rn', label: 'Renovaciones', sortable: false, render: (r) => fmtInt(r.v.renovaciones) },
      { key: 'r', label: 'Reactivaciones', sortable: false, render: (r) => celda(r.v.reactivaciones, r.metas.reactivaciones) }, { key: 'rf', label: 'Referidos', sortable: false, render: (r) => celda(r.v.referidos, r.metas.referidos) },
      { key: 'vd', label: 'Videos', sortable: false, render: (r) => celda(r.v.videos, 3, 'videos') },
      { key: 's', label: 'Semáforo', sortable: false, render: (r) => (r.hayDatos ? semBadge(r.peor, r.peor ? undefined : 'Sin meta definida') : badge('Sin datos aprobados', 'neutral')) },
    ] });
  const porOla = dataTable({ rows: D.waves, pageSize: 10, dense: true, columns: [
    { key: 'nombre', label: 'Ola', render: (w) => h('div', {}, h('strong', {}, w.nombre), h('div', { class: 'muted' }, `${fmtDate(w.fecha_inicio)} al ${fmtDate(w.fecha_fin)}`)) },
    ...[['consultas', 'Consultas'], ['visitas', 'Visitas o pruebas'], ['inscripciones', 'Inscripciones']].map(([c, l]) => ({ key: c, label: l, sortable: false, render: (w) => { const real = M.totales(K, ventanaOla(D.waves, w).desde, w.fecha_fin)[c]; const meta = w['meta_' + c]; return h('div', {}, `${fmtInt(real)} / ${meta}`, h('div', {}, K.length ? semBadge(semaforo(real, meta, um), fmtPct(pct(real, meta)), true) : badge('Sin datos aún', 'neutral'))); } })),
  ] });
  const tik = D.channels.find((c) => c.nombre === 'red social');
  const tikPros = tik ? D.consultas.filter((p) => p.canal_id === tik.id) : [];
  const seg = M.seguidoresSerie(K, hoy).pop();
  const fijar = () => openForm({
    title: 'Metas por fijar', intro: 'El informe pide fijar estas metas con datos reales. Mientras estén vacías, esos indicadores salen "Sin meta definida".',
    fields: [['meta_reactivaciones', 'Meta semanal de reactivaciones'], ['meta_referidos', 'Meta semanal de referidos'], ['meta_visitas_perfil', 'Meta de visitas al perfil de la red social'], ['meta_consultas_red_social', 'Meta de consultas "los vi en la red social"']].map(([name, label]) => ({ name, label, type: 'number', min: 0, integer: true })),
    values: P, onSubmit: async (v) => { const sets = await app.db.list('settings'); for (const [k, val] of Object.entries(v)) { const s = sets.find((x) => x.clave === k); if (s && s.valor !== val) await app.db.update('settings', s.id, { valor: val }); } await app.refreshParams(); toast('Metas guardadas.'); app.route(); },
  });

  // Ronda 11: metas del periodo (parámetros editables en Ajustes) frente a las inscripciones reales (membresías de 3 meses o más) y los ingresos por pases de día y mensualidades.
  const metasDelPeriodo = () => {
    const mp = metasPeriodo(P), planes = D.offer_plans, minM = mesesMinimos(P);
    const filaMeta = (titulo, tramo, metas) => {
      const real = tramo.desde && tramo.hasta ? inscripcionesMeta(D.memberships, planes, P, tramo.desde, tramo.hasta).length : 0;
      const cols = metas.map(([etq, valor]) => { const a = avanceMeta(real, valor); return h('td', {}, valor === null ? h('span', { class: 'muted' }, 'Sin definir') : h('div', {}, `${etq}: ${fmtInt(valor)} · ${a.pct}%`, h('div', {}, badge(a.estado === 'cumplida' ? '✔ Cumplida' : '… En camino', a.estado === 'cumplida' ? 'verde' : 'neutral')))); });
      return h('tr', {}, h('td', {}, h('strong', {}, titulo), h('div', { class: 'muted' }, tramo.desde && tramo.hasta ? `${fmtDate(tramo.desde)} al ${fmtDate(tramo.hasta)}` : 'Sin fechas')), h('td', { 'data-real-periodo': titulo }, fmtInt(real)), ...cols);
    };
    const ing = ingresosPasesMensualidades({ membresias: D.memberships, pases: D.day_passes, planes, params: P, desde: mp.periodo.desde, hasta: mp.periodo.hasta });
    return card('Metas del periodo (provisionales)',
      h('p', { class: 'muted', id: 'metas-periodo-ayuda' }, `Cuenta como inscripción toda membresía de ${minM} meses o más (nueva o renovación). No cuentan: planes de menos de ${minM} meses, segunda cuota, pase de día, pase de prueba, ni lo rechazado o anulado. Las metas son provisionales: se recalibran con los datos reales del negocio y las cambia el administrador en Ajustes › Parámetros.`),
      h('div', { class: 'table-scroll' }, h('table', { class: 'table', id: 'tabla-metas-periodo' }, h('thead', {}, h('tr', {}, ['Periodo', 'Inscripciones reales', 'Meta', 'Otras metas'].map((x) => h('th', {}, x)))), h('tbody', {},
        filaMeta('Periodo del plan', mp.periodo, [['Base', mp.periodo.base], ['Punto bajo', mp.periodo.bajo], ['Punto alto', mp.periodo.alto]]),
        filaMeta('Periodo del contrato', mp.contrato, [['Base', mp.contrato.base], ['Piso comercial', mp.contrato.piso]])))),
      h('div', { class: 'stat-row', id: 'ingresos-pases-mensualidades' }, h('span', {}, 'Ingresos por pases de día y mensualidades del periodo'), h('strong', {}, fmtSoles(ing.total)), h('span', { class: 'muted' }, ` (pases de día ${fmtSoles(ing.pases)} · mensualidades ${fmtSoles(ing.mensualidades)})`)));
  };

  let cuerpo;
  if (tab === 'semanal') {
    cuerpo = h('div', {}, h('p', { class: 'muted' }, SEMAFORO_LEYENDA, ' Videos: 3 o más verde, 2 amarillo, 1 o ninguno rojo.'),
      card('Seis indicadores por semana', h('p', { class: 'muted' }, 'Visitas e inscripciones se miden contra la meta de cada ola (tabla de abajo). Reactivaciones y referidos aparecen con semáforo cuando se fije su meta.'), tablaSemanal),
      metasDelPeriodo(),
      card('Avance por ola', porOla),
      card('Qué significa cada indicador', h('ul', { class: 'checklist' }, (D.indicators || []).filter((i) => ['consultas', 'visitas', 'inscripciones', 'reactivaciones', 'renovaciones', 'referidos', 'videos', 'semaforo'].includes(i.clave)).map((i) => h('li', {}, h('div', {}, h('strong', {}, i.nombre), h('div', { class: 'muted' }, ayudaItem(i.ayuda, i.informe_ref))))))),
      card('red social', h('div', { class: 'stat-row' }, h('span', {}, 'Seguidores (último dato)'), h('strong', {}, seg ? `${fmtInt(seg.valor)} (${fmtDay(seg.fecha)})` : 'Sin dato')), h('div', { class: 'stat-row' }, h('span', {}, 'Consultas con "los vi en la red social"'), h('strong', {}, `${fmtInt(tikPros.length)}${P.meta_consultas_red_social != null ? ' / meta ' + P.meta_consultas_red_social : ' · sin meta definida'}`)),
        h('div', { class: 'stat-row' }, h('span', {}, 'Inscripciones que vinieron de la red social'), h('strong', {}, fmtInt(tikPros.filter((p) => p.se_inscribio).length))), h('div', { class: 'stat-row' }, h('span', {}, 'Visitas al perfil'), h('strong', {}, P.meta_visitas_perfil != null ? 'Meta ' + P.meta_visitas_perfil : 'Meta por fijar'))));
  } else if (tab === 'cerradas') {
    cuerpo = card('Hojas de los seis indicadores cerradas', h('p', { class: 'muted' }, 'Cada domingo el administrador cierra la hoja de la semana. Si faltó algo queda marcada "Incompleta" con la lista de lo que faltó.'), hojasCerradas({ app, cierres }));
  } else if (tab === 'embudo') {
    const fila = (nombre, t) => { const e = embudo(t); return { nombre, e }; };
    const filasE = [...D.waves.map((w) => fila(w.nombre, M.totales(K, ventanaOla(D.waves, w).desde, w.fecha_fin))), fila('Todo el plan', M.totales(K, desde, hasta))];
    const pc = (v, lo) => (v == null ? h('span', { class: 'muted' }, 'Sin datos') : h('span', {}, fmtPct(v, 1), ' ', semBadge(v >= lo ? 'verde' : 'rojo', v >= lo ? 'ok' : 'bajo')));
    const canales = M.porCanal(D.consultas, desde, hasta, D.channels);
    const anunc = D.channels.find((c) => c.nombre.toLowerCase().startsWith('anuncios'));
    const gasto = sum(D.social, (k) => k.gasto_anuncios), consA = anunc ? D.consultas.filter((p) => p.canal_id === anunc.id).length : 0;
    cuerpo = h('div', {},
      card('Embudo real por ola', h('p', { class: 'muted' }, `Supuestos del informe: consulta→visita ${P.embudo_cv_min ?? 25}% a ${P.embudo_cv_max ?? 35}%, visita→inscripción ${P.embudo_vi_min ?? 30}% a ${P.embudo_vi_max ?? 40}%. El mínimo es el que dispara la alerta.`),
        dataTable({ rows: filasE, pageSize: 10, dense: true, columns: [{ key: 'nombre', label: 'Ola' }, { key: 'c', label: 'Consultas', sortable: false, render: (r) => fmtInt(r.e.consultas) }, { key: 'v', label: 'Visitas', sortable: false, render: (r) => fmtInt(r.e.visitas) }, { key: 'i', label: 'Inscripciones', sortable: false, render: (r) => fmtInt(r.e.inscripciones) },
          { key: 'cv', label: 'Consulta → visita', sortable: false, render: (r) => pc(r.e.consultaVisita, P.embudo_cv_min ?? 25) }, { key: 'vi', label: 'Visita → inscripción', sortable: false, render: (r) => pc(r.e.visitaInscripcion, P.embudo_vi_min ?? 30) }] })),
      card('Origen de las consultas por canal', dataTable({ rows: canales, pageSize: 15, dense: true, empty: { title: 'Aún no hay consultas con canal', text: 'En la hoja de consultas (prospectos), elige "Cómo llegó" y el administrador la aprueba.', example: 'Ficha de Google: 4 consultas' }, columns: [{ key: 'nombre', label: 'Canal' }, { key: 'consultas', label: 'Consultas' }, { key: 'gasto', label: 'Gasto en anuncios', render: (c) => (anunc && c.canal?.id === anunc.id && gasto ? fmtSoles(gasto, 2) : '—') }] })),
      card('Costo por consulta (anuncios)', h('div', { class: 'stat-row' }, h('span', {}, 'Gasto total en anuncios'), h('strong', {}, fmtSoles(gasto, 2))), h('div', { class: 'stat-row' }, h('span', {}, `Costo por consulta (umbral ${fmtSoles(P.costo_consulta_max ?? 7)})`), h('strong', {}, consA ? fmtSoles(gasto / consA, 2) : 'Sin consultas de anuncios'))));
  } else {
    const ref = await loadRef();
    cuerpo = crudTable({ table: 'kpi_entries', rows: D.kEntries.slice().sort((a, b) => (a.fecha < b.fecha ? 1 : -1)), canEdit: false, pageSize: 20, empty: { title: 'Aún no hay registros aprobados', text: 'Los registros del día guardados por el equipo aparecen aquí cuando los apruebas.', example: '23/03 · 4 consultas, 2 visitas' },
      columns: [{ key: 'fecha', label: 'Fecha', render: (r) => fmtDate(r.fecha), nowrap: true }, { key: 'x', label: 'Registro', sortable: false, render: (r) => REGISTROS.kpi_entries.describe(r, ref) }, { key: 'v', label: 'Notas', sortable: false, render: (r) => r.notas || '' },
        ...(admin ? [{ key: 'a', label: '', sortable: false, render: (r) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrirRegistro('kpi_entries', { existing: r, ref, keepEstado: true, onDone: () => app.route() }) }, 'Editar') }] : [])] });
  }
  return h('div', {},
    pageHeader('KPIs y embudo', { actions: admin ? [h('button', { type: 'button', class: 'btn btn-primary', 'data-cerrar-semana': '', onclick: () => abrirCierreSemana({ app, onDone: () => app.route() }) }, 'Cerrar semana'), h('button', { type: 'button', class: 'btn', onclick: fijar }, 'Metas por fijar'), h('button', { type: 'button', class: 'btn btn-primary', onclick: () => abrirRegistro('kpi_entries', { onDone: () => app.route() }) }, '+ Registro del día')] : [],
      help: 'Se alimenta del "Registro del día" (consultas y visitas) que llena el equipo y tú apruebas; las inscripciones, reactivaciones, renovaciones y referidos se calculan solos desde los socios; videos, seguidores y gasto salen de "Datos de la red social y anuncios". Cada semana se compara con la meta de la ola vigente y se pinta verde (90% o más), amarillo (60% a 89%) o rojo (menos de 60%). Si no hay meta, dice "Sin meta definida". Solo cuentan datos aprobados.' }),
    tabs([['semanal', 'Indicadores semanales'], ['embudo', 'Embudo y canales'], ['registros', 'Registros aprobados'], ['cerradas', 'Hojas cerradas']], tab, go), cuerpo);
}
