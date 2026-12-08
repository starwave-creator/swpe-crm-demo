// Plan de metas semanales del equipo y su reparto entre personas. Funciones puras. Sin datos de ningún negocio: las metas se cargan en la tabla team_weekly_goals.
import { addDays } from './dates.js';

export const SEMANAS_PLAN = [];   // lunes de cada semana del plan de metas; se define al cargar el plan de cada negocio
// Ronda 5: el conteo por hora ya no es meta de Recepción (lo toman los instructores a mano y lo carga el administrador).
export const METRICAS_PLAN = ['consultas', 'visitas', 'cierres', 'contactos', 'dias_llenos'];
export const ETIQUETA_METRICA = { consultas: 'Consultas', visitas: 'Visitas o pruebas', cierres: 'Inscripciones (cierres)', conteos: 'Conteos por hora', contactos: 'Contactos', dias_llenos: 'Días llenos (equipo)' };
const N = SEMANAS_PLAN.length;
const pad = (a) => [...a, ...Array(N - a.length).fill(0)];
/** Metas semanales del equipo (informe 1.3 y punto 8 del encargo). */
export const PLAN_EQUIPO = { consultas: [], visitas: [], cierres: [], contactos: [], dias_llenos: [] };
/** Metas de equipo de la semana i para cada métrica que se reparte (los días llenos son del equipo, no de una persona). */
export const METRICAS_REPARTIBLES = ['consultas', 'visitas', 'cierres', 'contactos'];

/**
 * Reparto entre dos personas: mitad para cada una; si el valor es impar, el sobrante se ALTERNA (primero a la persona 1, luego a la 2...)
 * POR INDICADOR (solo avanza cuando el valor es impar). La diferencia entre ambas nunca pasa de 1 por indicador y semana.
 * valores: [n por semana]. Devuelve { a: [...], b: [...] }.
 */
export function repartirDos(valores) {
  const a = [], b = [];
  let turno = 0;   // 0: el sobrante va a la persona 1; 1: a la 2
  for (const v of valores) {
    const base = Math.floor(v / 2), sobra = v % 2;
    if (sobra) { a.push(base + (turno === 0 ? 1 : 0)); b.push(base + (turno === 1 ? 1 : 0)); turno = 1 - turno; } else { a.push(base); b.push(base); }
  }
  return { a, b };
}
/** Reparto de todo el plan: { R1: {metrica: [..]}, R2: {metrica: [..]} } */
export function repartirPlan(plan = PLAN_EQUIPO) {
  const out = { R1: {}, R2: {} };
  for (const m of METRICAS_REPARTIBLES) { const r = repartirDos(plan[m] || pad([])); out.R1[m] = r.a; out.R2[m] = r.b; }
  return out;
}
/** Editor de reparto: al cambiar el valor de una persona, la otra se ajusta para mantener el total del equipo (nunca negativa). */
export function editarReparto(equipoValor, valorPersona1) {
  const v1 = Math.max(0, Math.min(equipoValor, Math.round(Number(valorPersona1) || 0)));
  return [v1, equipoValor - v1];
}
/** Sumas por periodo. piloto = semanas hasta el 14/03 (el piloto es del 20/03 al 20/03); total = todas. */
export function totalesPlan(valores) {
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  return { piloto: sum(valores.slice(0, 5)), total: sum(valores) };
}
/**
 * Filas para aplicar (RPC aplicar_plan_metas): una meta semanal por persona, indicador y semana.
 * reparto: { [trabajador_id]: { metrica: [valores por semana] } }. Las semanas con 0 se guardan igual (meta 0 es una meta).
 */
export function filasParaAplicar(reparto) {
  const filas = [];
  for (const [trabajador_id, mets] of Object.entries(reparto)) {
    for (const [metrica, vals] of Object.entries(mets)) vals.forEach((valor, i) => { if (SEMANAS_PLAN[i] != null) filas.push({ trabajador_id, metrica, semana_inicio: SEMANAS_PLAN[i], valor }); });
  }
  return filas;
}
/** Meta semanal del equipo para una semana (lunes) leída de las filas de team_weekly_goals; null si no hay. */
export function metaEquipoSemana(filas, metrica, semana) {
  const f = (filas || []).find((x) => x.metrica === metrica && x.semana_inicio === semana);
  return f ? Number(f.valor) : null;
}
export const semanaDe = (i) => SEMANAS_PLAN[i];
export const finSemana = (i) => addDays(SEMANAS_PLAN[i], 6);
