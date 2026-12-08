// Pase de día (persona que paga un día suelto, sin membresía). Funciones puras.
// "Viene seguido": al menos `veces` pases (3) en los últimos `dias` días (30), contando hoy. LA ÚNICA función; el servidor tiene public.viene_seguido()
// y una prueba compara las dos en los límites (2 pases, 3 pases, 3 pases fuera de la ventana).
import { diffDays } from './dates.js';
import { celular9 } from './celular.js';

export const CONFIG_VISITANTES = { veces: 3, dias: 30 };
export const configVisitantes = (params = {}) => ({ veces: Number(params.viene_seguido_veces ?? 3), dias: Number(params.viene_seguido_dias ?? 30) });

/** pases: filas de pases de día (con fecha y celular/telefono). Cuenta los de ese celular que no estén rechazados dentro de la ventana. */
export function vieneSeguido(pases, celular, hoy, cfg = CONFIG_VISITANTES) {
  const c = celular9(celular);
  if (!c) return false;
  const n = (pases || []).filter((p) => (celular9(p.telefono ?? p.celular9) === c) && p.estado !== 'rechazado' && p.fecha <= hoy && diffDays(p.fecha, hoy) < cfg.dias).length;
  return n >= cfg.veces;
}
/** Visitantes agrupados por celular: nombre del último pase, cantidad, último pase y marca "viene seguido". */
export function agruparVisitantes(pases, hoy, cfg = CONFIG_VISITANTES) {
  const por = new Map();
  for (const p of (pases || []).filter((x) => x.estado !== 'rechazado')) {
    const c = celular9(p.telefono ?? p.celular9); if (!c) continue;
    if (!por.has(c)) por.set(c, []);
    por.get(c).push(p);
  }
  return [...por.entries()].map(([celular, ps]) => {
    ps.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.creado_en || '') < String(a.creado_en || '') ? -1 : 1));
    return { celular, nombre: ps[0].nombre, pases: ps.length, ultimo: ps[0].fecha, vieneSeguido: vieneSeguido(ps, celular, hoy, cfg), autoriza: ps.some((p) => p.autoriza_novedades ?? p.autoriza), convertido: ps.some((p) => p.convertido_member_id || p.convertido) };
  }).sort((a, b) => (a.ultimo < b.ultimo ? 1 : a.ultimo > b.ultimo ? -1 : 0));
}
export const FILTROS_VISITANTES = [['seguido', 'Viene seguido'], ['semana', 'Última semana'], ['todos', 'Todos']];
export function filtrarVisitantes(lista, filtro, hoy) {
  if (filtro === 'seguido') return lista.filter((v) => v.vieneSeguido);
  if (filtro === 'semana') return lista.filter((v) => diffDays(v.ultimo, hoy) <= 7);
  return lista;
}
/** Línea de caja aparte del Registro del día: "Pases de día: N, S/ X" (aprobados o pendientes, no importados, no rechazados). */
export function cajaPases(pases, fecha) {
  const del = (pases || []).filter((p) => p.fecha === fecha && p.estado !== 'rechazado' && !p.importado);
  return { n: del.length, total: del.reduce((a, p) => a + Number(p.monto || 0), 0) };
}
/** Aviso al registrar o convertir: ¿ese celular ya es de un socio (vigente, por vencer, vencido o ex socio)? */
export function avisoSocioPorCelular(filasSocios, celular) {
  const c = celular9(celular); if (!c) return null;
  const f = (filasSocios || []).find((r) => r.socio.estado !== 'rechazado' && celular9(r.socio.celular) === c);
  if (!f) return null;
  const nombre = [f.socio.nombres, f.socio.apellidos].filter(Boolean).join(' ');
  return { socioId: f.socio.id, nombre, estado: f.est.etiqueta, clave: f.est.clave, mensaje: `Este número ya es de ${nombre}, ${f.est.etiqueta.toLowerCase()}.`, sugerirReactivacion: f.est.clave === 'ex_socio' };
}
