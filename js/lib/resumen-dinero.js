// Resumen en dinero (ronda 8, bloques 3 y 4). UNA sola función para el inicio del dueño, la tarjeta del Panel del administrador y el reporte para el dueño:
// las tres salen de resumenDinero(), así que sus cifras coinciden siempre (hay una prueba de igualdad). Funciones puras: sin DOM ni base de datos.
//
// Datos (los entrega la función de base de datos ventas_registradas(), la misma para admin y dueño, sin DNI ni celular):
//   ventas:  cobros de membresía registrados (aprobados y pendientes de aprobación; sin rechazados ni importados) con fecha de pago (o de inicio): { id, fecha, tipo, monto, matricula, estado, member_id, nombre, plan }
//            `nombre` solo viene en las aprobadas (el dueño no ve a los socios pendientes).
//   segundas: segundas cuotas por cobrar { member_id, monto, fecha }.   vencen: socios cuya membresía vence en los próximos 7 días { member_id, fin, monto, nombre }.
//   metas_cierres: metas semanales de cierres del equipo { semana_inicio, valor }.
// "Ventas registradas" = lo que Recepción y Comercial registraron (aprobado + pendiente de aprobación, separados). No hay cruce con depósitos bancarios.
import { addDays, diffDays, weekStart, toISO, parseISO } from './dates.js';
import { semaforo } from './calc.js';
import { ritmoEsperadoPeriodo } from './alertas-equipo.js';
import { esCierre } from './cierres.js';

export const TICKET_PROMEDIO_DEFECTO = 316;   // S/ por inscripción, según el informe
export const ROTULO = 'ventas registradas';
export const PIE_REPORTE = 'Ventas registradas por el equipo; incluye aprobadas y pendientes de aprobación, separadas.';
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const suma = (a, f) => r2(a.reduce((x, y) => x + Number(f(y) || 0), 0));

/** Periodos: 'semana' (lunes a domingo de hoy), 'mes' (mes de calendario de hoy) o 'rango' (desde y hasta). Devuelve { clave, desde, hasta, dias, etiqueta }. */
export function periodoDe(clave, hoy, { desde, hasta } = {}) {
  let d, h, etiqueta;
  if (clave === 'semana') { d = weekStart(hoy); h = addDays(d, 6); etiqueta = 'Esta semana'; }
  else if (clave === 'mes') { const dt = parseISO(hoy); d = toISO(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1))); h = toISO(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0))); etiqueta = 'Este mes'; }
  else { d = desde; h = hasta; etiqueta = 'Rango de fechas'; }
  if (!d || !h || d > h) throw new Error('El rango de fechas no es válido.');
  return { clave, desde: d, hasta: h, dias: diffDays(d, h) + 1, etiqueta };
}
/** Meta de cierres de un periodo: suma de las metas semanales del equipo, repartida por los días de cada semana que caen dentro. null si no hay metas cargadas. */
export function metaCierresPeriodo(metasSemana, desde, hasta) {
  const filas = (metasSemana || []).filter((m) => m.semana_inicio != null);
  if (!filas.length) return null;
  let tot = 0;
  for (const m of filas) {
    const a = m.semana_inicio > desde ? m.semana_inicio : desde, b = addDays(m.semana_inicio, 6) < hasta ? addDays(m.semana_inicio, 6) : hasta;
    if (a <= b) tot += Number(m.valor) * ((diffDays(a, b) + 1) / 7);
  }
  return Math.round(tot);
}
/** Cuánto del periodo ya pasó (en días): 0 si no empezó, todo si ya terminó. */
export const transcurrido = (periodo, hoy) => (hoy < periodo.desde ? 0 : hoy >= periodo.hasta ? periodo.dias : diffDays(periodo.desde, hoy) + 1);

export const FRASES = {
  bien: { texto: 'Va bien', icono: '●', nivel: 'verde' },
  atrasado: { texto: 'Va un poco atrasado', icono: '▲', nivel: 'amarillo' },
  atencion: { texto: 'Necesita atención', icono: '■', nivel: 'rojo' },
  sin_meta: { texto: 'Sin meta para este periodo', icono: '–', nivel: 'none' },
  sin_datos: { texto: 'El periodo todavía no empieza', icono: '–', nivel: 'none' },
};
/** Frase de estado: ventas registradas frente al ritmo esperado (misma función de ritmo que las alertas del equipo) con los umbrales de Ajustes. */
export function fraseDeEstado({ registradas, meta, transcurridos, dias, params = {} }) {
  if (!(meta > 0)) return { clave: 'sin_meta', ...FRASES.sin_meta, esperado: null };
  if (!(transcurridos > 0)) return { clave: 'sin_datos', ...FRASES.sin_datos, esperado: 0 };
  const esperado = ritmoEsperadoPeriodo(meta, transcurridos, dias);
  const s = semaforo(registradas, esperado, { verde: Number(params.umbral_verde_pct ?? 90), amarillo: Number(params.umbral_amarillo_pct ?? 60) });
  const clave = s === 'verde' ? 'bien' : s === 'amarillo' ? 'atrasado' : 'atencion';
  return { clave, ...FRASES[clave], esperado };
}

/**
 * LA función del resumen en dinero. opciones: { hoy, periodo, params, metaIngresos (meta de ingresos que ya exista, si la hay) }.
 * Meta en soles: la meta de ingresos que ya exista; si no, meta de cierres del periodo × ticket promedio (ajuste "ticket_promedio", por defecto S/ 316).
 */
export function resumenDinero(datos, { hoy, periodo, params = {}, metaIngresos = null }) {
  const enPeriodo = (datos.ventas || []).filter((v) => v.fecha >= periodo.desde && v.fecha <= periodo.hasta);
  const aprob = enPeriodo.filter((v) => v.estado === 'aprobado'), pend = enPeriodo.filter((v) => v.estado === 'pendiente');
  const aprobadas = suma(aprob, (v) => v.monto), pendientes = suma(pend, (v) => v.monto), registradas = r2(aprobadas + pendientes);
  const ticket = Number(params.ticket_promedio ?? TICKET_PROMEDIO_DEFECTO);
  const metaCierres = metaCierresPeriodo(datos.metas_cierres, periodo.desde, periodo.hasta);
  const usaExistente = Number(metaIngresos) > 0;
  const meta = usaExistente ? Number(metaIngresos) : metaCierres != null ? r2(metaCierres * ticket) : null;
  const falta = meta == null ? null : Math.max(0, r2(meta - registradas));
  const cuenta = (tipo) => ({ aprobadas: aprob.filter((v) => esCierre({ ...v, importado: false }) && v.tipo === tipo).length, pendientes: pend.filter((v) => esCierre({ ...v, importado: false }) && v.tipo === tipo).length });
  const nuevos = cuenta('inscripcion_nueva'), renovaciones = cuenta('renovacion');
  const sc = datos.segundas || [], vc = datos.vencen || [];
  const porCobrar = { segundas: { n: sc.length, monto: suma(sc, (x) => x.monto) }, renovaciones: { n: vc.length, monto: suma(vc, (x) => x.monto) } };
  porCobrar.monto = r2(porCobrar.segundas.monto + porCobrar.renovaciones.monto);
  porCobrar.personas = new Set([...sc, ...vc].map((x) => x.member_id)).size;
  const estado = fraseDeEstado({ registradas, meta, transcurridos: transcurrido(periodo, hoy), dias: periodo.dias, params });
  // detalle para el reporte: solo lo aprobado, con nombre y monto (sin DNI ni celular); lo pendiente va como total
  const detalle = aprob.filter((v) => v.tipo !== 'segunda_cuota').sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : String(a.nombre).localeCompare(String(b.nombre))))
    .map((v) => ({ fecha: v.fecha, nombre: v.nombre || 'Socio', tipo: v.tipo === 'renovacion' ? 'Renovación' : 'Socio nuevo', monto: r2(v.monto) }));
  return { periodo, aprobadas, pendientes, registradas, nAprobadas: aprob.length, nPendientes: pend.length,
    meta: { soles: meta, cierres: metaCierres, ticket, origen: usaExistente ? 'meta_existente' : 'cierres_por_ticket' }, falta,
    nuevos, renovaciones, porCobrar, estado, detalle };
}
