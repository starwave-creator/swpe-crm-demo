// Líneas compactas de Mi día y insignia de "Mis pendientes" (ronda 8, bloques 1 y 2). Funciones puras.
// NO calcula nada nuevo: parte de las alertas de la ronda 7 (lib/alertas-equipo.js, UNA sola función) y solo las agrupa por pestaña de Mis pendientes:
//   tareas -> pestaña Tareas, entregables -> pestaña Entregables, metas -> pestaña Mi meta (Comercial no tiene).
// Cada línea lleva ícono Y texto (el color nunca es el único aviso) y dice cuántas están vencidas y cuántas vencen hoy.
import { contarInsignias } from './alertas-equipo.js';
import { addDays } from './dates.js';

export const PESTAÑAS = ['tareas', 'entregables', 'meta'];
export const TIPO_A_PESTAÑA = { tarea: 'tareas', entregable: 'entregables', meta: 'meta' };
const ICONO = { vencida: '⚠', hoy: '⏰', pronto: '⏳', riesgo: '◔' };
const NOMBRE = { tareas: ['tarea', 'tareas'], entregables: ['entregable', 'entregables'], meta: ['meta', 'metas'] };
const pl = (n, [s, p]) => `${n} ${n === 1 ? s : p}`;

/** Cuántas alertas hay en cada pestaña y cuántas están vencidas o vencen hoy. alertas: la salida de alertasEquipo. */
export function resumenPendientes(alertas) {
  const out = Object.fromEntries(PESTAÑAS.map((p) => [p, { pestaña: p, n: 0, vencidas: 0, hoy: 0, ids: [] }]));
  for (const a of alertas || []) {
    const r = out[TIPO_A_PESTAÑA[a.tipo]]; if (!r) continue;
    r.n++; r.ids.push(a.id);
    if (a.nivel === 'vencida') r.vencidas++; else if (a.nivel === 'hoy') r.hoy++;
  }
  return out;
}
/** Total que muestra la insignia del menú "Mis pendientes": lo mismo que suman las alertas. */
export const totalPendientes = (alertas) => (alertas || []).length;
export { contarInsignias };

/** Texto de una línea: "Tienes 3 tareas pendientes (1 vencida, 1 vence hoy)". */
export function textoLinea(r) {
  const [s, p] = NOMBRE[r.pestaña];
  const base = `Tienes ${r.n} ${r.n === 1 ? `${s} pendiente` : `${p} pendientes`}`;
  if (r.pestaña === 'meta') return base + ' (van por debajo del ritmo de la semana)';
  const partes = [];
  if (r.vencidas) partes.push(`${r.vencidas} ${r.pestaña === 'entregables' ? (r.vencidas === 1 ? 'vencido' : 'vencidos') : (r.vencidas === 1 ? 'vencida' : 'vencidas')}`);
  if (r.hoy) partes.push(r.hoy === 1 ? 'vence hoy' : `${r.hoy} vencen hoy`);
  return partes.length ? `${base} (${partes.join(', ')})` : base;
}
/** Ícono de una línea según lo más urgente que tenga. */
export const iconoLinea = (r) => (r.vencidas ? ICONO.vencida : r.hoy ? ICONO.hoy : r.pestaña === 'meta' ? ICONO.riesgo : ICONO.pronto);
/** Urgencia para ordenar: vencidas, luego vence hoy, luego por vencer, y las metas al final. */
const rango = (r) => (r.vencidas ? 0 : r.hoy ? 1 : r.pestaña === 'meta' ? 3 : 2);

/**
 * Líneas de Mi día: hasta 3, solo las que tienen número > 0, la más urgente primero. Sin pendientes: [] y `tranquilo: true`.
 * Devuelve { lineas: [{ pestaña, n, vencidas, hoy, icono, texto, ruta, nivel }], tranquilo, textoTranquilo, total }.
 */
export function lineasMiDia(alertas) {
  const res = resumenPendientes(alertas);
  const lineas = PESTAÑAS.map((p) => res[p]).filter((r) => r.n > 0)
    .sort((a, b) => rango(a) - rango(b) || b.n - a.n || PESTAÑAS.indexOf(a.pestaña) - PESTAÑAS.indexOf(b.pestaña))
    .map((r) => ({ ...r, icono: iconoLinea(r), texto: textoLinea(r), nivel: r.vencidas ? 'vencida' : r.hoy ? 'hoy' : r.pestaña === 'meta' ? 'riesgo' : 'pronto',
      ruta: `#/mis-pendientes?tab=${r.pestaña}` }));   // las tres líneas abren su pestaña sin resaltar nada (ronda 8C)
  return { lineas, tranquilo: lineas.length === 0, textoTranquilo: 'No tienes pendientes', total: totalPendientes(alertas) };
}
/** Ids de alerta de una pestaña (tarea:ID, entregable:ID, meta:METRICA): sirven para resaltar sus filas. */
export const idsDePestaña = (alertas, pestaña) => (alertas || []).filter((a) => TIPO_A_PESTAÑA[a.tipo] === pestaña).map((a) => a.id.split(':').slice(1).join(':'));

/**
 * Estado de vencimiento de una tarea o entregable para mostrarlo en la lista (texto e ícono, no solo color).
 * nivel: 'vencida' | 'hoy' | 'pronto' (dentro de alerta_dias_antes) | 'pendiente' | 'sin_fecha'. urgente = lo que también cuenta en las líneas de Mi día.
 */
export function estadoVencimiento(fecha, hoy, diasAntes = 2) {
  if (!fecha) return { nivel: 'sin_fecha', icono: '–', texto: 'Sin fecha', urgente: false };
  if (fecha < hoy) return { nivel: 'vencida', icono: ICONO.vencida, texto: 'Vencida', urgente: true };
  if (fecha === hoy) return { nivel: 'hoy', icono: ICONO.hoy, texto: 'Vence hoy', urgente: true };
  if (fecha <= addDays(hoy, diasAntes)) return { nivel: 'pronto', icono: ICONO.pronto, texto: 'Vence pronto', urgente: true };
  return { nivel: 'pendiente', icono: '○', texto: 'Pendiente', urgente: false };
}
