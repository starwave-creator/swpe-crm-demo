// Resumen del conteo por hora, toma por toma (ronda 6, punto 3). Funciones puras.
// El conteo mide el TOTAL de personas en el negocio en ese momento (no por clase ni por zona). Por cada toma (8 am, 3 pm, hora pico):
// veces contada, promedio y máximo, para toda la ventana y para los últimos 7 días. El aforo seguro solo se compara en la toma de la hora pico
// (informe 3.7): semáforo "dentro / cerca / superado" con texto e ícono; si el aforo no está definido, "Sin definir". Con menos de 3 conteos: "Pocos datos".
import { addDays } from './dates.js';

export const MIN_CONTEOS = 3;
const hm = (t) => String(t).slice(0, 5);
const estad = (xs) => ({ veces: xs.length, promedio: xs.length ? xs.reduce((a, c) => a + Number(c.personas), 0) / xs.length : null, maximo: xs.length ? Math.max(...xs.map((c) => Number(c.personas))) : null });

/**
 * Semáforo frente al aforo seguro. Devuelve null (aforo sin definir o sin dato), o { clave: 'dentro'|'cerca'|'superado', texto, icono }.
 * cercaPct: desde qué porcentaje del aforo se considera "cerca" (Ajustes, por defecto 90).
 */
export function semaforoAforo(valor, aforo, cercaPct = 90) {
  if (aforo == null || aforo === '' || !(Number(aforo) > 0) || valor == null) return null;
  const v = Number(valor), a = Number(aforo);
  if (v > a) return { clave: 'superado', texto: 'Aforo superado', icono: '✖' };
  if (v >= a * (Number(cercaPct) / 100)) return { clave: 'cerca', texto: 'Cerca del aforo', icono: '⚠' };
  return { clave: 'dentro', texto: 'Dentro del aforo', icono: '✔' };
}

/**
 * conteos: filas APROBADAS de headcount_counts. cfg: configHoja(). params: Ajustes (hora_pico, aforo_seguro, aforo_cerca_pct). hoy: ISO.
 * Devuelve [{ toma, esPico, ventana: {veces, promedio, maximo}, ultimos7: {...}, pocosDatos, aforo: { definido, semaforo, base } }] una fila por toma.
 * El semáforo usa el máximo de los últimos 7 días (si no hay conteos en esos días, el de toda la ventana).
 */
export function resumenPorToma({ conteos, cfg, params = {}, hoy }) {
  const pico = hm(params.hora_pico || '19:30');
  const ini = cfg.iniCon, fin = cfg.finCon, desde7 = addDays(hoy, -6);
  const enVentana = conteos.filter((c) => (!ini || c.fecha >= ini) && (!fin || c.fecha <= fin));
  const aforo = params.aforo_seguro === '' || params.aforo_seguro == null ? null : Number(params.aforo_seguro);
  return [...cfg.tomas].map(hm).sort().map((toma) => {
    const xs = enVentana.filter((c) => hm(c.hora) === toma);
    const ult = xs.filter((c) => c.fecha >= desde7 && c.fecha <= hoy);
    const esPico = toma === pico;
    const ventana = estad(xs), ultimos7 = estad(ult);
    const base = ultimos7.veces ? ultimos7.maximo : ventana.maximo;
    return {
      toma, esPico, ventana, ultimos7, pocosDatos: ventana.veces < MIN_CONTEOS,
      aforo: esPico ? { definido: aforo != null, valor: aforo, base, semaforo: aforo != null && base != null ? semaforoAforo(base, aforo, params.aforo_cerca_pct ?? 90) : null } : null,
    };
  });
}
export const NOTA_CONTEO_GENERAL = 'Es el total de personas en el negocio en ese momento, no por clase.';
