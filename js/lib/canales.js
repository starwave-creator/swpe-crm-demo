// Canales de "Cómo llegó" (ronda 9): archivo y vigencia. Funciones puras.
// Un canal ARCHIVADO (activo = false) o fuera de su vigencia deja de salir en los formularios, pero se conserva en las consultas y los reportes antiguos:
// las consultas guardan el canal por identificador (canal_id) y los socios por el nombre con el que se registraron, así que nada se pierde.

/** Tres canales los busca la herramienta por su nombre (la alternativa "No sabe / no dijo", red social y Anuncios): no se les cambia el nombre ni se borran (lo hace valer también la base). */
export const canalEspecial = (nombre) => nombre === 'No sabe / no dijo' || nombre === 'red social' || /^anuncios/i.test(nombre || '');
/** ¿La fecha de hoy cae dentro de la vigencia del canal? Sin fechas, siempre; sin "hoy", no se filtra. */
export const canalVigente = (c, hoy) => !hoy || ((!c.vigente_desde || hoy >= c.vigente_desde) && (!c.vigente_hasta || hoy <= c.vigente_hasta));
/** ¿El canal sale hoy en los formularios? Activo (no archivado) y dentro de su vigencia. */
export const canalDisponible = (c, hoy) => c.activo !== false && canalVigente(c, hoy);
/** 'activo' | 'archivado' | 'pronto' (todavía no empieza) | 'vencido' (ya terminó). */
export function estadoCanal(c, hoy) {
  if (c.activo === false) return 'archivado';
  if (!canalVigente(c, hoy)) return c.vigente_desde && hoy < c.vigente_desde ? 'pronto' : 'vencido';
  return 'activo';
}
export const ESTADO_CANAL_TXT = { activo: '✔ Activo', archivado: '▣ Archivado', pronto: '⏳ Empieza pronto', vencido: '⌛ Fuera de vigencia' };
/** "Siempre", "Desde 14/02", "Hasta 20/02" o "14/02 al 20/02" (fmt convierte una fecha ISO a texto). */
export function textoVigencia(c, fmt) {
  if (!c.vigente_desde && !c.vigente_hasta) return 'Siempre';
  if (c.vigente_desde && c.vigente_hasta) return `${fmt(c.vigente_desde)} al ${fmt(c.vigente_hasta)}`;
  return c.vigente_desde ? `Desde ${fmt(c.vigente_desde)}` : `Hasta ${fmt(c.vigente_hasta)}`;
}
/** Canales que se ofrecen en un formulario: los disponibles hoy, más el que ya tiene el registro que se está corrigiendo (aunque esté archivado o vencido). `actual`: id o nombre. */
export function canalesParaFormulario(canales, hoy, actual = null) {
  return canales.filter((c) => canalDisponible(c, hoy) || (actual != null && (c.id === actual || c.nombre === actual)));
}
