// Funciones puras de cálculo: semáforo, embudo, precios, proveedores, elección del responsable.
import { addDays } from './dates.js';

export const DEFAULT_UMBRALES = { verde: 90, amarillo: 60 };

/** Porcentaje de avance frente a la meta (null si no hay meta). */
export function pct(actual, meta) {
  if (meta == null || !(Number(meta) > 0)) return null;
  return (Number(actual || 0) / Number(meta)) * 100;
}

/** Semáforo: verde desde 90%, amarillo de 60% a 89%, rojo menos de 60%. null si no hay meta. */
export function semaforo(actual, meta, u = DEFAULT_UMBRALES) {
  if (meta == null || !(Number(meta) > 0)) return null;
  const a = Number(actual || 0) * 100, m = Number(meta);
  if (a >= u.verde * m) return 'verde';
  if (a >= u.amarillo * m) return 'amarillo';
  return 'rojo';
}
/** Videos por semana: 3 o más verde, 2 amarillo, 1 o ninguno rojo. */
export function semaforoVideos(n) { return n >= 3 ? 'verde' : n === 2 ? 'amarillo' : 'rojo'; }

export const SEMAFORO_TXT = { verde: 'En verde', amarillo: 'En amarillo', rojo: 'En rojo' };
export const SEMAFORO_ICONO = { verde: '●', amarillo: '▲', rojo: '■' };

/** Conversión del embudo: consulta→visita y visita→inscripción (en %, null si no se puede calcular). */
export function embudo({ consultas = 0, visitas = 0, inscripciones = 0 }) {
  return {
    consultas, visitas, inscripciones,
    consultaVisita: consultas > 0 ? (visitas / consultas) * 100 : null,
    visitaInscripcion: visitas > 0 ? (inscripciones / visitas) * 100 : null,
    consultaInscripcion: consultas > 0 ? (inscripciones / consultas) * 100 : null,
  };
}

// ---- Precios (3.2) ----
/** Mes efectivo = (precio + matrícula) / meses. */
export function mesEfectivo(plan) {
  const meses = Number(plan.meses);
  if (!(meses > 0)) return null;
  return (Number(plan.precio || 0) + Number(plan.matricula || 0)) / meses;
}
/** % frente al precio de referencia (negativo = más barato). */
export function pctVsReferencia(mes, referencia = 140) {
  if (mes == null || !(referencia > 0)) return null;
  return ((mes - referencia) / referencia) * 100;
}
export function etiquetaVsReferencia(mes, referencia = 140) {
  const p = pctVsReferencia(mes, referencia);
  if (p == null) return '';
  const r = Math.round(Math.abs(p));
  if (r === 0) return 'igual que S/' + referencia;
  return p < 0 ? `${r}% menos` : `${r}% más caro`;
}
/** ¿El plan baja del piso de precio? (compara con 2 decimales para no fallar por redondeo). */
export function bajaDelPiso(plan, piso = 57) {
  const mes = mesEfectivo(plan);
  if (mes == null || piso == null) return false;
  return Math.round(mes * 100) < Math.round(Number(piso) * 100);
}
/** Margen total de un plan por socio con el costo mensual real: lo cobrado menos meses × costo. */
export function margenPlan(plan, costoMensual) {
  if (costoMensual == null || costoMensual === '' || Number.isNaN(Number(costoMensual))) return null;
  return Number(plan.precio || 0) + Number(plan.matricula || 0) - Number(plan.meses) * Number(costoMensual);
}
/** Ingreso esperado de una oferta con inscritos y mezcla (%) de planes. null si la mezcla no está completa. */
export function ingresoCalculado(planes, inscritos) {
  if (inscritos == null) return null;
  if (!planes.length || planes.some((p) => p.mezcla_pct == null)) return null;
  const suma = planes.reduce((a, p) => a + Number(p.mezcla_pct), 0);
  if (Math.abs(suma - 100) > 0.5) return null;
  return planes.reduce((a, p) => a + (Number(p.mezcla_pct) / 100) * Number(inscritos) * (Number(p.precio) + Number(p.matricula || 0)), 0);
}
/** Margen exacto de una oferta con mezcla y costo mensual (null si falta algún dato). */
export function margenOferta(planes, inscritos, costoMensual) {
  if (inscritos == null || costoMensual == null || costoMensual === '') return null;
  if (!planes.length || planes.some((p) => p.mezcla_pct == null)) return null;
  const suma = planes.reduce((a, p) => a + Number(p.mezcla_pct), 0);
  if (Math.abs(suma - 100) > 0.5) return null;
  return planes.reduce((a, p) => a + (Number(p.mezcla_pct) / 100) * Number(inscritos) * margenPlan(p, costoMensual), 0);
}

// ---- Proveedores (1.5) ----
/** Pedir antes del = fecha necesaria − plazo del proveedor − margen (1 día). */
export function pedirAntes(seNecesitaEl, plazoDias, margen = 1) {
  if (!seNecesitaEl || plazoDias == null || plazoDias === '' || Number.isNaN(Number(plazoDias))) return null;
  return addDays(seNecesitaEl, -(Number(plazoDias) + Number(margen)));
}

// ---- Elección del responsable ----
/** Puntaje ponderado (1 a 5) de un candidato; ignora criterios sin puntaje. */
export function puntajeCandidato(puntajes, criterios) {
  let suma = 0, pesos = 0;
  for (const c of criterios) {
    const p = puntajes[c.id];
    if (p == null || p === '') continue;
    suma += Number(p) * Number(c.peso); pesos += Number(c.peso);
  }
  return pesos > 0 ? suma / pesos : null;
}

// ---- Cupos ----
export function estadoCupo(cupo, vendidos, avisoPct = 80) {
  if (cupo == null) return { tipo: 'sin_tope', quedan: null };
  const quedan = Math.max(Number(cupo) - Number(vendidos || 0), 0);
  if (quedan === 0) return { tipo: 'agotado', quedan };
  if ((Number(vendidos || 0) / Number(cupo)) * 100 >= avisoPct) return { tipo: 'por_agotarse', quedan };
  return { tipo: 'disponible', quedan };
}

export const sum = (arr, f) => arr.reduce((a, x) => a + Number(f(x) || 0), 0);
export const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);
export const fmtPct = (n, d = 0) => (n == null ? '—' : `${n.toFixed(d)}%`);
export function groupBy(arr, f) { const m = new Map(); for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
export function settingsMap(rows) { const o = {}; for (const r of rows || []) o[r.clave] = r.valor; return o; }
