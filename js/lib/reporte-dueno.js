// Reporte para el dueño (ronda 8, bloque 4): un solo modelo (partiendo de resumenDinero) que alimenta la vista previa, el PDF, el Excel y el texto para WhatsApp.
// Lenguaje de dinero y resultados, sin gráficos y sin datos sensibles (nombre y monto; nunca DNI ni celular). Todo rotulado "ventas registradas".
import { fmtSoles } from './money.js';
import { fmtDate } from './dates.js';
import { PIE_REPORTE } from './resumen-dinero.js';
import { NOMBRE_NEGOCIO_DEFECTO } from './parametros-negocio.js';

// El nombre del negocio llega como argumento (parámetro nombre_negocio); este es solo el valor de respaldo.
const NEGOCIO = NOMBRE_NEGOCIO_DEFECTO;
const s = (n) => fmtSoles(n, 2);
const personas = (n) => `${n} persona${n === 1 ? '' : 's'}`;
const conPend = (c) => `${c.aprobadas}${c.pendientes ? ` (y ${c.pendientes} pendiente${c.pendientes === 1 ? '' : 's'} de aprobación)` : ''}`;

/** Nombre del archivo: Reporte-CRM-Demo_AAAA-MM-DD_a_AAAA-MM-DD.pdf (o .xlsx). */
export const nombreArchivo = (periodo, ext) => `Reporte-CRM-Demo_${periodo.desde}_a_${periodo.hasta}.${ext}`;
export const textoPeriodo = (p) => (p.desde === p.hasta ? fmtDate(p.desde) : `del ${fmtDate(p.desde)} al ${fmtDate(p.hasta)}`);

/** Modelo del reporte: { negocio, titulo, periodoTxt, generado, resumen: [{ clave, etiqueta, valor, nota }], detalle: { head, rows }, pendientesTexto, pie }. */
export function modeloReporte(r, { negocio = NEGOCIO, generado } = {}) {
  const resumen = [
    { clave: 'ventas', etiqueta: 'Ventas registradas', valor: s(r.registradas), nota: 'Lo que Recepción y Comercial registraron en el periodo' },
    { clave: 'aprobadas', etiqueta: 'De las cuales, aprobadas', valor: s(r.aprobadas), nota: `${r.nAprobadas} cobro${r.nAprobadas === 1 ? '' : 's'}` },
    { clave: 'pendientes', etiqueta: 'De las cuales, pendientes de aprobación', valor: s(r.pendientes), nota: `${r.nPendientes} cobro${r.nPendientes === 1 ? '' : 's'}` },
    { clave: 'meta', etiqueta: 'Meta del periodo', valor: r.meta.soles == null ? 'Sin meta' : s(r.meta.soles), nota: r.meta.soles == null ? '' : r.meta.origen === 'meta_existente' ? 'Meta de ingresos del plan' : `${r.meta.cierres} cierre${r.meta.cierres === 1 ? "" : "s"} × ${s(r.meta.ticket)} por inscripción` },
    { clave: 'falta', etiqueta: 'Lo que falta para la meta', valor: r.falta == null ? '—' : s(r.falta), nota: r.falta === 0 ? 'La meta ya se alcanzó' : '' },
    { clave: 'nuevos', etiqueta: 'Socios nuevos', valor: conPend(r.nuevos), nota: '' },
    { clave: 'renovaciones', etiqueta: 'Renovaciones', valor: conPend(r.renovaciones), nota: '' },
    { clave: 'por_cobrar', etiqueta: 'Dinero por cobrar', valor: `${s(r.porCobrar.monto)} (${personas(r.porCobrar.personas)})`, nota: `Segundas cuotas: ${s(r.porCobrar.segundas.monto)} (${r.porCobrar.segundas.n}). Renovaciones esperadas en los próximos 7 días: ${s(r.porCobrar.renovaciones.monto)} (${r.porCobrar.renovaciones.n}).` },
    { clave: 'estado', etiqueta: 'Cómo va', valor: `${r.estado.icono} ${r.estado.texto}`, nota: r.estado.esperado ? `Lo esperado a esta altura: ${s(r.estado.esperado)}` : '' },
  ];
  return { negocio, titulo: `Reporte para el dueño · ${negocio}`, periodoTxt: textoPeriodo(r.periodo), generado: generado || '', resumen,
    detalle: { head: ['Fecha', 'Socio', 'Tipo', 'Monto'], rows: r.detalle.map((d) => [fmtDate(d.fecha), d.nombre, d.tipo, s(d.monto)]) },
    pendientesTexto: r.nPendientes ? `Además hay ${r.nPendientes} cobro${r.nPendientes === 1 ? '' : 's'} por ${s(r.pendientes)} pendiente${r.nPendientes === 1 ? '' : 's'} de aprobación (no se listan por nombre).` : '', pie: PIE_REPORTE };
}

/** Texto corto para WhatsApp: entre 6 y 8 líneas. */
export function textoWhatsApp(r, { negocio = NEGOCIO } = {}) {
  const lineas = [
    `*${negocio}: ventas registradas ${textoPeriodo(r.periodo)}*`,
    `Total: ${s(r.registradas)} (aprobadas ${s(r.aprobadas)}; pendientes de aprobación ${s(r.pendientes)})`,
    r.meta.soles == null ? 'Meta: aún sin definir' : `Meta: ${s(r.meta.soles)}. Falta: ${s(r.falta)}`,
    `Socios nuevos: ${r.nuevos.aprobadas + r.nuevos.pendientes}. Renovaciones: ${r.renovaciones.aprobadas + r.renovaciones.pendientes}`,
    `Por cobrar: ${s(r.porCobrar.monto)} (${personas(r.porCobrar.personas)})`,
    `Cómo va: ${r.estado.texto}`,
    '_Ventas registradas por el equipo; aprobadas y pendientes, separadas._',
  ];
  return lineas.join('\n');
}

/** Hojas del Excel: "Resumen" (con los montos como números en soles) y "Detalle" (socios nuevos y renovaciones aprobados, con nombre y monto). */
export function hojasExcel(r, m) {
  const num = (x) => ({ v: Number(x), estilo: 'soles' });
  const valores = { ventas: num(r.registradas), aprobadas: num(r.aprobadas), pendientes: num(r.pendientes), meta: r.meta.soles == null ? 'Sin meta' : num(r.meta.soles), falta: r.falta == null ? '—' : num(r.falta), por_cobrar: num(r.porCobrar.monto) };
  const resumen = [[{ v: m.titulo, estilo: 'titulo' }], [`Ventas registradas ${m.periodoTxt}`], [`Generado el ${m.generado}`], [],
    [{ v: 'Concepto', estilo: 'cabecera' }, { v: 'Valor', estilo: 'cabecera' }, { v: 'Detalle', estilo: 'cabecera' }],
    ...m.resumen.map((x) => [{ v: x.etiqueta, estilo: ['ventas', 'por_cobrar'].includes(x.clave) ? 'negrita' : 'normal' }, valores[x.clave] ?? x.valor, x.nota]), [], [m.pie]];
  const detalle = [[{ v: 'Fecha', estilo: 'cabecera' }, { v: 'Socio', estilo: 'cabecera' }, { v: 'Tipo', estilo: 'cabecera' }, { v: 'Monto', estilo: 'cabecera' }],
    ...r.detalle.map((d) => [fmtDate(d.fecha), d.nombre, d.tipo, num(d.monto)]), ...(m.pendientesTexto ? [[], [m.pendientesTexto]] : []), [], [m.pie]];
  return [{ nombre: 'Resumen', anchos: [42, 22, 80], filas: resumen }, { nombre: 'Detalle', anchos: [12, 34, 16, 14], filas: detalle }];
}
