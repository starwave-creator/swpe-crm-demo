// Parámetros de negocio que antes estaban escritos en el código (ronda 9). Cada uno se lee de Ajustes › Parámetros y, si el parámetro
// no existe (por ejemplo, la base todavía no tiene la fila), usa el valor de respaldo de aquí. Funciones puras: no leen nada por su cuenta.

/** Nombre del negocio. La pantalla de entrada (antes de iniciar sesión) no puede leer parámetros y usa siempre este valor. */
export const NOMBRE_NEGOCIO_DEFECTO = 'CRM Demo';
export const nombreNegocio = (params) => { const n = params && params.nombre_negocio; return typeof n === 'string' && n.trim() ? n.trim() : NOMBRE_NEGOCIO_DEFECTO; };

/** Pago en dos cuotas: interruptor (apagado si no existe) y precio mínimo del plan. El 50% hoy y 50% a los 15 días NO son parámetros. */
export const MINIMO_DOS_CUOTAS_DEFECTO = 400;
export const dosCuotasPermitidas = (params) => !!params && params.permitir_dos_cuotas === true;
export const minimoDosCuotas = (params) => { const n = Number(params && params.minimo_dos_cuotas); return Number.isFinite(n) && n >= 0 && params.minimo_dos_cuotas !== null && params.minimo_dos_cuotas !== '' ? n : MINIMO_DOS_CUOTAS_DEFECTO; };
/** "S/400" o "S/1,200" para los textos de ayuda (el mínimo viene del parámetro). */
export const textoMinimoDosCuotas = (params) => 'S/' + minimoDosCuotas(params).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Congelamiento de membresías: interruptor (ENCENDIDO si el parámetro no existe; solo se apaga si el administrador lo apaga). Apagado frena los congelamientos NUEVOS; los ya congelados siguen y se reactivan. */
export const congelamientoPermitido = (params) => !params || params.permitir_congelamiento !== false;

/** Videos por semana para que el cierre de la semana salga en verde. */
export const META_VIDEOS_SEMANA_DEFECTO = 3;
export const metaVideosSemana = (params) => { const n = Number(params && params.meta_videos_semana); return Number.isFinite(n) && n >= 0 && params.meta_videos_semana !== null && params.meta_videos_semana !== '' ? n : META_VIDEOS_SEMANA_DEFECTO; };

// ---------------------------------------------------------------- ronda 11
/** Dirección del negocio. Si el parámetro no existe, se usa esta (la misma del seed). */
export const DIRECCION_DEFECTO = 'Av. Ejemplo 123, Urb. Demo, Cercado de Lima';
export const direccionNegocio = (params) => { const d = params && params.direccion; return typeof d === 'string' && d.trim() ? d.trim() : DIRECCION_DEFECTO; };
/** Horario de atención por día (1 = lunes ... 7 = domingo) cuando el parámetro no existe: lunes a viernes 6:00 a 23:00, sábado 6:00 a 20:00 y domingo 9:00 a 13:00. */
export const HORARIO_DEFECTO = [1, 2, 3, 4, 5].map((dia) => ({ dia, abre: '06:00', cierra: '23:00', cerrado: false })).concat([{ dia: 6, abre: '06:00', cierra: '20:00', cerrado: false }, { dia: 7, abre: '09:00', cierra: '13:00', cerrado: false }]);
export const FERIADOS_DEFECTO = 'Cerrado, salvo aviso del dueño';
const NOMBRE_DIA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const PLURAL_DIA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];
const hora = (t) => { const [h, m] = String(t || '').split(':'); return `${Number(h)}:${m}`; };
/** Horario en una línea: "de lunes a viernes de 6:00 a 23:00, sábados de 6:00 a 20:00 y domingos de 9:00 a 13:00; feriados: cerrado, salvo aviso del dueño". */
export function horarioResumen(horario, feriados) {
  const filas = (Array.isArray(horario) && horario.length ? horario : HORARIO_DEFECTO).slice().sort((a, b) => a.dia - b.dia);
  const texto = (f) => (f.cerrado || !f.abre || !f.cierra ? 'cerrado' : `de ${hora(f.abre)} a ${hora(f.cierra)}`);
  const grupos = [];
  for (const f of filas) { const t = texto(f), g = grupos[grupos.length - 1]; if (g && g.t === t && g.fin === f.dia - 1) g.fin = f.dia; else grupos.push({ ini: f.dia, fin: f.dia, t }); }
  const partes = grupos.map((g) => (g.ini === g.fin ? `${PLURAL_DIA[g.ini - 1]} ${g.t}` : `de ${NOMBRE_DIA[g.ini - 1]} a ${NOMBRE_DIA[g.fin - 1]} ${g.t}`));
  const cuerpo = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0] || '';
  const fer = String(feriados === undefined || feriados === null || feriados === '' ? FERIADOS_DEFECTO : feriados).trim();
  return fer ? `${cuerpo}; feriados: ${fer.charAt(0).toLowerCase()}${fer.slice(1)}` : cuerpo;
}
/** Texto inicial del mensaje automático de WhatsApp (sin precios, nombres de personas ni promesas de tiempo de respuesta). */
export const MENSAJE_AUTOMATICO_DEFECTO = 'Hola, gracias por escribir a {nombre_negocio}. Recibimos tu mensaje y te responderemos apenas podamos. Estamos en {direccion}. Atendemos {horario_resumen}. Para ayudarte más rápido, cuéntanos tu nombre y qué te gustaría lograr (bajar de peso, ganar músculo, clases grupales u otro objetivo).';
/** El mensaje con sus llaves completadas desde los parámetros ({nombre_negocio}, {direccion} y {horario_resumen}). */
export function mensajeAutomatico(params) {
  const p = params || {}, t = typeof p.mensaje_automatico_whatsapp === 'string' && p.mensaje_automatico_whatsapp.trim() ? p.mensaje_automatico_whatsapp : MENSAJE_AUTOMATICO_DEFECTO;
  return t.split('{nombre_negocio}').join(nombreNegocio(p)).split('{direccion}').join(direccionNegocio(p)).split('{horario_resumen}').join(horarioResumen(p.horario_atencion, p.horario_feriados));
}
/** Aforo máximo (si el parámetro no existe, 70) y aforo de musculación (60). */
export const AFORO_MAXIMO_DEFECTO = 70, AFORO_MUSCULACION_DEFECTO = 60;
export const aforoMaximo = (params) => { const n = Number(params && params.aforo_seguro); return params && params.aforo_seguro !== null && params.aforo_seguro !== '' && Number.isFinite(n) && n > 0 ? n : AFORO_MAXIMO_DEFECTO; };
/** Ronda 12: edad mínima para inscribirse (el negocio admite desde los 13 años). Si el parámetro no existe, 13. De esa edad hasta los 17 años hace falta el permiso del apoderado (la mayoría de edad no es un parámetro). */
export const EDAD_MINIMA_DEFECTO = 13;
export const edadMinimaNegocio = (params) => { const n = Number(params && params.edad_minima_negocio); return params && params.edad_minima_negocio !== null && params.edad_minima_negocio !== undefined && params.edad_minima_negocio !== '' && Number.isInteger(n) && n > 0 ? n : EDAD_MINIMA_DEFECTO; };
/** Comisión estimada de la tarjeta (%): dato informativo, no cambia ningún monto cobrado. */
export const COMISION_TARJETA_DEFECTO = 5;
export const comisionTarjetaPct = (params) => { const n = Number(params && params.comision_pct_tarjeta); return params && params.comision_pct_tarjeta !== null && params.comision_pct_tarjeta !== '' && Number.isFinite(n) && n >= 0 ? n : COMISION_TARJETA_DEFECTO; };
