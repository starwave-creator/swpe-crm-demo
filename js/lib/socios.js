// Reglas de los socios: estado y color de la membresía, fecha de fin, clasificación de inscripciones, consentimiento y tope de contactos.
// Funciones puras (sin DOM ni base de datos): se prueban en tests/unit.
import { addDays, diffDays, parseISO, toISO, tsToISO, fmtDate } from './dates.js';
import { cuentaParaMeta } from './metas-inscripcion.js';

export const SIN_DATO = 'No sabe / no dijo';
export const TIPOS_MEMBRESIA = { inscripcion_nueva: 'Inscripción nueva', renovacion: 'Renovación', segunda_cuota: 'Pago de segunda cuota' };
export const MEDIOS_PAGO = { efectivo: 'Efectivo', yape: 'Yape', plin: 'Plin', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
/** Ayuda que aparece al elegir "Otro" como medio de pago (la lista de medios no cambia). */
export const AYUDA_OTRO_MEDIO = 'Otro medio de pago: anótalo en las notas.';
// El precio mínimo para pagar en dos cuotas y el interruptor viven en Ajustes › Parámetros (minimo_dos_cuotas, permitir_dos_cuotas): ver parametros-negocio.js.

/** Suma meses de calendario (el día se ajusta al último del mes si hace falta). */
export function addMonths(iso, n) {
  const d = parseISO(iso);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toISO(new Date(Date.UTC(y, m, Math.min(day, last))));
}
/** Fin de la membresía = inicio + meses pagados + días de regalo ("3 meses más 15 días"). El admin puede corregirla. */
export function finMembresia(inicio, mesesPagados, diasRegalo = 0) {
  if (!inicio || mesesPagados == null || Number.isNaN(Number(mesesPagados))) return null;
  return addDays(addMonths(inicio, Number(mesesPagados)), Number(diasRegalo || 0));
}
/** Meses pagados y días de regalo de un plan. Usa las columnas del plan; si faltan, los deduce de los meses totales. */
export function mesesDelPlan(plan) {
  if (!plan) return { meses: null, dias: 0 };
  if (plan.meses_pagados != null) return { meses: Number(plan.meses_pagados), dias: Number(plan.dias_regalo || 0) };
  const t = Number(plan.meses);
  return { meses: Math.floor(t), dias: Math.round((t - Math.floor(t)) * 30) };
}
/** Fin de un plan para una fecha de inicio. Ronda 12: si el plan tiene fecha de fin FIJA (Cerrar el mismo día), esa es la fecha, sin importar el inicio. */
export const finDePlan = (inicio, plan) => { if (plan && plan.fecha_fin_fija) return plan.fecha_fin_fija; const { meses, dias } = mesesDelPlan(plan); return finMembresia(inicio, meses, dias); };

export const normalizarCelular = (s) => {
  const d = String(s || '').replace(/\D/g, '');
  if (!d) return null;
  if (/^51\d{9}$/.test(d)) return '+' + d;
  if (/^\d{9}$/.test(d)) return '+51' + d;
  return String(s).trim();
};
export const celularCorto = (c) => String(c || '').replace(/^\+51/, '');
/** Ronda 13: el celular del socio, o el texto "Sin número" si está vacío (lista de Socios, cola de contactos y ficha). */
export const SIN_NUMERO = 'Sin número';
export const celularOSinNumero = (c) => celularCorto(c) || SIN_NUMERO;
export const dniOculto = (ultimos4) => (ultimos4 ? '****' + ultimos4 : '—');
export const nombreCompleto = (m) => [m?.nombres, m?.apellidos].filter(Boolean).join(' ').trim();

/** Membresía aprobada más reciente (por fecha de fin) sin contar la segunda cuota, que comparte el fin de su primera cuota. */
export function ultimaMembresia(membresias) {
  const ok = (membresias || []).filter((x) => x.estado === 'aprobado' && x.fecha_fin && x.tipo !== 'segunda_cuota');
  ok.sort((a, b) => (a.fecha_fin < b.fecha_fin ? 1 : a.fecha_fin > b.fecha_fin ? -1 : (a.fecha_inicio < b.fecha_inicio ? 1 : -1)));
  return ok[0] || null;
}

/**
 * LA ÚNICA función que decide el estado de un socio. La lista, las pestañas, los contadores, las tarjetas, las alertas, las listas de
 * contacto, el panel, el resumen del dueño y la exportación CSV usan esta función; nadie vuelve a calcularlo por su cuenta.
 *
 * Con "hoy" (el simulado en el demo) y la fecha de fin de la membresía APROBADA más reciente (sin contar la segunda cuota):
 *   Vigente       faltan más de dias_por_vencer días (10)                                  verde    ●  "Le quedan N días"
 *   Por vencer    faltan dias_por_vencer días o menos, incluido el día del vencimiento     rojo     ■  "Vence en N días" / "Vence hoy"
 *   Vencido       venció hace 1 mes de calendario o menos                                  violeta  ◆  "Venció hace N días"
 *   Ex socio      pasó 1 mes y 1 día desde que venció, O tiene baja manual (manda siempre) plomo    ○  "Ex socio" + "Baja" o "Venció el dd/mm/aaaa"
 *   Pendiente     el socio o su primera membresía esperan aprobación (aún sin aprobada)    ámbar    ▲  "Pendiente de revisión"
 *   Sin membresía socio aprobado que no tiene ninguna membresía                             neutro   –  "Sin membresía"
 * "1 mes" = un mes de calendario desde la fecha de fin (addMonths, con ajuste a fin de mes: 31/01 + 1 mes = 28/02).
 */
export const ESTADOS = {
  vigente: { etiqueta: 'Vigente', color: 'verde', icono: '●' },
  por_vencer: { etiqueta: 'Por vencer', color: 'rojo', icono: '■' },
  vencido: { etiqueta: 'Vencido', color: 'violeta', icono: '◆' },
  ex_socio: { etiqueta: 'Ex socio', color: 'plomo', icono: '○' },
  congelado: { etiqueta: 'Congelado', color: 'azul', icono: '❄' },
  pendiente: { etiqueta: 'Pendiente de revisión', color: 'ambar', icono: '▲' },
  sin_membresia: { etiqueta: 'Sin membresía', color: 'neutro', icono: '–' },
};
/** ¿Esta membresía aprobada está congelada hoy? (congelado_desde ≤ hoy < congelado_hasta; el primer día de vuelta ya no cuenta). */
export const estaCongelada = (m, hoy) => !!m && m.estado === 'aprobado' && !!m.congelado_desde && !!m.congelado_hasta && m.congelado_desde <= hoy && hoy < m.congelado_hasta;
export function estadoSocio(socio, membresias, hoy, diasPorVencer = 10) {
  const pendMembresia = (membresias || []).some((x) => x.estado === 'pendiente');
  const base = { pendiente: socio?.estado === 'pendiente' || pendMembresia, pendienteSocio: socio?.estado === 'pendiente', pendienteMembresia: pendMembresia, fin: null, dias: null, desde: null, detalle: null };
  const res = (clave, texto, extra = {}) => ({ ...base, clave, ...ESTADOS[clave], texto, ...extra });
  const u = ultimaMembresia(membresias);
  if (socio?.situacion === 'baja') return res('ex_socio', 'Ex socio', { detalle: socio.fecha_baja ? 'Baja el ' + fmtDate(socio.fecha_baja) : 'Baja', desde: socio.fecha_baja || null, fin: u?.fecha_fin || null, dias: u ? diffDays(hoy, u.fecha_fin) : null });
  if (socio?.estado === 'pendiente') return res('pendiente', 'Pendiente de revisión');
  if (!u) return pendMembresia ? res('pendiente', 'Pendiente de revisión') : res('sin_membresia', 'Sin membresía');
  const dias = diffDays(hoy, u.fecha_fin), fin = u.fecha_fin, extra = { fin, dias, membresia: u };
  // Congelado (ronda 10): manda sobre vigente y por vencer; no es activo y no entra a avisos de renovación ni a la cola. Vuelve solo a "Vigente" al llegar la fecha de vuelta.
  if (estaCongelada(u, hoy)) return res('congelado', 'Congelado', { ...extra, detalle: 'Vuelve el ' + fmtDate(u.congelado_hasta), desde: u.congelado_desde, vuelve: u.congelado_hasta });
  if (dias >= 0) {
    if (dias <= Number(diasPorVencer)) return res('por_vencer', dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence en 1 día' : 'Vence en ' + dias + ' días', extra);
    return res('vigente', 'Le quedan ' + dias + ' días', extra);
  }
  if (hoy > addMonths(fin, 1)) return res('ex_socio', 'Ex socio', { ...extra, detalle: 'Venció el ' + fmtDate(fin), desde: fin });
  return res('vencido', -dias === 1 ? 'Venció hace 1 día' : 'Venció hace ' + (-dias) + ' días', extra);
}

/** ¿Tiene una segunda cuota por cobrar? (pago en dos cuotas sin su segunda cuota registrada). */
export function segundaCuotaPendiente(membresias) {
  const lista = membresias || [];
  return lista.filter((m) => m.pago_en_cuotas && m.segunda_cuota_fecha && m.tipo !== 'segunda_cuota' && m.estado !== 'rechazado'
    && !lista.some((x) => x.tipo === 'segunda_cuota' && x.parent_membership_id === m.id && x.estado !== 'rechazado'));
}

/** Clasifica cada membresía APROBADA: inscripción (socio sin membresía anterior), reactivación (ya tuvo una), renovación o segunda cuota. */
export function clasificarMembresias(membresias) {
  const aprob = (membresias || []).filter((m) => m.estado === 'aprobado');
  const out = new Map();
  for (const m of aprob) {
    if (m.tipo === 'renovacion') out.set(m.id, 'renovacion');
    else if (m.tipo === 'segunda_cuota') out.set(m.id, 'segunda_cuota');
    else {
      const previa = aprob.some((p) => p.member_id === m.member_id && p.tipo !== 'segunda_cuota' && p.id !== m.id
        && (p.fecha_inicio < m.fecha_inicio || (p.fecha_inicio === m.fecha_inicio && String(p.creado_en || '') < String(m.creado_en || ''))));
      out.set(m.id, previa ? 'reactivacion' : 'inscripcion');
    }
  }
  return out;
}

/**
 * Filas diarias con inscripciones, reactivaciones, renovaciones y referidos CALCULADOS desde socios y membresías aprobados,
 * más los ajustes manuales del admin. Se usan junto con las filas del registro del día.
 */
export function kpiDerivados({ membresias = [], socios = [], ajustes = [], planes = [], params = {} }) {
  const clase = clasificarMembresias(membresias);
  const P = new Map((planes || []).map((p) => [p.id, p]));
  const filas = [];
  for (const m of membresias) {
    const c = clase.get(m.id);
    // Ronda 11: INSCRIPCIÓN para la meta = toda membresía de 3 meses o más (parámetro), nueva o renovación (cuentaParaMeta). Reactivaciones y renovaciones se siguen mostrando aparte.
    if (c === 'inscripcion' || c === 'reactivacion' || c === 'renovacion') {
      filas.push({ fecha: m.fecha_inicio, inscripciones: cuentaParaMeta(m, P.get(m.plan_id), params) ? 1 : 0, reactivaciones: c === 'reactivacion' ? 1 : 0, renovaciones: c === 'renovacion' ? 1 : 0, referidos: 0, origen: 'membresia' });
    }
  }
  for (const s of socios) {
    if (s.estado === 'aprobado' && s.recomendado_por) filas.push({ fecha: tsToISO(s.creado_en), inscripciones: 0, reactivaciones: 0, renovaciones: 0, referidos: 1, origen: 'socio' });
  }
  for (const a of ajustes) filas.push({ fecha: a.fecha, inscripciones: Number(a.inscripciones || 0), reactivaciones: Number(a.reactivaciones || 0), renovaciones: 0, referidos: Number(a.referidos || 0), origen: 'ajuste' });
  return filas;
}

// ------------------------------------------------------------ consentimiento y tope (Ley 29733, informe 1.8, 2.6 y 3.1)
export const TIPOS_CONTACTO = { renovacion: 'Aviso de renovación', reactivacion: 'Aviso de reactivación', campana: 'Invitación a una campaña' };
/**
 * Los avisos de renovación y reactivación se permiten a socios y ex socios que dieron su número al inscribirse.
 * Las invitaciones a campañas SOLO a quienes marcaron autoriza_novedades.
 */
export function puedeContactar(socio, tipo) {
  if (!socio) return { ok: false, motivo: 'No se encontró al socio.' };
  if (!socio.celular) return { ok: false, motivo: 'No tiene celular registrado.' };
  if (socio.estado === 'rechazado') return { ok: false, motivo: 'Su registro fue rechazado.' };
  if (tipo === 'campana' && !socio.autoriza_novedades) return { ok: false, motivo: 'No autorizó recibir novedades y campañas (Ley 29733). Solo se le pueden enviar avisos de su membresía.' };
  return { ok: true, motivo: null };
}
/** Contactos de HOY (de todo el equipo) frente al tope diario. */
export function contadorContactos(contactos, hoy, tope = 15) {
  const n = (contactos || []).filter((c) => c.estado !== 'rechazado' && tsToISO(c.fecha_hora) === hoy).length;
  return { n, tope: Number(tope), excede: n > Number(tope), llegaAlTope: n >= Number(tope), cerca: n >= Number(tope) - 3 };
}

export function edadEn(nacimiento, hoy) {
  if (!nacimiento) return null;
  const a = parseISO(nacimiento), h = parseISO(hoy);
  let e = h.getUTCFullYear() - a.getUTCFullYear();
  if (h.getUTCMonth() < a.getUTCMonth() || (h.getUTCMonth() === a.getUTCMonth() && h.getUTCDate() < a.getUTCDate())) e--;
  return e;
}
export const esAdultoMayor = (socio, hoy) => (edadEn(socio?.fecha_nacimiento, hoy) ?? -1) >= 60;

/** Pestañas y filtros de la lista de socios (el dueño no ve "Pendientes de revisión": solo ve lo aprobado). */
export const FILTROS_SOCIOS = [['todos', 'Todos'], ['activos', 'Activos'], ['congelados', 'Congelados'], ['por_vencer', 'Por vencer'], ['vencidos', 'Vencidos'], ['ex_socios', 'Ex socios'], ['adulto_mayor', '60 años o más'], ['segunda_cuota', 'Con segunda cuota pendiente'], ['pendientes', 'Pendientes de revisión']];
/** "Desde cuándo" dentro de Ex socios (por defecto: todos). Las bajas sin fecha entran siempre. */
export const DESDE_EX = [['todos', 'Todos'], ['mes', 'Último mes'], ['6m', 'Últimos 6 meses'], ['anio', 'Último año']];
export const limiteDesde = (desde, hoy) => ({ mes: addMonths(hoy, -1), '6m': addMonths(hoy, -6), anio: addMonths(hoy, -12) }[desde] || null);
export function filtrarSocios(filas, filtro, hoy, { desde = 'todos' } = {}) {
  const lim = limiteDesde(desde, hoy);
  const f = {
    todos: () => true, activos: (r) => ['vigente', 'por_vencer'].includes(r.est.clave), congelados: (r) => r.est.clave === 'congelado', por_vencer: (r) => r.est.clave === 'por_vencer', vencidos: (r) => r.est.clave === 'vencido',
    ex_socios: (r) => r.est.clave === 'ex_socio' && (!lim || r.est.desde == null || r.est.desde >= lim),
    adulto_mayor: (r) => esAdultoMayor(r.socio, hoy) && r.est.clave !== 'ex_socio', segunda_cuota: (r) => r.segunda.length > 0, pendientes: (r) => r.est.pendiente,
  }[filtro] || (() => true);
  return filas.filter(f);
}
/** Cuántos socios hay en cada estado (los siete estados suman el total). */
export function contarEstados(filas) {
  const c = { total: filas.length };
  for (const k of Object.keys(ESTADOS)) c[k] = 0;
  for (const r of filas) c[r.est.clave]++;
  return c;
}
/** Contador de cada pestaña: es EXACTAMENTE la cantidad de filas que aparece al abrirla (misma función de filtro). */
export function contadoresPestanas(filas, hoy, opciones) {
  return Object.fromEntries(FILTROS_SOCIOS.map(([k]) => [k, filtrarSocios(filas, k, hoy, opciones).length]));
}
/** Arma las filas de la lista: un socio con su estado, su segunda cuota pendiente y su último contacto. */
export function armarFilasSocios(socios, membresias, contactos, hoy, diasPorVencer) {
  const porSocio = new Map();
  for (const m of membresias || []) { if (!porSocio.has(m.member_id)) porSocio.set(m.member_id, []); porSocio.get(m.member_id).push(m); }
  const cont = new Map();
  for (const c of contactos || []) { const prev = cont.get(c.member_id); if (!prev || String(c.fecha_hora) > String(prev.fecha_hora)) cont.set(c.member_id, c); }
  return (socios || []).map((s) => {
    const ms = porSocio.get(s.id) || [];
    return { socio: s, membresias: ms, est: estadoSocio(s, ms, hoy, diasPorVencer), segunda: segundaCuotaPendiente(ms), ultimoContacto: cont.get(s.id) || null };
  });
}
