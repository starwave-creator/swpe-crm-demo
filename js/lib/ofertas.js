// Ofertas vigentes y orden lógico de los planes (1, 3, 5, 7 y 12 meses).
import { fmtSoles } from './money.js';
import { dosCuotasPermitidas, minimoDosCuotas } from './parametros-negocio.js';

/** Vigente = activa y la fecha de hoy dentro de sus fechas. Ronda 11: una oferta PERMANENTE (los planes estándar) está siempre disponible mientras esté activa. */
export const ofertaVigente = (o, hoy, inicio) => !!o && o.activa !== false && (o.permanente === true || (o.fecha_inicio <= hoy && hoy <= o.fecha_fin && (!(o.exigir_inicio_en_vigencia === true) || !inicio || (o.fecha_inicio <= inicio && inicio <= o.fecha_fin))));
/** Ronda 12: con el interruptor "exigir que el inicio caiga dentro de la vigencia" la oferta se muestra solo si la fecha de venta (hoy) Y la de inicio están dentro de sus fechas. */
export const ofertasVigentes = (ofertas, hoy, inicio) => (ofertas || []).filter((o) => ofertaVigente(o, hoy, inicio)).sort((a, b) => (a.orden ?? a.numero) - (b.orden ?? b.numero));

// ---- orden y numeración visible (ronda 12): empieza en 1 y es consecutiva entre las ofertas ACTIVAS; las desactivadas van a "Archivadas" sin número.
const porOrden = (a, b) => (a.orden ?? a.numero) - (b.orden ?? b.numero) || a.numero - b.numero;
export const ofertasActivas = (ofertas) => (ofertas || []).filter((o) => o.activa !== false).sort(porOrden);
export const ofertasArchivadas = (ofertas) => (ofertas || []).filter((o) => o.activa === false).sort(porOrden);
/** Mapa id → número visible (1, 2, 3...) de las ofertas activas. */
export const numeroVisible = (ofertas) => new Map(ofertasActivas(ofertas).map((o, i) => [o.id, i + 1]));
/** "3. Campaña destacada" para una oferta activa; "Campaña destacada (archivada)" para una desactivada. */
export const etiquetaOferta = (ofertas, o) => { const n = numeroVisible(ofertas).get(o.id); return n ? `${n}. ${o.nombre}` : `${o.nombre} (archivada)`; };

/** Planes en orden lógico: por meses pagados (1, 3, 5, 7, 12) y luego por el orden de carga. */
export const planesOrdenados = (planes) => (planes || []).slice().sort((a, b) => (Number(a.meses_pagados ?? a.meses) - Number(b.meses_pagados ?? b.meses)) || ((a.orden ?? 0) - (b.orden ?? 0)));
/** Etiqueta limpia, sin el prefijo "Oferta N ·", con precio. */
export const etiquetaPlan = (p) => `${p.nombre} · ${fmtSoles(Number(p.precio) + Number(p.matricula || 0), Number.isInteger(Number(p.precio) + Number(p.matricula || 0)) ? 0 : 2)}`;
/** Precio a cobrar hoy: precio del plan más matrícula incluida. */
export const montoDePlan = (p) => Number(p.precio) + Number(p.matricula || 0);
const r2 = (n) => Math.round(Number(n) * 100) / 100;
/**
 * Cobro de un plan (ronda 6, matrícula). LA ÚNICA regla de cuánto se precarga en "Inscripción o pago":
 *  - plan: oferta_plan { precio, matricula }; tipo: 'inscripcion_nueva' | 'renovacion' | 'segunda_cuota'; cuotas: pago en dos cuotas (50% hoy).
 *  - base = precio del plan SIN matrícula (la mitad en una cuota o en la segunda cuota).
 *  - matrícula = la del plan SOLO en una inscripción nueva (una renovación o una segunda cuota no la traen; la persona igual puede editarla).
 *  - total (= monto cobrado) = base + matrícula. Ejemplo: plan de 1 mes S/140 + matrícula S/20 = S/160; el de 3 meses, matrícula S/0, total S/250.
 */
export function cobroDePlan(plan, { tipo = 'inscripcion_nueva', cuotas = false } = {}) {
  if (!plan) return { base: 0, matricula: 0, total: 0 };
  const mitad = tipo === 'segunda_cuota' || cuotas;
  const base = mitad ? Number(plan.precio) / 2 : Number(plan.precio);
  const matricula = tipo === 'inscripcion_nueva' ? Number(plan.matricula || 0) : 0;
  return { base: r2(base), matricula: r2(matricula), total: r2(base + matricula) };
}
/** "Plan S/140 + Matrícula S/20 = Total S/160" (el plan es lo que queda del total sin la matrícula). */
export function textoDesglose(total, matricula) {
  const t = Number(total || 0), m = Number(matricula || 0), s = (n) => fmtSoles(n, Number.isInteger(n) ? 0 : 2);
  return `Plan ${s(r2(t - m))} + Matrícula ${s(m)} = Total ${s(t)}`;
}
/** ¿Se puede ofrecer el pago en dos cuotas con este plan? Solo si Ajustes lo permite y el plan llega al mínimo (informe 3.3). */
export const permiteDosCuotas = (p, params) => dosCuotasPermitidas(params) && !!p && montoDePlan(p) >= minimoDosCuotas(params);
/** Opciones de plan para un formulario: solo ofertas vigentes hoy, en orden lógico dentro de cada oferta. Los planes ARCHIVADOS y los que todavía no empiezan a venderse (disponible_desde) no aparecen. */
export function opcionesDePlan(ofertas, planes, hoy, inicio) {
  const out = [];
  for (const o of ofertasVigentes(ofertas, hoy, inicio)) {
    for (const p of planesOrdenados(planes.filter((x) => x.offer_id === o.id && !x.archivado && !(x.disponible_desde && hoy < x.disponible_desde)))) out.push({ value: p.id, label: etiquetaPlan(p), grupo: o.nombre, offer_id: o.id });
  }
  return out;
}
