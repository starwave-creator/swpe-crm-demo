// Ronda 11: reglas de precios y ventas. Funciones PURAS (no leen nada por su cuenta). Son la misma regla que hacen valer los triggers de la base
// (tg_r11_plan, tg_r11_membresia, tg_r11_grupo_ok, tg_r11_socio, tg_r11_prospecto) y que repite el modo demo; los mensajes son idénticos (lo comprueba tests/db/paridad-ronda11.mjs).
import { addDays, diffDays } from './dates.js';
import { edadMinimaNegocio } from './parametros-negocio.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const dmy = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}`;
const dm = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}`;
/** Días de un mes "real" (365,25 ÷ 12): con él se miden los meses de una membresía de fin fijo. Igual que el 30.4375 de tg_r11_membresia(). */
export const DIAS_POR_MES = 30.4375;
/** Meses reales entre el inicio y el fin: días ÷ 30,4375, redondeado a 2 decimales. */
export const mesesReales = (inicio, fin) => r2(diffDays(inicio, fin) / DIAS_POR_MES);

/** ¿El socio está congelado ese día? (alguna membresía aprobada con congelamiento que cubre el día). Igual que _socio_congelado() de la base. */
export const socioCongelado = (membresias, hoy) => (membresias || []).some((m) => m.estado === 'aprobado' && m.congelado_desde && m.congelado_desde <= hoy && hoy < m.congelado_hasta);

// ------------------------------------------------------------------ planes
/** Precio mínimo por persona del plan: el menor de la tabla por grupo, o su precio. */
export const precioMinimoPlan = (plan) => (plan && plan.es_grupo ? Math.min(...Object.values(plan.precios_grupo || {}).map(Number)) : Number(plan && plan.precio));
/** Precio efectivo por mes (precio por persona ÷ meses totales con los de regalo). */
export const precioPorMes = (plan) => (plan && Number(plan.meses) > 0 ? precioMinimoPlan(plan) / Number(plan.meses) : null);
const mensajePiso = (mes, piso) => `Ese plan queda en S/${r2(mes).toFixed(2)} al mes, por debajo del piso de S/${piso} al mes. Solo se permite con la marca "excepción al piso".`;
/** El piso de precio por mes: devuelve el mensaje de error o null. La marca "excepción al piso" y los planes archivados están exentos. Igual que tg_r11_plan(). */
export function validarPiso(plan, params) {
  const piso = num(params && params.piso_precio_mes);
  if (!plan || plan.archivado || plan.excepcion_piso || piso === null || !(Number(plan.meses) > 0)) return null;
  const mes = precioMinimoPlan(plan) / Number(plan.meses);
  if (mes < piso - 0.005) return mensajePiso(mes, piso);
  return null;
}
/** Precio por persona de un plan por grupo según cuántas personas se inscriben juntas (2 o 3). null si esa cantidad no tiene precio. */
export const precioGrupo = (plan, personas) => { const v = plan && plan.precios_grupo ? plan.precios_grupo[String(personas)] : null; return num(v); };
/** Un plan se puede vender hoy: no archivado y, si tiene fecha propia de inicio, ya empezó. */
export const planVendible = (plan, hoy) => !!plan && !plan.archivado && !(plan.disponible_desde && hoy < plan.disponible_desde);

// ------------------------------------------------------------------ vigencia de una oferta (ronda 12)
/** ¿La oferta exige que la venta Y el inicio caigan dentro de sus fechas? Solo las ofertas con ventana propia y el interruptor encendido (los planes estándar son permanentes). */
export const exigeVigencia = (oferta) => !!oferta && !oferta.permanente && oferta.exigir_inicio_en_vigencia === true;
const dentroDe = (oferta, f) => !!f && f >= oferta.fecha_inicio && f <= oferta.fecha_fin;
/** Mensaje de vigencia: lleva las fechas de la propia oferta (nunca escritas a mano). Igual que tg_r11_membresia(). */
export const mensajeVigencia = (oferta) => `Esta oferta solo vale si la venta y el inicio son entre el ${String(oferta.fecha_inicio).slice(0, 4) === String(oferta.fecha_fin).slice(0, 4) ? dm(oferta.fecha_inicio) : dmy(oferta.fecha_inicio)} y el ${dmy(oferta.fecha_fin)}`;
/** Devuelve el mensaje de error si la oferta exige vigencia y la fecha de venta o la de inicio quedan fuera; si no, null. */
export const validarVigencia = (oferta, fechaVenta, fechaInicio) => (exigeVigencia(oferta) && !(dentroDe(oferta, fechaVenta) && dentroDe(oferta, fechaInicio ?? fechaVenta)) ? mensajeVigencia(oferta) : null);

// ------------------------------------------------------------------ regalo por renovar a tiempo
/** Días de regalo por renovar a tiempo. Aplica solo en una RENOVACIÓN de un plan ESTÁNDAR, si se renueva antes del vencimiento o el mismo día, y hasta la fecha límite (parámetros). */
export function regaloPuntualidad({ tipo, plan, oferta, fechaPago, finAnterior, params }) {
  if (tipo !== 'renovacion' || !plan || !oferta || !oferta.estandar || plan.meses_pagados === null || plan.meses_pagados === undefined) return 0;
  const limite = params && params.regalo_puntualidad_limite ? String(params.regalo_puntualidad_limite) : null;
  const dias = num(params && params['regalo_puntualidad_dias_' + plan.meses_pagados]) || 0;
  if (!limite || dias <= 0 || !finAnterior || fechaPago > limite || fechaPago > finAnterior) return 0;
  return Math.trunc(dias);
}

// ------------------------------------------------------------------ cada venta
/**
 * Reglas de una venta nueva (membresía). Entradas: m (la fila que se inserta), plan, oferta (la del plan), ofertas (todas), delSocio (las membresías que ya tiene el socio), params, hoy.
 * Devuelve { error } o { cambios } con lo que la base pone sola (tipo de inscripción, grupo, fecha de fin, campaña, regalo por renovar a tiempo). Mismo orden que tg_r11_membresia().
 */
export function reglasDeVenta({ m, plan, oferta, ofertas, delSocio, params, hoy }) {
  const tipoInsc = m.tipo === 'segunda_cuota' ? null : m.tipo === 'renovacion' ? 'renovacion' : 'nueva';
  const cambios = { tipo_inscripcion: tipoInsc, dias_regalo_puntualidad: 0, campana_id: null, grupo_id: m.grupo_id ?? null, fecha_fin: m.fecha_fin ?? null };
  if (m.importado) return { cambios: { ...cambios, tipo_inscripcion: m.tipo_inscripcion ?? null, grupo_id: m.grupo_id ?? null } };   // lo importado trae su propia trazabilidad
  if (m.tipo === 'segunda_cuota') return { cambios: { ...cambios, grupo_id: null } };
  if ((m.tipo === 'inscripcion_nueva' || m.tipo === 'renovacion') && (socioCongelado(delSocio, m.fecha_pago) || socioCongelado(delSocio, hoy))) return { error: 'Reactiva primero el congelamiento' };
  if (!plan) return { cambios: { ...cambios, grupo_id: null } };
  if (plan.archivado) return { error: 'Ese plan está archivado: ya no se vende. Elige un plan vigente.' };
  if (plan.disponible_desde && m.fecha_pago < plan.disponible_desde) return { error: `Ese plan empieza a venderse el ${dmy(plan.disponible_desde)}.` };
  { const v = validarVigencia(oferta, m.fecha_pago, m.fecha_inicio); if (v) return { error: v }; }   // ronda 12: la venta y el inicio dentro de las fechas de la oferta (si el interruptor está encendido)
  if (plan.solo_nuevos) {
    if ((delSocio || []).some((x) => x.estado !== 'rechazado' && x.id !== m.id)) return { error: 'Esta oferta es solo para clientes nuevos (sin membresía anterior).' };
    if (oferta && !exigeVigencia(oferta) && m.fecha_pago > oferta.fecha_fin) return { error: 'Esta oferta ya terminó.' };
  }
  if (plan.es_grupo) { if (!m.grupo_id) return { error: 'El precio por grupo se registra con todas las personas juntas, en el mismo registro.' }; } else cambios.grupo_id = null;
  if (plan.fecha_fin_fija) {
    // fin fijo: la membresía termina ese día sin importar el inicio; el piso por mes se mide con los meses REALES (días ÷ 30,4375), no con los meses del plan
    cambios.fecha_fin = plan.fecha_fin_fija;
    const ini = m.fecha_inicio ?? m.fecha_pago, piso = num(params && params.piso_precio_mes);
    if (plan.fecha_fin_fija < ini) return { error: `La fecha de fin de este plan (${dmy(plan.fecha_fin_fija)}) es anterior al inicio.` };
    const reales = mesesReales(ini, plan.fecha_fin_fija);
    if (!plan.excepcion_piso && piso !== null && reales > 0 && precioMinimoPlan(plan) / reales < piso - 0.005) return { error: mensajePiso(precioMinimoPlan(plan) / reales, piso) };
  }
  if (oferta && oferta.estandar) {
    const camp = (ofertas || []).filter((o) => o.sobre_estandar && o.activa !== false && o.fecha_inicio <= m.fecha_pago && m.fecha_pago <= o.fecha_fin).sort((a, b) => a.numero - b.numero)[0];
    cambios.campana_id = camp ? camp.id : null;
    if (m.tipo === 'renovacion') {
      const fines = (delSocio || []).filter((x) => x.estado === 'aprobado' && x.tipo !== 'segunda_cuota' && x.fecha_fin).map((x) => x.fecha_fin).sort();
      const dias = regaloPuntualidad({ tipo: m.tipo, plan, oferta, fechaPago: m.fecha_pago, finAnterior: fines[fines.length - 1] || null, params });
      if (dias > 0) { cambios.dias_regalo_puntualidad = dias; if (cambios.fecha_fin) cambios.fecha_fin = addDays(cambios.fecha_fin, dias); }
    }
  }
  return { cambios };
}

/** Precio por grupo: se revisa con TODAS las filas del grupo ya armadas (las personas se inscriben juntas, en el mismo registro). Devuelve el mensaje de error o null. */
export function validarGrupo({ plan, filas }) {
  if (!plan || !plan.es_grupo) return null;
  const f = (filas || []).filter((x) => x.estado !== 'rechazado');
  const n = f.length, precio = precioGrupo(plan, n);
  if (precio === null) return `El precio por grupo vale para 2 o 3 personas que se inscriben juntas, en el mismo registro (hay ${n}).`;
  if (new Set(f.map((x) => x.member_id)).size !== n) return 'Cada persona del grupo debe ser un socio distinto.';
  if (f.some((x) => num(x.precio_plan) !== precio)) return `Con ${n} personas el precio por persona es S/${precio}.`;
  return null;
}

// ------------------------------------------------------------------ socios y prospectos
/** Años cumplidos a la fecha (igual que extract(year from age(hoy, fecha_nacimiento))). */
export function edadEn(fechaNacimiento, hoy) {
  if (!fechaNacimiento) return null;
  const [y1, m1, d1] = String(fechaNacimiento).slice(0, 10).split('-').map(Number), [y2, m2, d2] = String(hoy).slice(0, 10).split('-').map(Number);
  let e = y2 - y1; if (m2 < m1 || (m2 === m1 && d2 < d1)) e--;
  return e;
}
/** De la edad mínima del negocio (parámetro, hoy 13) hasta los 17 años: hace falta el permiso del apoderado. */
export const esMenorConPermiso = (fechaNacimiento, hoy, params) => { const e = edadEn(fechaNacimiento, hoy); return e !== null && e >= edadMinimaNegocio(params) && e <= 17; };
/** Una persona de 13 a 17 años necesita el permiso del apoderado. Devuelve el mensaje de error o null. */
export function validarMenor(socio, hoy, params) {
  if (socio && socio.importado) return null;
  if (esMenorConPermiso(socio && socio.fecha_nacimiento, hoy, params) && !socio.permiso_apoderado) return 'Para una persona menor de 18 años anota el permiso del apoderado.';
  return null;
}
/** Aviso SUAVE (no bloquea): una persona menor de la edad mínima del negocio (parámetro, hoy 13 años). Devuelve el texto o null. */
export const avisoEdadMinima = (fechaNacimiento, hoy, params) => { const e = edadEn(fechaNacimiento, hoy), min = edadMinimaNegocio(params); return e !== null && e >= 0 && e < min ? `El negocio admite desde los ${min} años. Confirma con el dueño antes de inscribir` : null; };
/** Plan con edad mínima (adulto mayor): ¿hay que verificar la edad con documento? */
export const avisoEdad = (plan) => (plan && plan.edad_minima ? 'Verificar edad con documento' : null);
/** Prospecto: nombre y número; el pase de prueba de 3 días solo con volante (y si lo trae un amigo, quién). Devuelve el mensaje de error o null. */
export function validarProspecto(p, celular9) {
  if (!p || p.importado || p.sin_consultas) return null;
  if (!celular9(p.telefono)) return 'Anota el nombre y el número de celular (9 dígitos) de la persona.';
  if (p.tipo_visita === 'pase_prueba_3_dias') {
    if (p.trae_volante !== true) return 'El pase de prueba de 3 días solo se entrega con volante.';
    if (p.volante_amigo && !String(p.volante_de || '').trim()) return 'Anota quién trae el volante.';
  }
  return null;
}
