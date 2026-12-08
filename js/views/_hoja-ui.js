// Piezas de pantalla para los "días llenos" (informe 2.1). Todo el cálculo viene de lib/hoja.js; aquí solo se dibuja.
import { h } from '../ui/dom.js';
import { badge } from '../ui/table.js';
import { fmtDay } from '../lib/dates.js';
import { configHoja, evaluarDiasLlenos, textoFalta } from '../lib/hoja.js';

/** Datos que necesita la evaluación, a partir de lo que cargó la vista (admin: con pendientes; dueño: solo aprobados). */
export function datosHoja(prospects, headcount, evidencias) {
  const aprob = (r) => r.estado === 'aprobado', pend = (r) => r.estado === 'pendiente';
  return { prospectos: prospects.filter(aprob), conteos: headcount.filter(aprob), pendProspectos: prospects.filter(pend), pendConteos: headcount.filter(pend),
    ...(evidencias ? { fotos: evidencias.filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado') } : {}) };
}
export const evaluar = (params, datos, opc) => evaluarDiasLlenos(configHoja(params), datos, opc);

/** Lista de días con "✔ lleno" o "✖ falta …" y "(+N pendientes de aprobar)". */
export function listaDias(ev, { verPendientes = true } = {}) {
  // Ronda 5: el conteo lo carga el admin con la foto de la hoja; si un día cerrado no tiene sus tomas, la tarjeta lo dice (por ejemplo "falta cargar la hoja del 21/03")
  const faltaHoja = (d, enCurso) => (!enCurso && d.exigeConteo && d.falta.some((f) => /^toma de las|^la foto de la hoja/.test(f)) ? ` · falta cargar la hoja del ${fmtDay(d.fecha)}` : '');
  const fila = (d, enCurso) => h('li', { class: ['dia-lleno', d.lleno ? 'lleno' : 'no-lleno'], 'data-dia': d.fecha },
    h('span', { 'aria-hidden': 'true' }, d.lleno ? '✔ ' : enCurso ? '… ' : '✖ '), h('strong', {}, fmtDay(d.fecha)), ' · ', d.lleno ? 'lleno' : enCurso ? 'en curso: ' + textoFalta(d.falta) : textoFalta(d.falta), faltaHoja(d, enCurso),
    verPendientes && d.pendientes > 0 && h('span', { class: 'muted' }, ` (+${d.pendientes} pendiente${d.pendientes === 1 ? '' : 's'} de aprobar)`));
  return h('ul', { class: 'dias-llenos-lista' }, ev.dias.map((d) => fila(d, false)), ev.enCurso && fila(ev.enCurso, true));
}
/** Bloque completo: "Llevas X de N días llenos" + "Cumple: sí / no" (sugerencia) + la lista. */
export function bloqueDiasLlenos(ev, { verPendientes = true, etiquetaCumple = 'Cumple' } = {}) {
  return h('div', { class: 'dias-llenos', 'data-llenos': ev.llenos },
    h('p', {}, h('strong', {}, `Llevas ${ev.llenos} de ${ev.minimo} días llenos`), ' · ', etiquetaCumple + ': ', ev.cumple ? badge('sí', 'verde') : badge('no', ev.dias.length ? 'rojo' : 'neutral'), ' ', h('span', { class: 'muted' }, '(cálculo con los días ya cerrados; es una sugerencia)')),
    listaDias(ev, { verPendientes }));
}
