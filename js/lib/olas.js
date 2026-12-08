// Ronda 11: a qué ola pertenece una fecha. Una fecha cuenta en UNA sola ola: si dos olas se cruzan (Noviembre y Campaña destacada del 24 al 26/03), cuenta en la primera por orden.
// Es la misma regla de ola_de_fecha() de la base (el cruce se resuelve ahí y aquí; no hay doble conteo).
import { addDays } from './dates.js';

const porOrden = (a, b) => ((a.orden ?? 0) - (b.orden ?? 0)) || String(a.fecha_inicio).localeCompare(String(b.fecha_inicio));
/** La ola de una fecha (la primera por orden que la contiene), o undefined. */
export const olaDeFecha = (waves, fecha) => [...(waves || [])].sort(porOrden).find((w) => w.fecha_inicio <= fecha && fecha <= w.fecha_fin);
/** Ventana de CONTEO de una ola: sus fechas menos las que ya cuentan en una ola anterior que se cruza con ella. Devuelve { desde, hasta }. */
export function ventanaOla(waves, w) {
  let desde = w.fecha_inicio;
  for (const e of [...(waves || [])].sort(porOrden)) {
    if (e.id === w.id || porOrden(e, w) >= 0) continue;
    if (e.fecha_inicio <= w.fecha_fin && e.fecha_fin >= desde && e.fecha_inicio <= desde) desde = addDays(e.fecha_fin, 1);
  }
  return { desde, hasta: w.fecha_fin };
}
/** Texto corto para la pantalla cuando la ola tiene un cruce: "cuenta del 27/03 al 30/03". */
export const hayCruce = (waves, w) => ventanaOla(waves, w).desde !== w.fecha_inicio;
