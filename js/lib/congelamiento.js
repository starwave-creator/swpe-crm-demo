// Congelamiento de membresías (ronda 10). Funciones puras: las usan la pantalla, el adaptador demo y las pruebas; la base de datos (congelar_membresia y reactivar_congelamiento
// en supabase/schema.sql) hace valer las MISMAS reglas, con una prueba de paridad.
//
// Reglas:
//  · Un solo uso por membresía, siempre: aunque se usen 2 o 3 días de 30, el derecho queda bloqueado (congelamiento_usado). Los días no usados se pierden.
//  · El derecho son los días del plan COPIADOS a la membresía al venderla (dias_congelamiento_derecho); si el plan cambia después, las ya vendidas conservan los suyos.
//  · Empieza el día en que se registra. Mientras dura, el estado es "Congelado"; al terminar, el socio vuelve solo a "Vigente" (se calcula por fecha).
//  · Al registrarlo, el vencimiento se corre esos días. Si el socio vuelve antes ("Reactivar ahora"), el vencimiento se ajusta a los días realmente congelados.
//  · Solo se congela una membresía vigente, con derecho (> 0), sin segunda cuota pendiente, de un socio aprobado y que no esté dado de baja.
//  · Lo registran Recepción y el administrador; el dueño solo lee. El interruptor permitir_congelamiento solo frena los congelamientos NUEVOS.
import { addDays, diffDays } from './dates.js';
import { ultimaMembresia, segundaCuotaPendiente, estaCongelada } from './socios.js';
import { congelamientoPermitido } from './parametros-negocio.js';

export { estaCongelada };
/** La membresía que está congelada hoy (si hay una). */
export const congeladaHoy = (membresias, hoy) => (membresias || []).find((m) => estaCongelada(m, hoy)) || null;
/** Primer día en que el socio vuelve (el último día congelado es el anterior). */
export const diaDeVuelta = (m) => m?.congelado_hasta || null;
/** Nuevo vencimiento al congelar `dias` días. */
export const finAlCongelar = (fin, dias) => addDays(fin, Number(dias));
/**
 * "Reactivar ahora": los días realmente congelados son los transcurridos desde el inicio (0 si es el mismo día); el vencimiento vuelve a su fecha menos los días no usados,
 * que se pierden. Devuelve { diasUsados, diasPerdidos, nuevaFin, vuelveEl }.
 */
export function ajusteReactivacion({ fin, dias, desde, hoy }) {
  const usados = Math.min(Math.max(diffDays(desde, hoy), 0), Number(dias));
  return { diasUsados: usados, diasPerdidos: Number(dias) - usados, nuevaFin: addDays(fin, -(Number(dias) - usados)), vuelveEl: hoy };
}
/** Mensaje si la cantidad de días no sirve (entero de 1 hasta el derecho); null si está bien. */
export function validarDiasCongelamiento(dias, maximo) {
  const n = Number(dias);
  if (dias === '' || dias == null || !Number.isInteger(n) || n < 1) return 'Escribe los días como un número entero de 1 en adelante.';
  if (n > Number(maximo)) return `Esta membresía tiene derecho a ${maximo} día${Number(maximo) === 1 ? '' : 's'} como máximo.`;
  return null;
}
/** Texto del derecho de una membresía para la ficha. */
export function textoDerecho(m) {
  if (!m) return '—';
  const d = Number(m.dias_congelamiento_derecho || 0);
  if (m.congelamiento_usado) return 'Ya usado (solo se puede una vez)';
  return d > 0 ? `${d} día${d === 1 ? '' : 's'} (un solo uso)` : 'Sin congelamiento';
}

/**
 * ¿Se puede congelar la membresía de este socio hoy? Mismas reglas y mismo orden que congelar_membresia en la base.
 * Devuelve { ok, motivo, codigo, membresia, maximo }; membresia es la última aprobada (la que se congelaría).
 */
export function puedeCongelar({ socio, membresias, hoy, params }) {
  const no = (codigo, motivo, membresia = null) => ({ ok: false, codigo, motivo, membresia, maximo: 0 });
  if (!congelamientoPermitido(params)) return no('apagado', 'El congelamiento está desactivado. Pídele al administrador que lo permita en Ajustes.');
  if (!socio || socio.situacion === 'baja') return no('baja', 'Este socio está dado de baja: no se congela.');
  if (socio.estado !== 'aprobado') return no('socio_pendiente', 'El socio todavía está pendiente de revisión.');
  const m = ultimaMembresia(membresias);
  if (!m) return no('sin_membresia', 'No tiene una membresía aprobada para congelar.');
  if (hoy > m.fecha_fin) return no('vencida', 'La membresía ya venció: no se congela.', m);
  if (hoy < m.fecha_inicio) return no('no_empieza', 'La membresía todavía no empieza.', m);
  if (segundaCuotaPendiente(membresias).length) return no('segunda_cuota', 'No se puede congelar mientras haya una segunda cuota sin pagar.', m);
  if (m.congelamiento_usado) return no('usado', 'Esta membresía ya usó su congelamiento: solo se puede una vez.', m);
  const maximo = Number(m.dias_congelamiento_derecho || 0);
  if (!(maximo > 0)) return no('sin_derecho', 'El plan de esta membresía no incluye congelamiento.', m);
  return { ok: true, codigo: 'ok', motivo: null, membresia: m, maximo };
}
