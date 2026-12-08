// Caja personal y cierre de caja (ronda 5, punto 7). Funciones puras: las usan la pantalla y el adaptador demo; el servidor tiene sus equivalentes
// (public._caja_persona, caja_dia, cerrar_caja, _asegurar_cierres_auto) y una prueba compara las dos.
//
// El cierre de caja es PERSONAL: cada persona ve y cierra solo la suya (cobros de membresías y pases de día que ella registró).
// Si no la cierra, la caja del día queda cerrada por defecto a las 00:00 (Lima) del día siguiente, marcada "Cierre automático: no contó el efectivo".
// "Cerrada" se calcula por fecha (no hay tarea programada). Lo importado (CSV) no es caja.
import { addDays } from './dates.js';

const r2 = (n) => Math.round(Number(n) * 100) / 100;
export const MEDIOS = ['efectivo', 'plin', 'tarjeta', 'yape', 'otro'];

/**
 * Caja de una persona en una fecha. membresias y pases: filas con creado_por, estado, importado y (fecha_pago, monto_cobrado, medio_pago) o (fecha, monto, medio_pago).
 * Devuelve { por_medio: [{medio, total, cobros, por_revisar}] (ordenado por medio), pases: {n, total, efectivo}, efectivo_registrado, total, cobros }.
 */
/** De quién es la caja de un cobro: la de quien lo cobró en papel (atribuido_a) si viene de la hoja en papel; si no, la de quien lo registró. Equivale a public._persona_caja. */
export const personaDeCaja = (r) => (r.desde_papel ? r.atribuido_a : r.creado_por);

export function cajaDelDia(membresias, pases, { fecha, persona }) {
  const ms = (membresias || []).filter((m) => personaDeCaja(m) === persona && m.fecha_pago === fecha && m.estado !== 'rechazado' && !m.importado);
  const ps = (pases || []).filter((p) => personaDeCaja(p) === persona && p.fecha === fecha && p.estado !== 'rechazado' && !p.importado);
  const mapa = new Map();
  for (const m of ms) {
    const x = mapa.get(m.medio_pago) || { medio: m.medio_pago, total: 0, cobros: 0, por_revisar: 0 };
    x.total += Number(m.monto_cobrado); x.cobros += 1; if (m.estado === 'pendiente') x.por_revisar += Number(m.monto_cobrado);
    mapa.set(m.medio_pago, x);
  }
  const por_medio = [...mapa.values()].map((x) => ({ ...x, total: r2(x.total), por_revisar: r2(x.por_revisar) })).sort((a, b) => (a.medio < b.medio ? -1 : a.medio > b.medio ? 1 : 0));
  const pm = new Map();
  for (const p of ps) { const x = pm.get(p.medio_pago) || { medio: p.medio_pago, total: 0, n: 0 }; x.total += Number(p.monto || 0); x.n += 1; pm.set(p.medio_pago, x); }
  const pasesTot = { n: ps.length, total: r2(ps.reduce((a, p) => a + Number(p.monto || 0), 0)), efectivo: r2(ps.filter((p) => p.medio_pago === 'efectivo').reduce((a, p) => a + Number(p.monto || 0), 0)),
    por_medio: [...pm.values()].map((x) => ({ ...x, total: r2(x.total) })).sort((a, b) => (a.medio < b.medio ? -1 : a.medio > b.medio ? 1 : 0)) };
  const efectivoMem = por_medio.find((x) => x.medio === 'efectivo')?.total || 0;
  return {
    persona_id: persona, fecha, por_medio, pases: pasesTot, matricula: r2(ms.reduce((a, m) => a + Number(m.matricula_cobrada || 0), 0)),
    efectivo_registrado: r2(efectivoMem + pasesTot.efectivo),
    total: r2(por_medio.reduce((a, x) => a + x.total, 0) + pasesTot.total),
    cobros: por_medio.reduce((a, x) => a + x.cobros, 0) + pasesTot.n,
  };
}
/** Diferencia del cierre: contado − registrado (positiva: sobra; negativa: falta). */
export const diferenciaCaja = (registrado, contado) => r2(Number(contado) - Number(registrado)) + 0;   // + 0: que no salga -0
/** Los demás medios (tarjeta, Yape...) como total informativo del cierre: cobros de membresías y pases de día juntos. Equivale a public._otros_medios. */
export function otrosMedios(caja) {
  const mapa = new Map();
  const suma = (medio, total, cobros) => { if (medio === 'efectivo') return; const x = mapa.get(medio) || { medio, total: 0, cobros: 0 }; x.total += Number(total); x.cobros += Number(cobros); mapa.set(medio, x); };
  for (const m of caja.por_medio || []) suma(m.medio, m.total, m.cobros);
  for (const m of (caja.pases && caja.pases.por_medio) || []) suma(m.medio, m.total, m.n);
  return [...mapa.values()].map((x) => ({ ...x, total: r2(x.total) })).sort((a, b) => (a.medio < b.medio ? -1 : a.medio > b.medio ? 1 : 0));
}
/** Valida lo que escribe la persona al cerrar. Devuelve un mensaje o null. */
export function validarCierre({ fecha, hoy, contado }) {
  if (!fecha) return 'Falta la fecha de la caja.';
  if (fecha > hoy) return 'No se puede cerrar la caja de un día que todavía no llega.';
  if (contado === '' || contado == null || Number.isNaN(Number(contado)) || Number(contado) < 0) return 'Escribe el efectivo que contaste (cero si no hubo).';
  return null;
}
/** ¿La caja está cerrada? Hay un cierre en estado "cerrada". (La parte "por fecha" se resuelve creando el cierre automático: ver cierresAutoPendientes.) */
export const estaCerrada = (cierre) => !!cierre && cierre.estado === 'cerrada';
/** Momento del cierre automático de una caja: la hora de Ajustes (00:00) del día siguiente en Lima. */
export const cierreAutomaticoEn = (fecha, hora = '00:00') => `${addDays(fecha, 1)}T${String(hora).slice(0, 5)}:00-05:00`;
/**
 * Cierres automáticos que faltan crear: toda (persona, fecha) con movimiento en un día PASADO y sin registro de cierre.
 * actividad: [{persona, fecha}] (de membresías y pases no rechazados ni importados).
 */
export function cierresAutoPendientes(actividad, cierres, hoy) {
  const hay = new Set((cierres || []).map((c) => `${c.persona_id}|${c.fecha}`));
  const vistos = new Set(), out = [];
  for (const a of actividad || []) {
    const k = `${a.persona}|${a.fecha}`;
    if (a.fecha >= hoy || hay.has(k) || vistos.has(k)) continue;
    vistos.add(k); out.push({ persona: a.persona, fecha: a.fecha });
  }
  return out;
}
/** ¿Puede esa persona agregar un cobro con esa fecha? Regla del servidor (tg_caja_cerrada). */
export function puedeAgregarCobro({ fecha, hoy, cierre, esEquipo }) {
  if (cierre && cierre.estado === 'cerrada') return { ok: false, motivo: 'La caja de ese día ya está cerrada. Pídele al administrador que la reabra.' };
  if (esEquipo && fecha < hoy && !(cierre && cierre.estado === 'reabierta')) return { ok: false, motivo: 'La caja de ese día ya cerró. Pídele al administrador que la reabra.' };
  return { ok: true };
}
export const ETIQUETA_CIERRE = { manual: 'Cierre manual', automatico: 'Cierre automático: no contó el efectivo' };
