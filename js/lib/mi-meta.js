// "Mi meta de esta semana" (ronda 5, punto 8): cada persona de Recepción ve SOLO su meta semanal y su avance, para trabajar hacia ella.
// Sin semáforo, sin comparación con otras personas y sin total del equipo (eso es del administrador). Comercial no tiene metas.
// El avance sale de SUS registros: lo aprobado cuenta; lo recibido (pendiente de revisión) se muestra aparte como "por revisar".
import { inRange, addDays, weekStart } from './dates.js';
import { metaVigente } from './compliance.js';
import { consultasVisitasIndividuales } from './metrics.js';
import { cierresDe, LINEA_CIERRES } from './cierres.js';

export const METRICAS_MI_META = [['consultas', 'Consultas'], ['visitas', 'Visitas o pruebas'], ['cierres', 'Cierres (inscripciones)'], ['contactos', 'Contactos de seguimiento (de la cola)']];
/**
 * Qué debe hacer la persona para que CUENTE cada ítem (ronda 6). Cada línea está escrita leyendo lo que de verdad calcula miMetaSemana() (más abajo):
 *  - consultas: cada registro aprobado de "Consulta o prospecto" (no importado, sin los "Hoy no hubo consultas") cuenta 1 el día de la consulta, tenga o no consentimiento; más las
 *    consultas sin registro individual del "Registro del día";
 *  - visitas: PERSONAS distintas con "Vino al negocio" (el mismo celular cuenta una vez, el día de su primera visita); más las visitas sin registro individual;
 *  - cierres: cada inscripción pagada (nueva, renovación o ex socio que vuelve; lib/cierres.js), el día en que empieza la membresía; la segunda cuota y el pase de día NO cuentan;
 *  - contactos: cada contacto de la cola que la persona tomó y al que le registró el resultado (sin resultado no cuenta).
 * Un ítem sin línea hace fallar la prueba (tests/unit/ronda6.test.mjs).
 */
export const LINEAS_MI_META = {
  consultas: 'Cada persona nueva que pregunta por el negocio (por WhatsApp, por llamada o en persona) y que registras en Registrar → Consulta o prospecto. Cuenta el día de la consulta, una vez por registro. Si hoy nadie preguntó, registra "Hoy no hubo consultas": no suma, pero deja el día completo.',
  visitas: 'Cuando una persona que consultó viene al negocio (visita, clase de prueba o pase de prueba de 3 días) y marcas "Vino al negocio" en su registro. Cuenta una sola vez por persona, aunque venga varios días.',
  cierres: LINEA_CIERRES,
  contactos: 'Cada contacto de la Cola de contactos al que escribes o llamas y le registras el resultado (contestó, no contestó, agendó…). Se hace en Cola de contactos → Atender ahora. Sin resultado no cuenta.',
};
export const NOTA_POR_REVISAR = 'Por revisar = ya lo guardaste y el administrador aún no lo aprueba. Solo lo aprobado cuenta para tu meta.';

/** ¿Esta persona debe ver la tarjeta? Encendido en Ajustes y no es de Comercial. */
export const veSuMeta = (params, cargo) => params?.equipo_ve_su_meta !== false && !/comercial/i.test(String(cargo || ''));

/**
 * datos: { goals (staff_goals), prospects, kpis, memberships, reservas } — las filas que la persona puede leer.
 * Devuelve { semana, hasta, filas: [{ metrica, label, meta, logrado, porRevisar, pct }], sinMeta }.
 */
export function miMetaSemana(datos, uid, hoy) {
  const semana = weekStart(hoy), fin = addDays(semana, 6);
  const mios = (rows) => (rows || []).filter((r) => r.atribuido_a === uid);
  const cuenta = (estado) => {
    const pros = mios(datos.prospects).filter((p) => p.estado === estado && !p.importado).map((p) => ({ ...p, estado: 'aprobado' }));
    const ind = consultasVisitasIndividuales(pros).filter((r) => inRange(r.fecha, semana, fin));
    const kp = mios(datos.kpis).filter((k) => k.estado === estado && inRange(k.fecha, semana, fin));
    const cierres = cierresDe(mios(datos.memberships), { desde: semana, hasta: fin, estado }).length;   // una sola definición de cierre (lib/cierres.js)
    return {
      consultas: ind.reduce((a, r) => a + r.consultas, 0) + kp.reduce((a, k) => a + Number(k.consultas_anonimas || 0), 0),
      visitas: ind.reduce((a, r) => a + r.visitas, 0) + kp.reduce((a, k) => a + Number(k.visitas_anonimas || 0), 0),
      cierres,
      contactos: estado === 'aprobado' ? (datos.reservas || []).filter((r) => r.usuario_id === uid && r.estado === 'trabajada' && inRange(r.fecha, semana, fin)).length : 0,
    };
  };
  const ok = cuenta('aprobado'), pend = cuenta('pendiente');
  const filas = [];
  for (const [metrica, label] of METRICAS_MI_META) {
    const g = metaVigente(datos.goals || [], uid, metrica, semana, 'semana');
    if (!g) continue;
    const meta = Number(g.valor);
    filas.push({ metrica, label, linea: LINEAS_MI_META[metrica], meta, logrado: ok[metrica], porRevisar: pend[metrica], pct: meta > 0 ? Math.min(100, Math.round((100 * ok[metrica]) / meta)) : null });
  }
  return { semana, hasta: fin, filas, sinMeta: filas.length === 0 };
}
