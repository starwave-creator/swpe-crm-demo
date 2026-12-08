// "Cierre" (ronda 7, punto 3). UNA sola definición, en JS y en SQL (public.es_cierre, con una prueba de paridad):
// cuenta como cierre CADA inscripción o pago de membresía de una persona: inscripción nueva, renovación o ex socio que vuelve (reingreso), tenga el origen que tenga
// (también lo cargado desde hoja en papel). NO cuentan la SEGUNDA CUOTA de un plan pagado en dos cuotas (es el resto de la misma venta), el pase de día (no es una membresía)
// ni lo importado de un CSV. Para la meta de cada persona de Recepción y para el ingreso; los seis indicadores de la hoja semanal siguen separando
// "inscripciones nuevas" y "reactivaciones" (informe 1.3). El estado (aprobado o "por revisar") lo decide quien llama; un registro rechazado o anulado no cuenta.
import { inRange } from './dates.js';

export const esCierre = (m) => !!m && m.tipo !== 'segunda_cuota' && !m.importado;
/** Cierres de una persona entre dos fechas (por la fecha en que empieza la membresía). estado: 'aprobado', 'pendiente' o null (los dos, sin rechazados). */
export function cierresDe(membresias, { persona, desde, hasta, estado = null }) {
  return (membresias || []).filter((m) => esCierre(m) && m.estado !== 'rechazado' && (!estado || m.estado === estado) && (!persona || m.atribuido_a === persona) && inRange(m.fecha_inicio, desde, hasta));
}
export const LINEA_CIERRES = 'Cada inscripción pagada que registras en Inscripción o pago: nueva, renovación o ex socio que vuelve. La segunda cuota y el pase de día no cuentan.';
