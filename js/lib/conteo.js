// Conteo por hora (ronda 5, punto 9). Lo toman a mano los instructores de turno en una hoja impresa; el ADMIN carga cada día la foto de la hoja
// y anota las cantidades. Funciones puras (y la compresión de fotos en el navegador). El equipo (Recepción y Comercial) ya no ve ni carga conteos.
//
//  - Una toma cuenta cuando tiene cantidad (la foto es obligatoria POR DÍA, no por toma). Un día con cantidades pero sin foto queda "sin evidencia".
//  - Las tareas "Cargar conteo del dd/mm" (una por día, con fecha límite = el día siguiente) se marcan hechas solas cuando el día tiene todas sus
//    tomas exigidas y su foto. El servidor tiene su equivalente (public.completar_tareas_auto) y una prueba compara los dos.
import { addDays, dateRange, dow, fmtDate, fmtDay, DOW, weekStart } from './dates.js';
import { configHoja, tomasDelDia, tomasPosiblesDelDia, esDomingoOpcional, horarioDelDia, textoToma } from './hoja.js';

export const LIMITE_LADO = 1600;           // px del lado mayor
export const CALIDAD_JPEG = 0.7;
export const OBJETIVO_BYTES = 400 * 1024;  // ≤ 400 KB
export const TOPE_BYTES = 5 * 1024 * 1024; // tope duro de la foto original
export const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const hm = (t) => String(t).slice(0, 5);

/** Estado de un día del conteo. conteos: filas APROBADAS de headcount_counts; fotos: filas aprobadas de evidence_files (tipo conteo). */
export function estadoConteoDia(cfg, fecha, { conteos = [], fotos = [] } = {}) {
  const h = horarioDelDia(cfg, fecha);
  const dentro = !(h && h.cerrado) && !!cfg.iniCon && fecha >= cfg.iniCon && (!cfg.finCon || fecha <= cfg.finCon);
  const exigidas = dentro ? tomasDelDia(cfg, fecha) : [];
  // el domingo (opcional) se puede cargar aunque no se exija: esas tomas se guardan como dato de fin de semana
  const opcional = dentro && esDomingoOpcional(cfg, fecha) && !(h && h.cerrado);
  const posibles = dentro ? tomasPosiblesDelDia(cfg, fecha) : [];
  const cargadas = [...new Set(conteos.filter((c) => c.fecha === fecha).map((c) => hm(c.hora)))].filter((t) => posibles.includes(t)).sort();
  const faltan = exigidas.filter((t) => !cargadas.includes(t));
  const nFotos = fotos.filter((f) => f.fecha === fecha).length;
  const hayCantidades = cargadas.length > 0;
  return {
    fecha, exigidas, posibles, opcional, cargadas, faltan, fotos: nFotos, foto: nFotos > 0,
    completo: exigidas.length > 0 && faltan.length === 0 && nFotos > 0,
    sinEvidencia: hayCantidades && nFotos === 0,
    exige: exigidas.length > 0,
    falta: [...faltan.map(textoToma), ...(exigidas.length && nFotos === 0 ? ['la foto de la hoja'] : [])],
  };
}
/** "Falta: toma de las 3 pm y la foto de la hoja". */
export const textoFaltaConteo = (e) => (e.falta.length ? 'falta ' + e.falta.join(', ').replace(/, ([^,]*)$/, ' y $1') : 'completo');

/**
 * ¿Debe estar hecha la tarea automática? tarea: { id, calculo, fecha_limite, estado }.
 *  - 'conteo': el día anterior a la fecha límite tiene todas sus tomas y su foto (un día cerrado no exige nada y cuenta hecho cuando ya pasó).
 *  - 'cierre_semana': la semana que termina en la fecha límite tiene una hoja cerrada (cierres: filas de week_closings con estado 'cerrada').
 * Devuelve true/false, o null si la tarea no es automática.
 */
export function tareaAutoCompleta(tarea, { cfg, conteos, fotos, cierres = [], hoy }) {
  if (tarea.calculo === 'conteo') {
    const dia = addDays(tarea.fecha_limite, -1);
    const e = estadoConteoDia(cfg, dia, { conteos, fotos });
    if (!e.exige) return !!hoy && dia < hoy;
    return e.completo;
  }
  if (tarea.calculo === 'cierre_semana') {
    const lunes = weekStart(tarea.fecha_limite);
    return cierres.some((c) => c.semana_inicio === lunes && c.estado === 'cerrada');
  }
  return null;
}
/** Qué cambia (id -> nuevo estado) para dejar las tareas automáticas al día. Solo toca las que cambian. */
export function cambiosTareasAuto(tareas, ctx) {
  const out = [];
  for (const t of tareas) {
    const ok = tareaAutoCompleta(t, ctx);
    if (ok === null) continue;
    if (ok && t.estado !== 'hecho') out.push({ id: t.id, estado: 'hecho' });
    else if (!ok && t.estado === 'hecho') out.push({ id: t.id, estado: 'pendiente' });
  }
  return out;
}

// ---------------------------------------------------------------- hoja imprimible
/**
 * Hoja para los instructores: un renglón por día y toma, según el horario de atención. Una hoja por semana (lunes a domingo).
 * Devuelve [{ semana_inicio, titulo, filas: [{ fecha, dia, toma }] }].
 */
export function hojaImpresa(cfg, desde, hasta) {
  const hojas = [];
  for (const f of dateRange(desde, hasta)) {
    const lunes = weekStart(f);
    let hoja = hojas[hojas.length - 1];
    if (!hoja || hoja.semana_inicio !== lunes) { hoja = { semana_inicio: lunes, filas: [] }; hojas.push(hoja); }
    const h = horarioDelDia(cfg, f);
    if (h && h.cerrado) continue;
    const opcional = esDomingoOpcional(cfg, f);
    for (const t of tomasPosiblesDelDia(cfg, f)) hoja.filas.push({ fecha: f, dia: DOW[dow(f)], toma: t, opcional });
  }
  return hojas.filter((h) => h.filas.length).map((h) => {
    const primera = h.filas[0].fecha, ultima = h.filas[h.filas.length - 1].fecha;
    return { ...h, titulo: `Semana del ${fmtDate(primera)} al ${fmtDate(ultima)}` };
  });
}
/** Tomas OBLIGATORIAS de la hoja (las del domingo opcional no cuentan; ver totalOpcionalesHoja). */
export const totalTomasHoja = (hojas) => hojas.reduce((n, h) => n + h.filas.filter((f) => !f.opcional).length, 0);
export const totalOpcionalesHoja = (hojas) => hojas.reduce((n, h) => n + h.filas.filter((f) => f.opcional).length, 0);

// ---------------------------------------------------------------- fotos
/** Tamaño final de la foto: el lado mayor no pasa de LIMITE_LADO y se conserva la proporción. */
export function dimensionesObjetivo(ancho, alto, limite = LIMITE_LADO) {
  const mayor = Math.max(ancho, alto);
  if (mayor <= limite) return { ancho, alto };
  const k = limite / mayor;
  return { ancho: Math.round(ancho * k), alto: Math.round(alto * k) };
}
/** Valida una foto antes de subirla (tipo y tamaño). Devuelve un mensaje o null. */
export function validarFoto(file) {
  if (!file) return 'Elige una foto.';
  if (!TIPOS_FOTO.includes(file.type)) return 'La foto debe ser JPEG, PNG o WebP.';
  if (file.size > TOPE_BYTES) return 'La foto pesa más de 5 MB. Toma otra con menos resolución.';
  return null;
}
/**
 * Comprime en el navegador: lado mayor 1,600 px y JPEG con calidad 0.7; si aún pesa más de 400 KB baja la calidad (y si hace falta el tamaño).
 * Devuelve un Blob JPEG. Solo corre en el navegador (usa canvas).
 */
export async function comprimirFoto(file, { objetivo = OBJETIVO_BYTES } = {}) {
  const msg = validarFoto(file);
  if (msg) throw new Error(msg);
  const bmp = await createImageBitmap(file);
  let { ancho, alto } = dimensionesObjetivo(bmp.width, bmp.height);
  let blob = null;
  for (let intento = 0; intento < 6; intento++) {
    const c = document.createElement('canvas'); c.width = ancho; c.height = alto;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ancho, alto); ctx.drawImage(bmp, 0, 0, ancho, alto);
    for (const q of [CALIDAD_JPEG, 0.6, 0.5, 0.4, 0.3]) {
      blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', q));
      if (blob && blob.size <= objetivo) { bmp.close && bmp.close(); return blob; }
    }
    ancho = Math.round(ancho * 0.8); alto = Math.round(alto * 0.8);
  }
  bmp.close && bmp.close();
  return blob;
}
export const rutaFotoConteo = (fecha, id) => `conteo/${fecha}/${id}.jpg`;
export const rutaFotoEntregable = (uid, deliverableId, id) => `entregables/${uid}/${deliverableId}/${id}.jpg`;
export const etiquetaDia = (fecha) => `${DOW[dow(fecha)]} ${fmtDay(fecha)}`;
export { configHoja };
