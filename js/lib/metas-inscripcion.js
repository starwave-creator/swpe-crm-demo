// Ronda 11: qué cuenta como inscripción para la meta, y los ingresos por pases de día y mensualidades. Funciones puras.
// Misma regla que v_inscripciones_meta y v_ingresos_pases_mensualidades de la base.
export const MESES_MINIMOS_DEFECTO = 3;
export const mesesMinimos = (params) => { const n = Number(params && params.meta_meses_minimos); return Number.isFinite(n) && n > 0 && params.meta_meses_minimos !== null && params.meta_meses_minimos !== '' ? n : MESES_MINIMOS_DEFECTO; };

/**
 * Inscripción para la meta = toda membresía APROBADA de N meses o más (parámetro, hoy 3; meses totales del plan), sea inscripción nueva o renovación.
 * No cuentan: planes de menos de N meses, segunda cuota, lo importado, lo rechazado o anulado, ni una membresía sin plan.
 */
export function cuentaParaMeta(m, plan, params) {
  return !!m && !!plan && m.estado === 'aprobado' && !m.importado && m.tipo !== 'segunda_cuota' && Number(plan.meses) >= mesesMinimos(params);
}
const mapaPlanes = (planes) => (planes instanceof Map ? planes : new Map((planes || []).map((p) => [p.id, p])));
/** Las membresías que cuentan como inscripción (con su fecha de inicio entre desde y hasta, si se dan). */
export function inscripcionesMeta(membresias, planes, params, desde = null, hasta = null) {
  const P = mapaPlanes(planes);
  return (membresias || []).filter((m) => cuentaParaMeta(m, P.get(m.plan_id), params) && (!desde || m.fecha_inicio >= desde) && (!hasta || m.fecha_inicio <= hasta));
}
/** "Ingresos por pases de día y mensualidades": suma de montos (por fecha de pago) de los pases de día aprobados y de las membresías de menos de N meses (sin segunda cuota ni importadas). */
export function ingresosPasesMensualidades({ membresias, pases, planes, params, desde = null, hasta = null }) {
  const P = mapaPlanes(planes), n = mesesMinimos(params), dentro = (f) => (!desde || f >= desde) && (!hasta || f <= hasta);
  const p = (pases || []).filter((d) => d.estado === 'aprobado' && !d.importado && dentro(d.fecha)).reduce((s, d) => s + Number(d.monto || 0), 0);
  const m = (membresias || []).filter((x) => x.estado === 'aprobado' && !x.importado && x.tipo !== 'segunda_cuota' && P.get(x.plan_id) && Number(P.get(x.plan_id).meses) < n && dentro(x.fecha_pago))
    .reduce((s, x) => s + Number(x.monto_cobrado || 0), 0);
  return { pases: Math.round(p * 100) / 100, mensualidades: Math.round(m * 100) / 100, total: Math.round((p + m) * 100) / 100 };
}
const val = (params, k) => { const n = Number(params && params[k]); return params && params[k] !== null && params[k] !== undefined && params[k] !== '' && Number.isFinite(n) ? n : null; };
/** Metas del periodo (parámetros editables): { desde, hasta, base, bajo, alto } y la del contrato { desde, hasta, base, piso }. Todo sale de Ajustes. */
export function metasPeriodo(params) {
  const p = params || {};
  return {
    periodo: { desde: p.meta_periodo_desde || null, hasta: p.meta_periodo_hasta || null, base: val(p, 'meta_periodo_base'), bajo: val(p, 'meta_periodo_bajo'), alto: val(p, 'meta_periodo_alto') },
    contrato: { desde: p.meta_contrato_desde || null, hasta: p.meta_contrato_hasta || null, base: val(p, 'meta_contrato_base'), piso: val(p, 'piso_contrato_inscripciones') },
  };
}
/** Avance de una meta: { real, meta, pct, estado } con estado 'cumplida' | 'en_camino' | 'sin_meta'. */
export const avanceMeta = (real, meta) => (meta === null || meta === undefined || !(meta > 0) ? { real, meta: null, pct: null, estado: 'sin_meta' } : { real, meta, pct: Math.round((real / meta) * 100), estado: real >= meta ? 'cumplida' : 'en_camino' });
