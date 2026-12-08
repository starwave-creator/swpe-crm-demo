// Tarjeta "Resumen en dinero" (ronda 8, bloque 3): la misma para el inicio del dueño y para el Panel del administrador, SIN gráficos.
// Los datos vienen de la función ventas_registradas (aprobadas y pendientes, separadas); las cifras las calcula resumenDinero (lib/resumen-dinero.js), la misma del reporte.
import { h } from '../ui/dom.js';
import { card } from '../ui/table.js';
import { fmtSoles } from '../lib/money.js';
import { fmtDay } from '../lib/dates.js';
import { resumenDinero, periodoDe, PIE_REPORTE } from '../lib/resumen-dinero.js';

const s = (n) => fmtSoles(n, 2);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

/** Pide los datos que cubren la semana y el mes de hoy (una sola llamada) y devuelve { datos, semana, mes }. */
export async function cargarResumenDinero(app) {
  const hoy = app.hoy(), sem = periodoDe('semana', hoy), mes = periodoDe('mes', hoy);
  const desde = sem.desde < mes.desde ? sem.desde : mes.desde, hasta = sem.hasta > mes.hasta ? sem.hasta : mes.hasta;
  const datos = await app.db.rpc('ventas_registradas', { p_desde: desde, p_hasta: hasta, p_hoy: hoy });
  return { datos, semana: resumenDinero(datos, { hoy, periodo: sem, params: app.params }), mes: resumenDinero(datos, { hoy, periodo: mes, params: app.params }) };
}

const fila = (etiqueta, valor, dato) => h('div', { class: 'stat-row' }, h('span', {}, etiqueta), h('strong', { 'data-dato': dato }, valor));
function columna(r, titulo) {
  const p = r.periodo;
  return h('div', { class: 'dinero-col', 'data-periodo': p.clave },
    h('h3', {}, titulo, h('span', { class: 'muted' }, ` · ${fmtDay(p.desde)} al ${fmtDay(p.hasta)}`)),
    h('p', { class: 'kpi-value', 'data-dato': 'registradas' }, s(r.registradas)),
    h('p', { class: 'muted' }, 'ventas registradas'),
    fila('Aprobadas', s(r.aprobadas), 'aprobadas'), fila('Pendientes de aprobación', s(r.pendientes), 'pendientes'),
    fila('Meta', r.meta.soles == null ? 'Sin meta' : s(r.meta.soles), 'meta'),
    fila('Lo que falta para la meta', r.falta == null ? '—' : s(r.falta), 'falta'),
    fila('Socios nuevos', String(r.nuevos.aprobadas + r.nuevos.pendientes), 'nuevos'), fila('Renovaciones', String(r.renovaciones.aprobadas + r.renovaciones.pendientes), 'renovaciones'),
    h('p', { class: ['frase-estado', 'estado-' + r.estado.nivel], role: 'status', 'data-estado': r.estado.clave }, h('span', { 'aria-hidden': 'true' }, r.estado.icono + ' '), h('strong', {}, r.estado.texto)));
}
/** La tarjeta. d: { semana, mes } de cargarResumenDinero. */
export function tarjetaResumenDinero(d, { titulo = 'Resumen en dinero' } = {}) {
  const c = d.mes.porCobrar;
  return card(titulo, h('div', { id: 'resumen-dinero' },
    h('div', { class: 'grid grid-2 dinero-grid' }, columna(d.semana, 'Esta semana'), columna(d.mes, 'Este mes')),
    h('div', { class: 'dinero-cobrar', id: 'dinero-por-cobrar' }, h('h3', {}, 'Dinero por cobrar'),
      h('p', { class: 'kpi-value', 'data-dato': 'por-cobrar' }, s(c.monto)), h('p', {}, h('strong', {}, plural(c.personas, 'persona', 'personas')), ' ', h('span', { class: 'muted' }, `· segundas cuotas pendientes: ${s(c.segundas.monto)} (${c.segundas.n}) · renovación esperada de quienes vencen en los próximos 7 días: ${s(c.renovaciones.monto)} (${c.renovaciones.n})`))),
    h('p', { class: 'muted', 'data-pie': '' }, PIE_REPORTE)));
}
