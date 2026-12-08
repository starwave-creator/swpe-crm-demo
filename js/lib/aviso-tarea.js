// Aviso persistente de una tarea (ronda 7, punto 4): se muestra desde `desde`, dice "mañana", "hoy" o "vencido" según la fecha de la tarea y NO se apaga hasta
// que la tarea se marca hecha. Lo usan el aviso del tope de contactos (26/03) y, con su propia regla de fechas, "Cerrar semana". Función pura.
import { addDays, diffDays } from './dates.js';

/**
 * hoy, fecha (fecha límite de la tarea), desde (primer día en que se muestra; por defecto el día anterior a la fecha), hecha (la tarea ya está hecha).
 * Devuelve null (no se muestra) o { estado: 'antes' | 'hoy' | 'vencido', dias } (dias: para 'antes' los que faltan; para 'vencido' los que lleva vencido).
 */
export function estadoAviso({ hoy, fecha, desde = null, hecha = false }) {
  if (hecha || !fecha) return null;
  const ini = desde || addDays(fecha, -1);
  if (hoy < ini) return null;
  if (hoy < fecha) return { estado: 'antes', dias: diffDays(hoy, fecha) };
  if (hoy === fecha) return { estado: 'hoy', dias: 0 };
  return { estado: 'vencido', dias: diffDays(fecha, hoy) };
}
