// "Día lleno" (informe 2.1). LA ÚNICA función en pantalla que lo decide; el servidor tiene su equivalente (public.dias_llenos) y una prueba
// compara las dos con los mismos casos. La usan la puerta 1, la regla del 24 de noviembre, la tarjeta del panel, la alerta de hoja vacía y la
// línea "Hoy falta:" del equipo.
//
// Un día es LLENO cuando la hoja tiene lo que ese día exige:
//   - desde hoja_inicio_seguimiento (20/03): el seguimiento de prospectos tiene las consultas del día O dice "sin consultas";
//   - de hoja_inicio_conteo a hoja_fin_conteo (20/03 al 4/03), además: cada toma del conteo por hora (8 am, 3 pm y 7:30 pm) QUE CAE DENTRO
//     DEL HORARIO DE ATENCIÓN de ese día (abre <= toma < cierra). Con el horario del volante: lunes a viernes 3 tomas, sábado 2. El DOMINGO es opcional:
//     la toma de las 8 am se puede cargar (dato de fin de semana) pero no se exige, salvo que el ajuste conteo_domingo_obligatorio esté encendido (entonces exige 1).
//   - un día marcado "cerrado" no exige nada y no cuenta como lleno.
// Ronda 6: un día con tomas exigidas necesita además la FOTO de la hoja ("seguimiento + tomas con foto"). Si quien llama no pasa las fotos (datos.fotos), no se exige.
// Un día en blanco no cuenta. Solo cuentan registros APROBADOS; los pendientes solo se informan ("+N pendientes de aprobar").
import { addDays, dateRange, diffDays, dow, fmtTime } from './dates.js';

const HORARIO_VOLANTE = [];   // sin horario cargado: se exigen todas las tomas
const D = {};   // sin valores por defecto: las fechas y tomas se configuran en Ajustes
/** Configuración de las hojas, desde Ajustes. */
export function configHoja(params = {}) {
  const v = (k) => params[k] || D[k];
  const horario = Array.isArray(params.horario_atencion) && params.horario_atencion.length ? params.horario_atencion : HORARIO_VOLANTE;
  return { iniSeg: v('hoja_inicio_seguimiento'), iniCon: v('hoja_inicio_conteo'), finCon: v('hoja_fin_conteo'), tomas: [v('hoja_toma_1'), v('hoja_toma_2'), v('hoja_toma_3')].filter(Boolean), horario, domingoObligatorio: params.conteo_domingo_obligatorio === true || params.conteo_domingo_obligatorio === 'true' };
}
export const textoToma = (t) => 'toma de las ' + fmtTime(String(t).slice(0, 5));
export const FALTA_CONSULTAS = 'consultas (o "sin consultas")';
export const FALTA_FOTO = 'la foto de la hoja del conteo';
const hm = (t) => String(t).slice(0, 5);

/** Horario de atención de una fecha: { abre, cierra, cerrado } (o null si Ajustes no lo trae). */
export const horarioDelDia = (cfg, fecha) => (cfg.horario || []).find((h) => Number(h.dia) === dow(fecha)) || null;
/**
 * Tomas del conteo que se exigen ese día: solo las que caen dentro del horario de atención (abre <= toma < cierra).
 * Un día cerrado no exige ninguna. Sin horario cargado se exigen todas.
 */
export function tomasDelDia(cfg, fecha) {
  const h = horarioDelDia(cfg, fecha);
  if (h && h.cerrado) return [];
  const posibles = [...cfg.tomas].map(hm).sort().filter((t) => !h || (t >= hm(h.abre) && t < hm(h.cierra)));
  return dow(fecha) === 7 && !cfg.domingoObligatorio ? [] : posibles;   // domingo: opcional salvo que el ajuste lo exija
}
/** Tomas que se PUEDEN cargar ese día aunque no se exijan (el domingo opcional): las que caen dentro del horario de atención. */
export function tomasPosiblesDelDia(cfg, fecha) {
  const h = horarioDelDia(cfg, fecha);
  if (h && h.cerrado) return [];
  return [...cfg.tomas].map(hm).sort().filter((t) => !h || (t >= hm(h.abre) && t < hm(h.cierra)));
}
/** ¿Es un domingo con conteo opcional (no exigido)? */
export const esDomingoOpcional = (cfg, fecha) => dow(fecha) === 7 && !cfg.domingoObligatorio;

/**
 * Detalle de un día. datos: { prospectos, conteos } YA aprobados; { pendProspectos, pendConteos } (opcional) pendientes de aprobar.
 * Devuelve { fecha, consultas, sinConsultas, tomas, pendientes, exigeSeguimiento, exigeConteo, tomasExigidas, cerrado, lleno, falta[] }.
 */
export function detalleDia(cfg, fecha, datos = {}) {
  const pro = (datos.prospectos || []).filter((p) => p.fecha === fecha && !p.importado);
  const consultas = pro.filter((p) => !p.sin_consultas).length;
  const sinConsultas = pro.some((p) => p.sin_consultas);
  const tomas = [...new Set((datos.conteos || []).filter((c) => c.fecha === fecha && cfg.tomas.map(hm).includes(hm(c.hora))).map((c) => hm(c.hora)))].sort();
  const pendientes = (datos.pendProspectos || []).filter((p) => p.fecha === fecha).length + (datos.pendConteos || []).filter((c) => c.fecha === fecha).length;
  const h = horarioDelDia(cfg, fecha);
  const cerrado = !!(h && h.cerrado);
  const exigeSeguimiento = !cerrado && !!cfg.iniSeg && fecha >= cfg.iniSeg;
  const exigeConteo = !cerrado && !!cfg.iniCon && fecha >= cfg.iniCon && (!cfg.finCon || fecha <= cfg.finCon);
  const exigidas = exigeConteo ? tomasDelDia(cfg, fecha) : [];
  const faltaCons = exigeSeguimiento && !(consultas > 0 || sinConsultas);
  const tomasFaltan = exigidas.filter((t) => !tomas.includes(t));
  const faltaFoto = datos.fotos !== undefined && exigidas.length > 0 && !(datos.fotos || []).some((f) => f.fecha === fecha);
  const falta = [...(faltaCons ? [FALTA_CONSULTAS] : []), ...tomasFaltan.map(textoToma), ...(faltaFoto ? [FALTA_FOTO] : [])];
  return { fecha, consultas, sinConsultas, tomas, pendientes, exigeSeguimiento, exigeConteo, tomasExigidas: exigidas, cerrado, faltaFoto, lleno: (exigeSeguimiento || exigeConteo) && !faltaCons && tomasFaltan.length === 0 && !faltaFoto, falta };
}
/** Un detalle por día entre dos fechas (ambas incluidas). */
export const diasLlenos = (cfg, desde, hasta, datos) => (hasta < desde ? [] : dateRange(desde, hasta).map((f) => detalleDia(cfg, f, datos)));
/** Cuántas tomas del conteo se exigen entre dos fechas (por ejemplo del 20/03 al 04/03 son 37). */
export const tomasExigidasEntre = (cfg, desde, hasta) => dateRange(desde, hasta).reduce((n, f) => n + diasLlenos(cfg, f, f, {})[0].tomasExigidas.length, 0);

/**
 * Evaluación para una puerta o regla: cuenta los días CERRADOS (hasta el día anterior a hoy y nunca después de `hastaFecha`),
 * desde `desdeFecha` (por defecto el primer día de la hoja de seguimiento).
 *   puerta 1 (22/03): hastaFecha = 21/03 (mira el 20 y el 21), mínimo 2.   regla del 24/03: hastaFecha = 23/03 (mira del 20 al 23), mínimo 3 de 4.
 * Devuelve { llenos, minimo, cumple, dias (los cerrados), enCurso (hoy, si cae dentro de la ventana) }.
 */
export function evaluarDiasLlenos(cfg, datos, { hoy, hastaFecha, minimo, desdeFecha }) {
  const ultimoCerrado = addDays(hoy, -1) < hastaFecha ? addDays(hoy, -1) : hastaFecha;
  const desde = desdeFecha || cfg.iniSeg;
  const dias = diasLlenos(cfg, desde, ultimoCerrado, datos);
  const llenos = dias.filter((d) => d.lleno).length;
  const enCurso = hoy >= desde && hoy <= hastaFecha ? detalleDia(cfg, hoy, datos) : null;
  return { llenos, minimo, cumple: llenos >= minimo, dias, enCurso, hastaFecha, total: dateRangeLen(desde, hastaFecha) };
}
const dateRangeLen = (a, b) => (b < a ? 0 : diffDays(a, b) + 1);
/** Qué falta de la hoja de HOY (para la línea "Hoy falta:" del equipo). Cuenta lo ya guardado, aunque esté pendiente de aprobar. */
export function faltaHoy(cfg, hoy, { seguimientoHoy, conteosHoy = [], conTomas = true }) {
  const h = horarioDelDia(cfg, hoy);
  if (h && h.cerrado) return [];
  const exigeSeg = hoy >= cfg.iniSeg, exigeCon = hoy >= cfg.iniCon && (!cfg.finCon || hoy <= cfg.finCon);
  const falta = [];
  if (exigeSeg && !seguimientoHoy) falta.push(FALTA_CONSULTAS);
  if (exigeCon && conTomas) for (const t of tomasDelDia(cfg, hoy)) if (!conteosHoy.map(hm).includes(t)) falta.push(textoToma(t));
  return falta;
}
/** "falta la toma de las 3 pm y consultas (o "sin consultas")". */
export const textoFalta = (falta) => (falta.length ? 'falta ' + falta.join(', ').replace(/, ([^,]*)$/, ' y $1') : 'no falta nada');
