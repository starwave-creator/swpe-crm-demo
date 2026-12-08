// Tablero estilo Power BI: filtros globales (rango de fechas y ola), tarjetas con semáforo y los gráficos del informe.
// Usa SOLO datos aprobados.
import { h, clear } from '../ui/dom.js';
import { card, semBadge } from '../ui/table.js';
import { chartCard, palette, lineStyle, baseOptions, moneyTick, destroyChartsIn } from '../charts/chart.js';
import { ganttSvg } from '../charts/gantt.js';
import { riskHeatmap } from '../charts/heatmap.js';
import { loadTables } from '../data/index.js';
import { conservarVista } from '../ui/vista.js';
import { semaforo, pct, sum, embudo, fmtPct } from '../lib/calc.js';
import { numeroVisible, etiquetaOferta } from '../lib/ofertas.js';
import { kpiDerivados, armarFilasSocios, nombreCompleto } from '../lib/socios.js';
import { ventanaOla, olaDeFecha } from '../lib/olas.js';
import { ingresosPasesMensualidades } from '../lib/metas-inscripcion.js';
import { computeAlerts, claveAlerta } from '../lib/alerts.js';
import * as M from '../lib/metrics.js';
import { fmtSoles, fmtInt, fmtDec } from '../lib/money.js';
import { fmtDay, fmtDate, diffDays, addDays, inRange } from '../lib/dates.js';
import { metaEquipoSemana } from '../lib/metas-plan.js';
import { aprob, SEMAFORO_LEYENDA, ayudaItem } from './_common.js';
import { alertasLista } from './alertas.js';

/** extras: tablas más que la pantalla necesita ({ tabla: consulta }); salen en la MISMA petición por lote que las del tablero. Quedan en D.<tabla>. */
export async function cargarDatosTablero(app, { extras = {} } = {}) {
  // Rendimiento 2: las tablas (una sola petición por lote) y los cupos salen a la vez; antes los cupos esperaban a las 27 tablas
  const [D, cupos] = await Promise.all([loadTables(app.db, {
    waves: { order: ['orden'] }, tasks: {}, deliverables: {}, offers: { order: ['orden'] }, offer_plans: {}, offer_finance: {}, kpi_entries: {}, cash_entries: {}, memberships: {}, members: {}, member_contacts: {}, day_passes: {},
    headcount_counts: {}, evidence_files: {}, prospects: {}, channels: { order: ['orden'] }, risks: { order: ['orden'] }, phases: { order: ['numero'] }, gates: { order: ['numero'] }, decisions: {}, suppliers: {}, fronts: { order: ['orden'] },
    social_metrics: {}, manual_adjustments: {}, alert_defs: {}, indicators: {},
    ...(app.isAdmin() ? { team_weekly_goals: {} } : {}),
    ...extras,
  }), app.db.rpc('cupos_por_plan').catch(() => [])]);
  D.team_weekly_goals = D.team_weekly_goals || [];
  D.cupos = cupos;
  const nom = new Map(D.members.map((m) => [m.id, nombreCompleto(m)]));
  D.kEntries = aprob(D.kpi_entries); D.hc = aprob(D.headcount_counts); D.pros = aprob(D.prospects); D.consultas = D.pros.filter((p) => !p.sin_consultas);   // consultas reales (sin el registro "Hoy no hubo consultas")
  D.msApr = aprob(D.memberships).filter((m) => !m.importado);   // membresías aprobadas (con montos); las importadas NO cuentan en caja, indicadores ni cupos
  D.sales = D.msApr;                                    // compatibilidad con vistas anteriores
  D.social = D.social_metrics;                          // datos de la red social y anuncios (los carga el admin)
  D.deriv = kpiDerivados({ membresias: D.memberships.filter((m) => !m.importado), socios: D.members.filter((m) => !m.importado), ajustes: D.manual_adjustments, planes: D.offer_plans, params: app.params });
  D.k = M.armarKpis({ k: D.kEntries, prospects: D.prospects.filter((p) => p.estado === 'aprobado'), deriv: D.deriv, social: D.social });   // filas unificadas por fecha
  D.cash = M.movimientosCaja({ membresias: D.memberships.filter((m) => !m.importado), pases: D.day_passes.filter((p) => !p.importado), cash: D.cash_entries, nombreSocio: (id) => nom.get(id) || 'socio' });
  const dpv = Number(app.params.dias_por_vencer ?? 10);
  D.filasSocios = armarFilasSocios(D.members, D.memberships, D.member_contacts, app.hoy(), dpv);
  return D;
}

export function construirAlertas(app, D, pendientes) {
  const alertas = computeAlerts({ today: app.hoy(), params: app.params, gates: D.gates, waves: D.waves, tasks: D.tasks, decisions: D.decisions, suppliers: D.suppliers, kpis: D.k, kpiEntries: D.kEntries, social: D.social, headcount: D.hc, fotosConteo: (D.evidence_files || []).filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado'), prospects: D.pros, pendProspects: D.prospects.filter((p) => p.estado === 'pendiente'), pendHeadcount: D.headcount_counts.filter((c) => c.estado === 'pendiente'), channels: D.channels, cupos: D.cupos, filasSocios: D.filasSocios, pendientes });
  const defs = new Map((D.alert_defs || []).map((d) => [d.clave, d]));
  return alertas.map((a) => { const d = defs.get(claveAlerta(a)); return { ...a, ayuda: d?.ayuda || null, informe_ref: d?.informe_ref || null }; });
}

const ofertaAOla = (o, waves) => { // la ola con la que más se solapa cada oferta
  let best = null, bestN = 0;
  for (const w of waves) { const n = Math.max(0, diffDays(o.fecha_inicio > w.fecha_inicio ? o.fecha_inicio : w.fecha_inicio, o.fecha_fin < w.fecha_fin ? o.fecha_fin : w.fecha_fin) + 1); if (n > bestN) { best = w; bestN = n; } }
  return best;
};

export function tablero(app, D, { alertas = [] } = {}) {
  const P = app.params, hoy = app.hoy();
  const planDesde = P.fecha_inicio_plan || '2026-01-01', planHasta = P.fecha_fin_plan || '2026-12-31';
  const umbral = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const f = { ola: '', desde: planDesde, hasta: planHasta, ind: 'consultas' };
  const host = h('div', {});
  const body = h('div', {});
  const pal = () => palette();

  const filtros = () => h('div', { class: 'filters no-print' },
    h('div', { class: 'field' }, h('label', { for: 'g-ola' }, 'Ola'), h('select', { id: 'g-ola', onchange: (e) => { f.ola = e.target.value; const w = D.waves.find((x) => x.id === f.ola); if (w) { f.desde = ventanaOla(D.waves, w).desde; f.hasta = w.fecha_fin; } else { f.desde = planDesde; f.hasta = planHasta; } repintar(true); } },
      h('option', { value: '' }, 'Todas las olas'), D.waves.map((w) => h('option', { value: w.id, selected: w.id === f.ola }, w.nombre)))),
    h('div', { class: 'field' }, h('label', { for: 'g-desde' }, 'Desde'), h('input', { id: 'g-desde', type: 'date', value: f.desde, onchange: (e) => { f.desde = e.target.value || planDesde; f.ola = ''; repintar(true); } })),
    h('div', { class: 'field' }, h('label', { for: 'g-hasta' }, 'Hasta'), h('input', { id: 'g-hasta', type: 'date', value: f.hasta, onchange: (e) => { f.hasta = e.target.value || planHasta; f.ola = ''; repintar(true); } })));
  let filtrosNode = filtros();

  // Ronda 4: cambiar un filtro repinta el tablero SIN mover la pagina ni perder el foco
  const repintar = (redo) => conservarVista(host, () => paint(redo));
  function paint(redoFilters) {
    if (redoFilters) { const nuevo = filtros(); filtrosNode.replaceWith(nuevo); filtrosNode = nuevo; }
    destroyChartsIn(body);
    clear(body);
    const w = D.waves.find((x) => x.id === f.ola);
    const t = M.totales(D.k, f.desde, f.hasta);
    const completo = f.desde === planDesde && f.hasta === planHasta;
    const metaDe = (campo) => (w ? w['meta_' + campo] : completo ? sum(D.waves, (x) => x['meta_' + campo]) : null);
    const caja = M.cajaTotales(D.cash, f.desde, f.hasta);
    const ofertasEnRango = D.offers.filter((o) => (w ? ofertaAOla(o, D.waves)?.id === w.id : completo || (o.fecha_fin >= f.desde && o.fecha_inicio <= f.hasta)));
    const ingresoMeta = sum(ofertasEnRango, (o) => D.offer_finance.find((x) => x.offer_id === o.id)?.ingreso_base);
    const msRango = D.msApr.filter((s) => inRange(s.fecha_pago || s.fecha_inicio, f.desde, f.hasta));
    const ingresoReal = sum(msRango, (s) => s.monto_cobrado), ingresoMatricula = sum(msRango, (s) => s.matricula_cobrada || 0);   // el ingreso incluye la matrícula; el desglose la muestra aparte

    const tarjeta = (label, valor, meta, campo, extra) => {
      const s = meta && D.k.length ? semaforo(valor, meta, umbral) : null;
      const p = meta ? pct(valor, meta) : null;
      const tr = campo ? M.tendencia(D.k, campo, hoy) : null;
      return h('div', { class: ['kpi', 'sem-' + (s || 'none')] },
        h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, extra || fmtInt(valor)),
        h('div', { class: 'kpi-meta' }, meta ? `Meta ${fmtInt(meta)} · ${fmtPct(p)}` : 'Sin meta para este rango', semBadge(s, s ? undefined : meta ? 'Sin datos aprobados aún' : 'Sin meta')),
        meta && h('div', { class: ['bar', s && 'sem-' + s] }, h('span', { style: { width: Math.min(100, p || 0) + '%' } })),
        tr && h('div', { class: ['kpi-meta', 'trend-' + tr.dir] }, tr.dir === 'up' ? '▲ ' : tr.dir === 'down' ? '▼ ' : '■ ', `${tr.actual} esta semana vs ${tr.previo} la anterior`));
    };
    const cards = h('div', { class: 'kpi-grid' },
      tarjeta('Consultas', t.consultas, metaDe('consultas'), 'consultas'), tarjeta('Visitas o pruebas', t.visitas, metaDe('visitas'), 'visitas'),
      tarjeta('Inscripciones (3 meses o más)', t.inscripciones, metaDe('inscripciones'), 'inscripciones'),
      (() => { const x = ingresosPasesMensualidades({ membresias: D.memberships, pases: D.day_passes, planes: D.offer_plans, params: app.params, desde: f.desde, hasta: f.hasta }); const k = tarjeta('Ingresos por pases de día y mensualidades', x.total, null, null, fmtSoles(x.total)); k.append(h('div', { class: 'kpi-meta', id: 'kpi-ingreso-pases-mens' }, `Pases de día: ${fmtSoles(x.pases)} · Mensualidades (menos de 3 meses): ${fmtSoles(x.mensualidades)}`)); return k; })(),
      (() => { const k = tarjeta('Ingreso por ventas', ingresoReal, ingresoMeta || null, null, fmtSoles(ingresoReal)); k.append(h('div', { class: 'kpi-meta', id: 'kpi-ingreso-matricula' }, `Incluye matrícula: ${fmtSoles(ingresoMatricula, 2)} · planes: ${fmtSoles(ingresoReal - ingresoMatricula, 2)}`)); return k; })(),
      h('div', { class: ['kpi', 'sem-' + (caja.neto >= 0 ? 'verde' : 'rojo')] }, h('div', { class: 'kpi-label' }, 'Caja neta'), h('div', { class: 'kpi-value' }, fmtSoles(caja.neto, 2)),
        h('div', { class: 'kpi-meta' }, `Ingresos ${fmtSoles(caja.ingresos)} · Egresos ${fmtSoles(caja.egresos)}`), h('div', { class: ['kpi-meta', caja.neto >= 0 ? 'trend-up' : 'trend-down'] }, caja.neto >= 0 ? '▲ A favor' : '▼ En contra')));
    const [c1, c2, c3, c4, c5, c6] = pal();

    // --- embudo real vs meta
    const e = embudo(t);
    const sCV = (P.embudo_cv_min ?? 25), eCV = (P.embudo_cv_max ?? 35), sVI = (P.embudo_vi_min ?? 30), eVI = (P.embudo_vi_max ?? 40);
    const embCard = chartCard({
      title: 'Embudo: consulta → visita → inscripción', subtitle: w ? `Ola "${w.nombre}"` : 'Rango elegido',
      aria: `Embudo real: ${t.consultas} consultas, ${t.visitas} visitas, ${t.inscripciones} inscripciones`,
      config: { type: 'bar', data: { labels: ['Consultas', 'Visitas', 'Inscripciones'], datasets: [
        { label: 'Real', data: [t.consultas, t.visitas, t.inscripciones], backgroundColor: c1 },
        ...(metaDe('consultas') != null ? [{ label: 'Meta', data: [metaDe('consultas'), metaDe('visitas'), metaDe('inscripciones')], backgroundColor: c2 }] : [])] },
        options: { ...baseOptions(), indexAxis: 'y', scales: { x: { beginAtZero: true } } } },
      legend: [{ color: c1, label: 'Real' }, { color: c2, label: 'Meta de la ola' }],
      table: { head: ['Etapa', 'Real', 'Meta'], rows: [['Consultas', t.consultas, metaDe('consultas') ?? '—'], ['Visitas', t.visitas, metaDe('visitas') ?? '—'], ['Inscripciones', t.inscripciones, metaDe('inscripciones') ?? '—']] },
    });
    const conv = card('Conversión real frente a los supuestos',
      ...[['Consulta → visita', e.consultaVisita, sCV, eCV], ['Visita → inscripción', e.visitaInscripcion, sVI, eVI]].map(([l, v, lo, hi]) => {
        const s = v == null ? null : v >= lo ? 'verde' : 'rojo';
        return h('div', { class: 'stat-row' }, h('span', {}, l, h('div', { class: 'muted' }, `Supuesto: ${lo}% a ${hi}%`)), h('span', {}, v == null ? 'Sin datos' : fmtPct(v, 1), ' ', s && semBadge(s, s === 'verde' ? 'Dentro del supuesto' : 'Bajo el mínimo')));
      }), h('p', { class: 'muted', style: { marginTop: '.5rem' } }, 'Los porcentajes del informe son supuestos de trabajo; aquí se comparan con lo real aprobado.'));

    // --- línea semanal
    const serie = M.serieSemanal(D.k, f.desde, f.hasta);
    const IND = [['consultas', 'Consultas'], ['visitas', 'Visitas'], ['inscripciones', 'Inscripciones'], ['reactivaciones', 'Reactivaciones'], ['renovaciones', 'Renovaciones'], ['referidos', 'Referidos'], ['videos', 'Videos']];
    // La pestana del indicador semanal repinta SOLO esta tarjeta (ronda 4): el resto del tablero y el scroll no se tocan.
    const lineaHost = h('div', { 'data-fk': 'linea-semanal' });
    const pintarLinea = () => {
      const METRICA_EQUIPO = { consultas: 'consultas', visitas: 'visitas', inscripciones: 'cierres' };
      const delEquipo = METRICA_EQUIPO[f.ind] && D.team_weekly_goals.length ? serie.map((s) => metaEquipoSemana(D.team_weekly_goals, METRICA_EQUIPO[f.ind], s.semana)) : null;
      const metaSem = delEquipo || (f.ind === 'consultas' ? serie.map((s) => M.metaSemanalConsultas(D.waves, s.semana)) : f.ind === 'videos' ? serie.map(() => 3) : null);
      lineaHost.replaceChildren(h('div', { class: 'tabs no-print', role: 'tablist' }, IND.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'data-fk': 'tab-ind:' + k, 'aria-selected': k === f.ind ? 'true' : 'false', class: ['tab', k === f.ind && 'on'], onclick: () => conservarVista(host, () => { destroyChartsIn(lineaHost); f.ind = k; pintarLinea(); }) }, l))),
        chartCard({
          title: `${IND.find((x) => x[0] === f.ind)[1]} por semana`, subtitle: ['consultas', 'visitas', 'inscripciones'].includes(f.ind) && D.team_weekly_goals.length ? 'La línea punteada es la meta semanal del equipo (la misma del plan de metas).' : f.ind === 'consultas' ? 'La línea punteada es la meta semanal de la ola vigente.' : f.ind === 'videos' ? 'La línea punteada es el mínimo de 3 videos por semana.' : 'Sin meta definida para este indicador.',
          aria: `Línea semanal de ${f.ind}`,
          config: { type: 'line', data: { labels: serie.map((s) => 'Sem. ' + s.label), datasets: [
            { label: 'Real', data: serie.map((s) => s[f.ind]), ...lineStyle(c1) }, ...(metaSem ? [{ label: 'Meta', data: metaSem, ...lineStyle(c2, [6, 5]), pointRadius: 0 }] : [])] },
            options: { ...baseOptions(), scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } },
          legend: [{ color: c1, label: 'Real (línea continua)' }, ...(metaSem ? [{ color: c2, label: 'Meta (línea punteada)' }] : [])],
          table: { head: ['Semana', 'Real', 'Meta'], rows: serie.map((s, i) => ['Sem. ' + s.label, s[f.ind], metaSem?.[i] ?? '—']) },
        }));
    };
    pintarLinea();
    const lineaCard = lineaHost;

    // --- canales y costo por consulta
    const canales = M.porCanal(D.consultas, f.desde, f.hasta, D.channels);
    const canalCard = chartCard({
      title: 'Consultas por canal de origen', subtitle: 'Según "Cómo llegó" en la hoja de consultas (prospectos aprobados).', aria: 'Barras de consultas por canal',
      config: { type: 'bar', data: { labels: canales.map((c) => c.nombre), datasets: [{ label: 'Consultas', data: canales.map((c) => c.consultas), backgroundColor: c1 }] }, options: { ...baseOptions({ plugins: { legend: { display: false } } }), indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } },
      table: { head: ['Canal', 'Consultas'], rows: canales.map((c) => [c.nombre, c.consultas]) }, height: 'normal',
    });
    const anunc = D.channels.find((c) => c.nombre.toLowerCase().startsWith('anuncios'));
    const costo = anunc ? M.costoDiario(D.social, D.consultas, anunc.id, f.desde, f.hasta) : [];
    const maxC = Number(P.costo_consulta_max ?? 7);
    const costoCard = chartCard({
      title: 'Costo por consulta de anuncios', subtitle: `Gasto ÷ consultas del canal "Anuncios". Umbral: ${fmtSoles(maxC)}.`, aria: 'Costo por consulta diario frente al umbral',
      config: { type: 'line', data: { labels: costo.map((c) => c.label), datasets: [{ label: 'Costo por consulta (S/)', data: costo.map((c) => (c.costo == null ? null : Number(c.costo.toFixed(2)))), ...lineStyle(c1) }, { label: `Umbral S/${maxC}`, data: costo.map(() => maxC), ...lineStyle(c5, [6, 5]), pointRadius: 0 }] }, options: { ...baseOptions(), scales: { y: { beginAtZero: true, ticks: { callback: moneyTick } } } } },
      legend: [{ color: c1, label: 'Costo por consulta' }, { color: c5, label: 'Umbral (punteada)' }],
      table: { head: ['Día', 'Gasto', 'Consultas', 'Costo'], rows: costo.map((c) => [c.label, fmtSoles(c.gasto, 2), c.consultas, c.costo == null ? 'sin consultas' : fmtSoles(c.costo, 2)]) },
    });

    // --- inscritos por oferta frente a escenarios, e ingreso real frente al esperado
    const vpo = M.ventasPorOferta(D.msApr.filter((s) => inRange(s.fecha_inicio, f.desde, f.hasta)), D.offers);
    const fin = (o) => D.offer_finance.find((x) => x.offer_id === o.id) || {};
    const numsOf = numeroVisible(D.offers), etqOf = (o) => (numsOf.get(o.id) ? 'Oferta ' + numsOf.get(o.id) : 'Archivada: ' + (o.nombre.length > 16 ? o.nombre.slice(0, 15) + '…' : o.nombre));   // ronda 12: 1, 2, 3... entre las activas
    const ofCard = chartCard({
      title: 'Inscritos por oferta frente a los escenarios (13 / 28 / 48)', subtitle: 'Los escenarios del informe son supuestos; "Real" son las ventas aprobadas.', aria: 'Inscritos reales por oferta frente a escenarios prudente, base y alto',
      config: { type: 'bar', data: { labels: D.offers.map(etqOf), datasets: [
        { label: 'Real', data: vpo.map((v) => v.inscritos), backgroundColor: c1 }, { label: 'Prudente', data: D.offers.map((o) => fin(o).inscritos_prudente ?? 0), backgroundColor: c6 },
        { label: 'Base', data: D.offers.map((o) => fin(o).inscritos_base ?? 0), backgroundColor: c3 }, { label: 'Alto', data: D.offers.map((o) => fin(o).inscritos_alto ?? 0), backgroundColor: c2 }] }, options: { ...baseOptions(), scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } },
      table: { head: ['Oferta', 'Real', 'Prudente', 'Base', 'Alto'], rows: D.offers.map((o, i) => [etiquetaOferta(D.offers, o), vpo[i].inscritos, fin(o).inscritos_prudente ?? '—', fin(o).inscritos_base ?? '—', fin(o).inscritos_alto ?? '—']) },
    });
    const ingCard = chartCard({
      title: 'Ingreso real frente al esperado (escenario base)', aria: 'Ingreso real por oferta frente al esperado',
      config: { type: 'bar', data: { labels: D.offers.map(etqOf), datasets: [{ label: 'Real', data: vpo.map((v) => v.ingreso), backgroundColor: c1 }, { label: 'Esperado (base)', data: D.offers.map((o) => fin(o).ingreso_base ?? 0), backgroundColor: c2 }] }, options: { ...baseOptions(), scales: { y: { beginAtZero: true, ticks: { callback: moneyTick } } } } },
      table: { head: ['Oferta', 'Real', 'Esperado'], rows: D.offers.map((o, i) => [etiquetaOferta(D.offers, o), fmtSoles(vpo[i].ingreso), fmtSoles(fin(o).ingreso_base)]) },
    });

    // --- avance del plan
    const est = M.tareasPorEstado(D.tasks);
    const entHechos = D.deliverables.length ? (D.deliverables.filter((d) => d.estado === 'hecho').length / D.deliverables.length) * 100 : null;
    const ESTADOS = [['pendiente', 'Pendiente', c6], ['en_curso', 'En curso', c1], ['hecho', 'Hecho', c3], ['bloqueado', 'Bloqueado', c5]];
    const donaCard = chartCard({
      title: 'Avance del plan: tareas por estado', subtitle: `Entregables hechos: ${entHechos == null ? '—' : fmtPct(entHechos)} (${D.deliverables.filter((d) => d.estado === 'hecho').length} de ${D.deliverables.length})`, aria: 'Dona de tareas por estado',
      config: { type: 'doughnut', data: { labels: ESTADOS.map((x) => x[1]), datasets: [{ data: ESTADOS.map(([k]) => est[k]), backgroundColor: ESTADOS.map((x) => x[2]), borderWidth: 2, borderColor: css2('--surface') }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, cutout: '58%' } },
      table: { head: ['Estado', 'Tareas'], rows: ESTADOS.map(([k, l]) => [l, est[k]]) },
    });
    const apilado = (grupos, key) => { const A = M.tareasApiladas(D.tasks, grupos, key); return { type: 'bar', data: { labels: grupos.map((g) => g.label), datasets: ESTADOS.map(([k, l, c]) => ({ label: l, data: A.map((a) => a[k]), backgroundColor: c })) }, options: { ...baseOptions(), scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } } }; };
    const frenteCard = chartCard({ title: 'Tareas por frente', aria: 'Barras apiladas de tareas por frente y estado', config: apilado(D.fronts.map((x) => ({ id: x.id, label: x.nombre.split(' ')[0] + (x.nombre.split(' ')[1] ? ' ' + x.nombre.split(' ')[1] : '') })), (t) => t.front_id), table: { head: ['Frente', ...ESTADOS.map((x) => x[1])], rows: D.fronts.map((fr) => { const a = M.tareasPorEstado(D.tasks.filter((t) => t.front_id === fr.id)); return [fr.nombre, ...ESTADOS.map(([k]) => a[k])]; }) } });
    const olaCard = chartCard({ title: 'Tareas por ola', aria: 'Barras apiladas de tareas por ola y estado', config: apilado(D.waves.map((x) => ({ id: x.id, label: x.nombre })), (t) => t.wave_id), table: { head: ['Ola', ...ESTADOS.map((x) => x[1])], rows: D.waves.map((wv) => { const a = M.tareasPorEstado(D.tasks.filter((t) => t.wave_id === wv.id)); return [wv.nombre, ...ESTADOS.map(([k]) => a[k])]; }) } });

    // --- red social, conteo pico, caja
    const seg = M.seguidoresSerie(D.k, hoy);
    const rMin = Number(P.seguidores_regla ?? 600), lMin = Number(P.seguidores_lives ?? 1000);
    const tikCard = chartCard({
      title: 'Seguidores de la red social frente a la regla', subtitle: `Mínimo: ${fmtInt(rMin)}. Mínimo para transmisiones en vivo: ${fmtInt(lMin)}.`, aria: 'Seguidores de la red social frente a los mínimos configurados',
      config: { type: 'line', data: { labels: seg.map((s) => s.label), datasets: [{ label: 'Seguidores', data: seg.map((s) => s.valor), ...lineStyle(c1) }, { label: `Regla ${fmtInt(rMin)}`, data: seg.map(() => rMin), ...lineStyle(c2, [6, 5]), pointRadius: 0 }, { label: `Lives ${fmtInt(lMin)}`, data: seg.map(() => lMin), ...lineStyle(c5, [2, 4]), pointRadius: 0 }] }, options: { ...baseOptions(), scales: { y: { beginAtZero: true } } } },
      legend: [{ color: c1, label: 'Seguidores' }, { color: c2, label: 'Regla (raya larga)' }, { color: c5, label: 'Mínimo de Lives (punteada)' }],
      table: { head: ['Fecha', 'Seguidores'], rows: seg.map((s) => [s.label, s.valor]) },
    });
    const cp = M.conteoPico(D.hc, P.hora_pico || '19:30');
    const aforo = P.aforo_seguro;
    const picoCard = chartCard({
      title: 'Conteo de la hora pico frente al aforo', subtitle: aforo ? `Aforo seguro: ${aforo} personas.` : (app.isAdmin() ? 'El aforo seguro lo define el dueño; aún no está cargado (Ajustes).' : 'El aforo seguro aún no está definido.'), aria: 'Conteo de personas a la hora pico por día',
      config: { type: 'bar', data: { labels: cp.map((c) => c.label), datasets: [{ label: 'Personas en la hora pico', data: cp.map((c) => c.personas), backgroundColor: cp.map((c) => (aforo && c.personas > aforo ? c5 : c1)) }, ...(aforo ? [{ type: 'line', label: 'Aforo seguro', data: cp.map(() => aforo), ...lineStyle(c5, [6, 5]), pointRadius: 0 }] : [])] }, options: { ...baseOptions(), scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } },
      legend: [{ color: c1, label: 'Personas' }, ...(aforo ? [{ color: c5, label: 'Aforo seguro (punteada). Las barras que lo pasan van en rojo' }] : [])],
      table: { head: ['Día', 'Personas'], rows: cp.map((c) => [c.label, c.personas]) },
    });
    const cs = M.cajaSemanal(D.cash, f.desde, f.hasta);
    const cajaCard = chartCard({
      title: 'Caja por semana: ingresos, egresos y neto', aria: 'Ingresos, egresos y neto por semana',
      config: { type: 'bar', data: { labels: cs.map((c) => 'Sem. ' + c.label), datasets: [{ label: 'Ingresos', data: cs.map((c) => c.ingresos), backgroundColor: c3 }, { label: 'Egresos', data: cs.map((c) => c.egresos), backgroundColor: c5 }, { type: 'line', label: 'Neto', data: cs.map((c) => c.neto), ...lineStyle(c1) }] }, options: { ...baseOptions(), scales: { y: { ticks: { callback: moneyTick } } } } },
      table: { head: ['Semana', 'Ingresos', 'Egresos', 'Neto'], rows: cs.map((c) => ['Sem. ' + c.label, fmtSoles(c.ingresos, 2), fmtSoles(c.egresos, 2), fmtSoles(c.neto, 2)]) },
    });

    // --- cronograma y riesgos
    const items = D.phases.map((p) => ({ label: `${p.numero}. ${p.nombre}`, title: p.nombre, start: p.fecha_inicio, end: p.fecha_fin, cls: p.fecha_fin < hoy ? 'done' : p.fecha_inicio <= hoy ? '' : 'neutral' }));
    const gantt = card('Cronograma del plan', h('p', { class: 'muted' }, 'Una barra por tramo. Línea roja punteada: campaña destacada. Círculos numerados: las 5 puertas de decisión. Línea naranja: hoy.'),
      ganttSvg({ items, from: planDesde, to: planHasta, bf: P.fecha_black_friday || null, gates: D.gates.map((g) => ({ numero: g.numero, fecha: g.fecha, nombre: g.nombre })), today: hoy, aria: 'Cronograma tipo Gantt con tramos, Campaña destacada y puertas' }));
    const riesgos = card('Mapa de calor de riesgos', riskHeatmap(D.risks));

    clear(body);
    const put = (...c) => c.flat().filter(Boolean).forEach((x) => body.append(x));
    put(
      alertas.length ? card('Alertas', alertasLista(alertas.filter((a) => a.nivel !== 'info').slice(0, 5), { compacto: true }), h('a', { href: '#/alertas', class: 'btn btn-sm no-print' }, 'Ver todas las alertas')) : null,
      cards, h('p', { class: 'muted no-print' }, SEMAFORO_LEYENDA),
      h('div', { class: 'grid grid-2' }, embCard, h('div', {}, conv, card('Ayuda rápida', h('p', { class: 'muted' }, 'Cada gráfico tiene un botón "Ver los datos" con la tabla, por si prefieres números o no distingues colores.')))),
      lineaCard, h('div', { class: 'grid grid-2' }, canalCard, costoCard), h('div', { class: 'grid grid-2' }, ofCard, ingCard),
      h('div', { class: 'grid grid-3' }, donaCard, frenteCard, olaCard), gantt,
      h('div', { class: 'grid grid-2' }, tikCard, picoCard), cajaCard, riesgos);
  }
  host.append(filtrosNode, body);
  paint(false);
  return host;
}
const css2 = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
