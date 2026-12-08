// Cola de contactos (ronda 4, punto 7). LA ÚNICA función que decide quién está en la cola y con qué etiqueta (`construirCola`).
// Las reglas duras (una reserva por número y día, tope compartido, No contactar, recontacto, contactos fríos) las impone TAMBIÉN la base de datos
// (funciones tomar_contacto, etc.); aquí solo se calcula lo que se muestra. El mismo cálculo sirve al administrador y al equipo.
import { diffDays } from './dates.js';
import { celular9 } from './celular.js';
import { agruparVisitantes, configVisitantes } from './visitantes.js';

/** Etiquetas de la cola: texto + color + ícono (el color nunca es el único aviso) y el texto del Anexo A que se sugiere. */
export const ETIQUETAS = {
  // Ronda 6: orden por prioridad — 1) Por vencer (los que vencen antes), 2) Vencidos (menos días vencidos), 3) Nuevos socios día 3 y 7, 4) Tibios, 5) Sin asistir, 6) Ex socios,
  // 7) Pase de día y referidos, 8) Fríos al final. Dentro de cada etiqueta, por urgencia. (Una persona con 2 etiquetas se queda con la de menor número.)
  por_vencer: { texto: 'Por vencer', icono: '■', plantilla: 'A4', paso: 'Aviso de vencimiento', prioridad: 1 },
  vencido: { texto: 'Vencido', icono: '◆', plantilla: 'A4', paso: 'Aviso con oferta de renovación', prioridad: 2 },
  nuevo_dia: { texto: 'Nuevo socio día 3 / día 7', icono: '★', plantilla: 'A6', paso: 'Seguimiento al día 3 o 7', prioridad: 3 },
  tibio_probo: { texto: 'Tibio, probó clase', icono: '✚', plantilla: 'A6', paso: 'Seguimiento día 3 y día 7', prioridad: 4 },
  tibio_consulto: { texto: 'Tibio, consultó', icono: '✉', plantilla: 'A1', paso: 'Respuesta', prioridad: 4.1 },
  sin_asistir: { texto: 'Sin asistir', icono: '↓', plantilla: 'A5', paso: 'Mensaje de regreso', prioridad: 5 },
  ex_socio: { texto: 'Ex socio', icono: '○', plantilla: 'A3', paso: 'Reactivación', prioridad: 6 },
  pase_dia: { texto: 'Pase de día', icono: '◐', plantilla: 'A2', paso: 'Ofrecer un plan', prioridad: 7 },
  referido_externo: { texto: 'Referido / externo', icono: '⇄', plantilla: 'A8', paso: 'Pase de prueba de 3 días', prioridad: 7.1 },
  frio: { texto: 'Frío', icono: '❄', plantilla: 'A1', paso: 'Un solo mensaje', prioridad: 8 },
  // "En pausa": 3 intentos sin respuesta en 7 días. Sale de la cola de Recepción durante 15 días; el administrador ve la lista.
  // "Inscrito" (ronda 7): quien se inscribió, renovó o reingresó sale de la cola y queda bloqueado para todo el equipo; solo se ve al buscarlo y solo el administrador lo reabre.
  inscrito: { texto: 'Inscrito', icono: '✔', plantilla: 'A1', paso: 'Ya se inscribió: no se le escribe', prioridad: 98 },
  en_pausa: { texto: 'En pausa', icono: '⏸', plantilla: 'A1', paso: 'Esperar: vuelve a la cola cuando termine la pausa', prioridad: 99 },
};
export const CLAVES_AVISO_PROPIO = ['por_vencer', 'vencido', 'ex_socio', 'sin_asistir'];   // las únicas que se permiten a un importado sin autoriza_novedades
export const PLANTILLAS_IMPORTADO_SIN_CONSENTIMIENTO = ['A3', 'A4', 'A5'];
export const ADVERTENCIA_FRIO = 'Sin relación previa: riesgo de reporte de spam en WhatsApp y de multas de Indecopi.';
const VENTANA_TIBIO_CONSULTA_DIAS = 30;
const GRACIA_SEGUIMIENTO_DIAS = 2;     // un seguimiento de día 3 o 7 sigue disponible 2 días más si nadie lo hizo

/**
 * "En pausa" (ronda 6): fecha en que la persona vuelve a la cola, o null si no está en pausa. intentos_sin_respuesta (3) intentos SEGUIDOS "No contestó" dentro de
 * ventana_intentos_dias (7) → pausa_dias (15) desde el último intento. Un resultado distinto de "No contestó" corta la racha. Equivale a public._pausa_hasta (SQL).
 */
export function pausaHasta(resultados, c9, hoy, params = {}) {
  const n = Math.max(1, Number(params.intentos_sin_respuesta ?? 3)), ventana = Number(params.ventana_intentos_dias ?? 7), pausa = Number(params.pausa_dias ?? 15);
  const propios = (resultados || []).filter((r) => r.celular9 === c9 && r.fecha <= hoy)
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.creado_en || '') < String(a.creado_en || '') ? -1 : String(b.creado_en || '') > String(a.creado_en || '') ? 1 : 0));
  let cnt = 0, ult = null, nth = null;
  for (const r of propios) {
    if (r.resultado !== 'no_contesto') break;
    cnt++; if (cnt === 1) ult = r.fecha;
    if (cnt >= n) { nth = r.fecha; break; }
  }
  if (nth && diffDays(nth, ult) < ventana && diffDays(ult, hoy) < pausa) return sumarDias(ult, pausa);
  return null;
}
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export const diasSeguimientoPrueba = (params = {}) => (Array.isArray(params.dias_seguimiento_prueba) && params.dias_seguimiento_prueba.length ? params.dias_seguimiento_prueba.map(Number) : [3, 7]);
/** Último resultado de un celular. */
export const ultimoResultado = (resultados, c9) => (resultados || []).filter((r) => r.celular9 === c9).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.creado_en || '') < String(a.creado_en || '') ? -1 : 1))[0] || null;

/**
 * ¿Se puede contactar hoy? Respeta dias_sin_recontacto después de un resultado, "Posponer hasta" y los resultados que cierran
 * (efecto 'invalido' = número equivocado). catalogo: filas de catalogs (tipo resultado_contacto).
 */
export function bloqueoPorResultado(res, hoy, { diasSinRecontacto = 1, catalogo = [] } = {}) {
  if (!res) return null;
  const efecto = catalogo.find((c) => c.clave === res.resultado)?.efecto || null;
  if (efecto === 'invalido') return { permanente: true, motivo: 'Número equivocado' };
  if (efecto === 'posponer' && res.posponer_hasta) return res.posponer_hasta > hoy ? { motivo: `Pospuesto hasta el ${res.posponer_hasta.split('-').reverse().join('/')}`, hasta: res.posponer_hasta } : null;
  if (diffDays(res.fecha, hoy) < diasSinRecontacto) return { motivo: 'Ya se le escribió hoy: no se recontacta todavía' };
  return null;
}

/**
 * Entradas (todas ya filtradas por lo que la persona puede ver; el equipo las recibe de datos_cola()):
 *   hoy, params, catalogo (resultados de contacto), filasSocios (armarFilasSocios), prospectos, pases, leads, resultados, reservas (de hoy), noContactar [celular9], uid
 * Devuelve la lista de contactos de la cola, UNO por celular, con etiqueta, motivo, último resultado, reserva y si se puede tomar.
 */
export function construirCola({ hoy, params = {}, catalogo = [], filasSocios = [], prospectos = [], pases = [], leads = [], resultados = [], reservas = [], noContactar = [], cierres = [], candados = [], uid = null }) {
  const noC = new Set(noContactar);
  const candadoDe = new Map((candados || []).map((k) => [k.celular9, k]));   // ronda 16B: quién tiene tomado cada contacto (no vence con el día)
  const cerrados = new Map((cierres || []).map((c) => [c.celular9, c]));   // ronda 7: inscripciones registradas (bloqueo para todo el equipo)
  const diasPrueba = diasSeguimientoPrueba(params);
  const cfgV = configVisitantes(params);
  const diasSin = Number(params.dias_sin_recontacto ?? 1);
  const items = new Map();
  const socioDe = new Map();
  for (const f of filasSocios) { const c = celular9(f.socio.celular); if (c && f.socio.estado !== 'rechazado') socioDe.set(c, f); }
  const agregar = (c9, etiqueta, datos) => {
    if (!c9 || noC.has(c9) || cerrados.has(c9)) return;
    const prev = items.get(c9);
    if (prev && ETIQUETAS[prev.etiqueta].prioridad <= ETIQUETAS[etiqueta].prioridad) return;
    items.set(c9, { celular9: c9, clave: c9, etiqueta, ...ETIQUETAS[etiqueta] && { etiquetaTexto: ETIQUETAS[etiqueta].texto, icono: ETIQUETAS[etiqueta].icono, plantilla: ETIQUETAS[etiqueta].plantilla, paso: ETIQUETAS[etiqueta].paso }, ...datos });
  };
  // ---- socios y ex socios
  // Ronda 13: un socio SIN celular también aparece (con la clave "sn:<id>" y el texto "Sin número") pero solo si su membresía está vigente, por vencer o vencida hace un mes o menos (es el estado "Vencido");
  // los ex socios sin número y los que no tienen membresía no entran. No se puede reservar ni escribir sin número (la reserva y el WhatsApp van por el celular): la fila es solo informativa.
  for (const f of filasSocios) {
    const s = f.socio, c0 = celular9(s.celular);
    if (s.estado === 'rechazado' || s.estado === 'pendiente') continue;
    const sinNumero = !c0, c = c0 || 'sn:' + s.id;
    if (sinNumero && !['vigente', 'por_vencer', 'vencido'].includes(f.est.clave)) continue;
    const base = { nombre: [s.nombres, s.apellidos].filter(Boolean).join(' '), fuente: 'member', fuenteId: s.id, importado: !!s.importado, autoriza: !!s.autoriza_novedades, ...(sinNumero ? { sinNumero: true, celular9: '' } : {}) };
    const clave = f.est.clave;
    if (clave === 'por_vencer') agregar(c, 'por_vencer', { ...base, porQue: f.est.texto, dias: f.est.dias, entra: f.est.fin ? sumarDias(f.est.fin, -Number(params.dias_por_vencer ?? 10)) : null });
    else if (clave === 'vencido') agregar(c, 'vencido', { ...base, porQue: f.est.texto, dias: f.est.dias, entra: f.est.fin ? sumarDias(f.est.fin, 1) : null });
    else if (clave === 'ex_socio') agregar(c, 'ex_socio', { ...base, porQue: f.est.detalle || 'Ex socio', entra: f.est.fin ? sumarDias(f.est.fin, 31) : null });
    if (['vigente', 'por_vencer'].includes(clave) && s.ultima_asistencia && diffDays(s.ultima_asistencia, hoy) >= 14) agregar(c, 'sin_asistir', { ...base, porQue: `Hace ${diffDays(s.ultima_asistencia, hoy)} días que no viene`, entra: sumarDias(s.ultima_asistencia, 14) });
    // nuevo socio: día 3 y día 7 de su primera inscripción
    const ins = f.membresias.filter((m) => m.estado !== 'rechazado' && m.tipo === 'inscripcion_nueva').sort((a, b) => (a.fecha_inicio < b.fecha_inicio ? -1 : 1))[0];
    if (ins && !s.importado && ['vigente', 'por_vencer'].includes(clave)) {
      const d = diffDays(ins.fecha_inicio, hoy);
      const dia = diasPrueba.slice().sort((a, b) => a - b).find((x) => d >= x && d <= x + GRACIA_SEGUIMIENTO_DIAS);
      if (dia != null) {
        const ya = resultados.some((r) => r.celular9 === c && diffDays(ins.fecha_inicio, r.fecha) >= dia);
        if (!ya) agregar(c, 'nuevo_dia', { ...base, porQue: `Socio nuevo: día ${dia}`, plantilla: dia === 7 ? 'A7' : 'A6', entra: sumarDias(ins.fecha_inicio, dia) });
      }
    }
  }
  // ---- prospectos
  for (const p of prospectos) {
    const c = celular9(p.telefono ?? p.celular9);
    if (!c || p.estado === 'rechazado' || p.importado || p.se_inscribio || socioDe.has(c)) continue;
    if (p.vino_a_probar && p.consentimiento && p.fecha_prueba) {
      const d = diffDays(p.fecha_prueba, hoy);
      const dia = diasPrueba.slice().sort((a, b) => a - b).find((x) => d >= x && d <= x + GRACIA_SEGUIMIENTO_DIAS);
      if (dia != null && !resultados.some((r) => r.celular9 === c && diffDays(p.fecha_prueba, r.fecha) >= dia)) agregar(c, 'tibio_probo', { entra: sumarDias(p.fecha_prueba, dia), nombre: p.nombre, fuente: 'prospect', fuenteId: p.id, porQue: `Probó una clase hace ${d} días: seguimiento del día ${dia}`, plantilla: dia === 7 ? 'A7' : 'A6' });
    } else if (!p.vino_a_probar && diffDays(p.fecha, hoy) <= VENTANA_TIBIO_CONSULTA_DIAS && diffDays(p.fecha, hoy) >= 0) {
      agregar(c, 'tibio_consulto', { entra: p.fecha, nombre: p.nombre, fuente: 'prospect', fuenteId: p.id, porQue: `Consultó el ${p.fecha.split('-').reverse().join('/')} y no ha visitado` });
    }
  }
  // ---- pase de día: viene seguido y con consentimiento
  for (const v of agruparVisitantes(pases.map((x) => ({ ...x, telefono: x.celular9 ?? x.telefono, autoriza_novedades: x.autoriza ?? x.autoriza_novedades })), hoy, cfgV)) {
    if (v.vieneSeguido && v.autoriza && !v.convertido && !socioDe.has(v.celular)) agregar(v.celular, 'pase_dia', { entra: v.ultimo, nombre: v.nombre, fuente: 'pase', fuenteId: null, porQue: `${v.pases} pases de día, el último el ${v.ultimo.split('-').reverse().join('/')}` });
  }
  // ---- contactos agregados
  for (const l of leads) {
    const c = celular9(l.telefono);
    if (!c || l.prospect_id || l.aprobacion === 'rechazado' || socioDe.has(c)) continue;
    if (l.tipo === 'frio') {
      if (l.no_insistir) continue;
      agregar(c, 'frio', { entra: String(l.creado_en || '').slice(0, 10) || null, nombre: l.nombre, fuente: 'lead', fuenteId: l.id, porQue: `Sin relación previa · de dónde salió: ${l.como_conocio}`, advertencia: ADVERTENCIA_FRIO, aprobacion: l.aprobacion, lead: l, esperaAprobacion: l.aprobacion === 'pendiente' && (params.frios_modo ?? 'aprobar_antes') === 'aprobar_antes' });
    } else agregar(c, 'referido_externo', { entra: String(l.creado_en || '').slice(0, 10) || null, nombre: l.nombre, fuente: 'lead', fuenteId: l.id, porQue: `${l.tipo === 'externo' ? 'Externo' : 'Contacto tibio'} · lo conoció: ${l.como_conocio}`, lead: l });
  }
  // ronda 16B: un contacto que alguien tiene tomado y que ya no aparece por sí solo en la cola (por ejemplo, un socio que se congeló) NO se pierde: sigue en la lista de quien lo tiene
  for (const k of candadoDe.values()) {
    if (items.has(k.celular9) || noC.has(k.celular9) || cerrados.has(k.celular9)) continue;
    items.set(k.celular9, { celular9: k.celular9, clave: k.celular9, etiqueta: ETIQUETAS[k.etiqueta] ? k.etiqueta : 'referido_externo', etiquetaTexto: ETIQUETAS[ETIQUETAS[k.etiqueta] ? k.etiqueta : 'referido_externo'].texto, icono: ETIQUETAS[ETIQUETAS[k.etiqueta] ? k.etiqueta : 'referido_externo'].icono,
      plantilla: ETIQUETAS[ETIQUETAS[k.etiqueta] ? k.etiqueta : 'referido_externo'].plantilla, paso: ETIQUETAS[ETIQUETAS[k.etiqueta] ? k.etiqueta : 'referido_externo'].paso, nombre: k.nombre || 'Sin nombre', fuente: 'otro', fuenteId: null, porQue: 'Contacto tomado: ya no sale solo en la cola', fueraDeCola: true });
  }
  // ---- estado de cada contacto: último resultado, bloqueo, reserva, candado
  const out = [];
  for (const it of items.values()) {
    const res = it.sinNumero ? null : ultimoResultado(resultados, it.celular9);
    const candado = it.sinNumero ? null : candadoDe.get(it.celular9) || null;
    const esMio = !!candado && candado.usuario_id === uid;
    let bloqueo = it.sinNumero ? { permanente: true, sinNumero: true, motivo: 'Sin número: pídelo y agrégalo en la ficha del socio' } : bloqueoPorResultado(res, hoy, { diasSinRecontacto: diasSin, catalogo });
    if (bloqueo?.permanente && !it.sinNumero) continue;
    if (esMio && bloqueo && !bloqueo.hasta && !bloqueo.permanente) bloqueo = null;   // lo que ya atendiste hoy sigue en tus contactos (con la marca "hecho hoy"); solo "Posponer" lo esconde
    const reserva = it.sinNumero ? null : reservas.find((r) => r.celular9 === it.celular9 && ['activa', 'trabajada'].includes(r.estado)) || null;
    const pausa = it.sinNumero || (it.fuente === 'lead' && it.etiqueta === 'frio') ? null : pausaHasta(resultados, it.celular9, hoy, params);   // los fríos siguen con un solo intento
    const importadoSinPermiso = it.fuente === 'member' && it.importado && !it.autoriza && !CLAVES_AVISO_PROPIO.includes(it.etiqueta);
    if (importadoSinPermiso) continue;
    const plantillasPermitidas = it.fuente === 'member' && it.importado && !it.autoriza ? PLANTILLAS_IMPORTADO_SIN_CONSENTIMIENTO : null;
    const enPausa = pausa ? { etiqueta: 'en_pausa', etiquetaOriginal: it.etiqueta, etiquetaTexto: ETIQUETAS.en_pausa.texto, icono: ETIQUETAS.en_pausa.icono, paso: ETIQUETAS.en_pausa.paso, enPausa: true, pausaHasta: pausa,
      bloqueo: { motivo: `En pausa hasta el ${pausa.split('-').reverse().join('/')}: no contestó ${params.intentos_sin_respuesta ?? 3} veces en ${params.ventana_intentos_dias ?? 7} días`, hasta: pausa, pausa: true } } : null;
    // ronda 16B: con candado, "mío" es tener el candado (y que no esté pospuesto ni en pausa: eso lo esconde hasta su fecha); sin candado (contactos tomados antes de esta ronda o por el administrador) vale la reserva de hoy como antes
    const escondidoMio = esMio && !!(enPausa || bloqueo?.hasta);
    const mio = candado ? esMio && !escondidoMio : !!(reserva && reserva.usuario_id === uid);
    const conPersona = candado && !esMio ? (candado.usuario || 'otra persona') : null;
    const propio = candado && esMio ? estadoPropio({ candado, reserva, hoy, uid }) : null;
    const hechoHoy = !!(reserva && reserva.estado === 'trabajada' && reserva.usuario_id === uid) || !!(candado && esMio && res && res.fecha === hoy);
    out.push({ ...it, ...(enPausa || {}), ultimo: res ? { fecha: res.fecha, resultado: res.resultado, nota: res.nota ?? null, proximo: res.proximo_contacto ?? null, hasta: res.posponer_hasta ?? null } : null, bloqueo: enPausa ? enPausa.bloqueo : bloqueo, reserva, candado, mio, propio, hechoHoy, conPersona,
      reservadoPor: !candado && reserva && reserva.usuario_id !== uid ? (reserva.usuario || 'otra persona') : null,
      sinConsentimientoNovedades: it.fuente === 'member' && !it.autoriza, plantillasPermitidas });
  }
  // Ronda 5: dentro de cada etiqueta, por urgencia: Por vencer = primero los que vencen hoy o antes y luego los más cercanos; Vencido = primero los que llevan menos días vencidos.
  out.sort((a, b) => ETIQUETAS[a.etiqueta].prioridad - ETIQUETAS[b.etiqueta].prioridad || urgencia(a) - urgencia(b) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  // Los inscritos no están en ninguna pestaña de trabajo ni en los conteos: solo se ven al buscarlos (out.inscritos), sin botones de acción.
  out.inscritos = [...cerrados.values()].map((c) => ({ celular9: c.celular9, nombre: c.nombre || 'Sin nombre', etiqueta: 'inscrito', etiquetaTexto: ETIQUETAS.inscrito.texto, icono: ETIQUETAS.inscrito.icono, paso: ETIQUETAS.inscrito.paso, plantilla: 'A1',
    fuente: 'cierre', fuenteId: c.member_id || c.id, inscrito: c, porQue: `Inscrito el ${String(c.fecha).split('-').reverse().join('/')}`, ultimo: null, reserva: null, mio: false, reservadoPor: null,
    bloqueo: { permanente: true, inscrito: true, motivo: `Inscrito el ${String(c.fecha).split('-').reverse().join('/')} · registrado por ${c.por || 'alguien del equipo'}` } }));
  return out;
}

// ---------------------------------------------------------------- ronda 16B: el candado y los estados de "Los míos"
/** Fecha de lo pendiente de un candado: lo último que se registró DESPUÉS de tomarlo (fecha de "Posponer hasta" o de próximo contacto), o null si no hay. Una fecha anterior a que se tomó (de otra persona que lo soltó) no cuenta. */
export function fechaPendiente(k) {
  if (!k || !k.ultimo_en || Date.parse(k.ultimo_en) < Date.parse(k.tomado_en)) return null;
  return k.posponer_hasta || k.proximo_contacto || null;
}
/**
 * Estado de un contacto que es tuyo (con candado): 'atrasado' (la fecha pasó y no se atendió; sigue siendo tuyo), 'hoy' (toca hoy), 'tomado_hoy' (lo tomaste hoy y no tiene resultado), 'futuro' (tiene fecha próxima) o
 * 'sin_fecha' (abierto sin fecha). Una sola definición: la usan "Los míos" y el bloque de "Mi día".
 */
export function estadoPropio({ candado, reserva = null, hoy, uid }) {
  const f = fechaPendiente(candado);
  if (!f) return reserva && reserva.estado === 'activa' && reserva.usuario_id === uid ? { clave: 'tomado_hoy', fecha: null } : { clave: 'sin_fecha', fecha: null };
  return { clave: f < hoy ? 'atrasado' : f === hoy ? 'hoy' : 'futuro', fecha: f };
}
/** Orden de "Los míos": atrasados (la fecha más antigua primero), de hoy, tomados hoy sin resultado, futuros (la fecha más próxima primero) y sin fecha. */
export const ORDEN_PROPIO = { atrasado: 0, hoy: 1, tomado_hoy: 2, futuro: 3, sin_fecha: 4 };
export const ordenarMios = (a, b) => (ORDEN_PROPIO[a.propio?.clave] ?? 5) - (ORDEN_PROPIO[b.propio?.clave] ?? 5) || String(a.propio?.fecha || '9999').localeCompare(String(b.propio?.fecha || '9999')) || String(a.nombre).localeCompare(String(b.nombre), 'es');
const dma = (iso) => String(iso).split('-').reverse().slice(0, 2).join('/');
/** Texto del estado de un contacto tuyo: "Tuyo por hoy", "Pendiente por ti · 25/11", "Atrasado desde 20/11" o "Pendiente por ti" (sin fecha). */
export function textoEstadoPropio(propio) {
  if (!propio) return '';
  if (propio.clave === 'tomado_hoy') return 'Tuyo por hoy';
  if (propio.clave === 'atrasado') return 'Atrasado desde ' + dma(propio.fecha);
  if (propio.clave === 'hoy') return 'Pendiente por ti · hoy';
  return propio.fecha ? 'Pendiente por ti · ' + dma(propio.fecha) : 'Pendiente por ti';
}
/**
 * "Contactos de hoy" de una persona (bloque de "Mi día"), calculado solo con lo que trae datos_cola: X = contactos NUEVOS tomados hoy (los que cuentan en los 20), Y = contactos suyos con fecha de hoy
 * (seguimientos agendados para hoy) y Z = atrasados. Lo pospuesto o en pausa no cuenta hasta su fecha.
 */
export function resumenContactosHoy({ candados = [], reservas = [], hoy, uid, tope = 20 }) {
  const nuevos = contactosQuedan(reservas, { tope: null, uid }).usados;
  let seguimientos = 0, atrasados = 0;
  for (const k of candados) {
    if (k.usuario_id !== uid || (k.pausa_hasta && k.pausa_hasta > hoy)) continue;
    const f = fechaPendiente(k);
    if (!f || f > hoy) continue;
    if (f === hoy) seguimientos++; else atrasados++;
  }
  return { nuevos, tope: tope == null ? null : Number(tope), seguimientos, atrasados, total: (candados || []).filter((k) => k.usuario_id === uid).length };
}
/** La frase del bloque: "Contactos de hoy: 4 de 20 nuevos + 3 seguimientos agendados para hoy · 1 atrasado". */
export function textoContactosHoy(r) {
  const nuevos = r.tope == null ? `${r.nuevos} nuevos` : `${r.nuevos} de ${r.tope} nuevos`;
  return `Contactos de hoy: ${nuevos} + ${r.seguimientos} seguimiento${r.seguimientos === 1 ? '' : 's'} agendado${r.seguimientos === 1 ? '' : 's'} para hoy` + (r.atrasados ? ` · ${r.atrasados} atrasado${r.atrasados === 1 ? '' : 's'}` : '');
}
/**
 * Ronda 16B: qué botones lleva la fila de un contacto (nombres internos). Libre: solo "tomar" (el administrador también "repartir"). Tuyo: "atender" (si toca: de hoy, atrasado, sin fecha o tomado hoy sin resultado),
 * "copiar" y "mas" (Abrir WhatsApp, Historial, Soltar). De otra persona: ninguno. El administrador ve en lo ajeno "soltar" (o "liberar" si solo hay una reserva), "reasignar" y "mas" (Historial).
 */
export function botonesFila(it, { esAdmin = false, yo = null } = {}) {
  if (it.inscrito) return esAdmin ? ['reabrir'] : [];
  if (it.sinNumero) return [];
  if (!it.reserva && !it.candado && !it.bloqueo && !it.esperaAprobacion) return esAdmin ? ['tomar', 'repartir'] : ['tomar'];
  const out = [];
  const mioAbierto = !!it.mio && !it.bloqueo?.permanente && it.reserva?.estado !== 'trabajada' && !it.hechoHoy;
  const toca = mioAbierto && (!it.candado || ['atrasado', 'hoy', 'tomado_hoy', 'sin_fecha'].includes(it.propio?.clave));
  if (it.mio) { if (toca) out.push('atender'); out.push('copiar', 'mas'); } else if (it.candado && it.candado.usuario_id === yo) out.push('mas');
  if (esAdmin && (it.candado || it.reserva?.estado === 'activa')) { out.push(it.candado ? 'soltar' : 'liberar', 'reasignar'); if (!it.mio) out.push('mas'); }
  return out;
}
/** Orden por urgencia dentro de una etiqueta (menor = más urgente). dias = días para vencer (negativo si ya venció). */
export const urgencia = (it) => (it.etiqueta === 'por_vencer' ? Number(it.dias ?? 999) : it.etiqueta === 'vencido' ? -Number(it.dias ?? 0) : 0);

/** Filtros de la cola (las listas sueltas de antes: Por vencer, Ex socios y 60 años o más ahora son filtros). */
export const FILTROS_COLA = [['todos', 'Todos'], ['mios', 'Los míos'], ['libres', 'Libres'], ['por_vencer', 'Por vencer'], ['vencido', 'Vencidos'], ['ex_socio', 'Ex socios'], ['sin_asistir', 'Sin asistir'], ['tibios', 'Tibios'], ['pase_dia', 'Pase de día'], ['referido_externo', 'Referidos y externos'], ['frio', 'Fríos'], ['60mas', '60 años o más']];
export function filtrarCola(items, filtro, { filasSocios = [], hoy } = {}) {
  const mayores = new Set(filasSocios.filter((f) => f.socio.fecha_nacimiento && diffDays(f.socio.fecha_nacimiento, hoy) / 365.25 >= 60 && f.est.clave !== 'ex_socio').map((f) => celular9(f.socio.celular) || 'sn:' + f.socio.id));
  const f = {
    todos: (i) => !i.enPausa, mios: (i) => i.mio, libres: (i) => !i.reserva && !i.candado && !i.bloqueo && !i.esperaAprobacion && !i.enPausa,
    tibios: (i) => ['tibio_probo', 'tibio_consulto', 'nuevo_dia'].includes(i.etiqueta), '60mas': (i) => mayores.has(i.clave ?? i.celular9),
  }[filtro] || ((i) => i.etiqueta === filtro);
  const lista = items.filter(f);
  return filtro === 'mios' ? lista.sort(ordenarMios) : lista;   // ronda 16B: "Los míos" va por estado y fecha
}
/**
 * "Quedan N de 20" (ronda 6): el tope es POR PERSONA (Recepción 1, Recepción 2 y Comercial; Ajustes: tope_diario_persona, o la excepción de hoy). El administrador y el dueño no
 * tienen tope (tope: null). Cuenta las reservas de hoy de esa persona que no se soltaron.
 */
export function contactosQuedan(reservas, { tope = 20, uid = null } = {}) {
  const usadas = reservas.filter((r) => r.estado !== 'liberada' && r.estado !== 'atendida_por_otra' && (r.modo || 'normal') === 'normal' && !r.es_seguimiento && r.usuario_id === uid).length;   // ronda 16B: los seguimientos no gastan los 20
  if (tope == null) return { usados: usadas, tope: null, quedan: null, llegoAlTope: false, sinTope: true };
  return { usados: usadas, tope: Number(tope), quedan: Math.max(0, Number(tope) - usadas), llegoAlTope: usadas >= Number(tope), sinTope: false };
}
/** Tope diario de una persona de Recepción o Comercial: la excepción de hoy (topesHoy: [{persona_id, tope}]) o el ajuste tope_diario_persona (20). */
export const topeDiarioDe = ({ params = {}, topesHoy = [], uid }) => { const o = (topesHoy || []).find((t) => t.persona_id === uid); return o ? Number(o.tope) : Number(params.tope_diario_persona ?? 20); };
export const MENSAJE_TOPE = (tope) => `Llegaste a tu tope de hoy (${tope} contactos). Lo que no alcances hoy vuelve a la cola mañana, empezando por lo más urgente.`;
export const friosHoy = (reservas) => reservas.filter((r) => r.estado !== 'liberada' && r.estado !== 'atendida_por_otra' && (r.modo || 'normal') === 'normal' && !r.es_seguimiento && r.etiqueta === 'frio').length;
/** Meta de contactos sugerida cada lunes: lo que cabe en el tope de los días de atención de la semana, sin pasar del tamaño de la cola libre. */
export function metaContactosSugerida({ colaLibre, tope = 20, diasAtencion = 7 }) {
  return Math.max(0, Math.min(Number(colaLibre) || 0, Number(tope) * Number(diasAtencion)));
}
/** Cumplimiento de contactos de una persona: contactos hechos (con resultado) entre los que tiene asignados (reservados). */
export function cumplimientoContactos(reservas, uid) {
  // las atenciones directas no cuentan en las metas de contactos de Recepción, salvo que el admin las atribuya (atribuido_a)
  const mias = reservas.filter((r) => r.estado !== 'liberada' && r.estado !== 'atendida_por_otra' && ((r.modo || 'normal') === 'normal' ? r.usuario_id === uid : r.atribuido_a === uid));
  return { asignados: mias.length, hechos: mias.filter((r) => r.estado === 'trabajada').length };
}
/** Mensaje con el nombre ya puesto: reemplaza [nombre] (y deja el resto de [corchetes] para que la persona los complete). */
export const mensajeConNombre = (cuerpo, nombre) => String(cuerpo || '').replace(/\[nombre\]/g, String(nombre || '').split(' ')[0] || '[nombre]').replace(/\[nombre del amigo\]/g, String(nombre || '').split(' ')[0] || '[nombre del amigo]');

// ---------------------------------------------------------------- tope por persona y por etiqueta (ronda 5, punto 2)
/** Etiquetas que llevan el tope por persona (Ajustes: tope_por_persona_etiquetas, separadas por coma). */
export const etiquetasConTope = (params = {}) => String(params.tope_por_persona_etiquetas ?? 'por_vencer,vencido').split(',').map((x) => x.trim()).filter(Boolean);
/**
 * Lo que el equipo PUEDE trabajar hoy de una etiqueta = min(disponibles, tope diario por persona × personas activas) (ronda 6). Equivale a public._trabajable.
 * Así, con 500 vencidos el reparto no se calcula sobre 500 sino sobre lo que el equipo alcanza a trabajar.
 */
export const trabajable = (disponibles, topeDiario = 20, personas = 1) => Math.min(Number(disponibles), Number(topeDiario) * Math.max(1, Number(personas)));
/**
 * Máximo de contactos de una etiqueta que UNA persona puede tomar en el día. Modo "mitad" (por defecto; desde la 16B se divide entre el divisor del reparto, no entre un 2 fijo): la mitad con 2 personas, redondeada hacia arriba, de lo TRABAJABLE de esa etiqueta ese día,
 * con mínimo 1 (8 disponibles → 4; 1 → 1; 500 disponibles con 2 personas y tope 20 → 20). Modo "fijo": el número de Ajustes por etiqueta (5 por defecto).
 * disponibles = los que ya están tomados hoy + los libres. Equivale a la regla de public._reservar_contacto.
 */
export function topePorPersona({ disponibles, modo = 'mitad', fijo = 5, topeDiario = 20, personas = 2, divisor = null }) {
  if (modo === 'fijo') return Math.max(1, Math.floor(Number(fijo) || 0));
  return Math.max(1, Math.ceil(trabajable(disponibles, topeDiario, personas) / divisorReparto({ divisor, personas })));
}
/**
 * Ronda 16B: el reparto por etiqueta ya no se divide entre un 2 fijo. Divisor = el parámetro divisor_reparto_etiqueta; vacío o 0 = automático = personas que trabajan la cola; mínimo 1.
 * Con 2 personas es la mitad de siempre; con 3, la tercera parte. Equivale a public._divisor_reparto (SQL). Acepta el parámetro suelto (divisor) o todos los ajustes (params).
 */
export function divisorReparto({ divisor = null, params = null, personas = 2 } = {}) {
  const v = Number(divisor ?? params?.divisor_reparto_etiqueta);
  return Math.max(1, Number.isFinite(v) && v > 0 ? Math.floor(v) : Math.floor(Number(personas) || 0));
}
/**
 * Cuántos lleva cada persona por etiqueta y cuánto es su tope. reservas: las de hoy; items: la cola (para contar los libres); params: Ajustes.
 * Devuelve { [etiqueta]: { disponibles, tope, personas: { [uid]: n } } } solo para las etiquetas con tope.
 */
export function resumenTopes({ reservas, items, params = {}, personas = 2 }) {
  const out = {};
  const modo = params.tope_por_persona_modo || 'mitad';
  for (const e of etiquetasConTope(params)) {
    const tomados = reservas.filter((r) => r.etiqueta === e && ['activa', 'trabajada'].includes(r.estado) && (r.modo || 'normal') === 'normal' && !r.es_seguimiento);   // ronda 16B: los seguimientos no cuentan
    const libres = items.filter((i) => i.etiqueta === e && !i.reserva && !i.candado && !i.bloqueo && !i.esperaAprobacion && !i.enPausa).length;   // ronda 16B: lo que alguien tiene tomado de otros días no es libre
    const porPersona = {}; for (const r of tomados) porPersona[r.usuario_id] = (porPersona[r.usuario_id] || 0) + 1;
    const disponibles = tomados.length + libres;
    out[e] = { disponibles, tope: topePorPersona({ disponibles, modo, fijo: params['tope_por_persona_fijo_' + e] ?? 5, topeDiario: Number(params.tope_diario_persona ?? 20), personas, divisor: params.divisor_reparto_etiqueta }), personas: porPersona };
  }
  return out;
}
/** ¿Esta persona ya llegó a su tope en la etiqueta? Devuelve el mensaje que explica por qué, o null. */
export function topeAlcanzado(resumen, e, uid, textoEtiqueta) {
  const r = resumen[e]; if (!r) return null;
  const mios = r.personas[uid] || 0;
  return mios >= r.tope ? `Ya tienes ${mios} de ${r.tope} contactos "${textoEtiqueta}" de hoy; deja algunos para la otra persona.` : null;
}
