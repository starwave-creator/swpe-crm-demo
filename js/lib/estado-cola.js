// Estado de la cola y resultados reales de los contactos (ronda 6, punto 9). Funciones puras.
// La cola puede crecer a 1,000 o 1,200 personas; el tope diario por persona decide cuánto se trabaja por día, y esta tarjeta dice si el ritmo alcanza:
//   ritmo del equipo = tope diario por persona × personas activas;  días para vaciar la cola = cola ÷ ritmo;  entran por día = promedio de los últimos 7 días.
// Alertas (texto e ícono): (a) entran más personas por día de las que se pueden atender, o los días para vaciar superan alerta_dias_cola;
// (b) "por vencer" que vencen en 3 días o menos y aún sin contactar.  Resultados: contactos hechos, contestaron, agendaron, vinieron, se inscribieron y tasa de respuesta.
import { diffDays, addDays } from './dates.js';
import { celular9 } from './celular.js';
import { ETIQUETAS } from './cola.js';
import { esCierre } from './cierres.js';

const ORDEN_ETIQUETAS = Object.keys(ETIQUETAS).filter((k) => !['en_pausa', 'inscrito'].includes(k)).sort((a, b) => ETIQUETAS[a].prioridad - ETIQUETAS[b].prioridad);
export const DIAS_VENTANA = 7;

/** "Por vencer" que vencen en 3 días o menos y aún sin contactar (ni reservados con resultado ni contactados hoy). Una sola definición: la alerta, el botón "Ir a la cola" y el filtro la comparten. */
export const esUrgente = (i, hoy) => !i.sinNumero && i.etiqueta === 'por_vencer' && Number(i.dias) <= 3 && (!i.reserva || i.reserva.estado === 'activa') && !(i.ultimo && i.ultimo.fecha === hoy);
export const textoVence = (i) => (Number(i.dias) <= 0 ? 'Vence hoy' : `Vence en ${i.dias} día${Number(i.dias) === 1 ? '' : 's'}`);
/**
 * items: la cola (construirCola, con en_pausa y reserva); reservas: las de hoy; params: Ajustes; personas: personas activas del equipo (Recepción 1, 2 y Comercial).
 * Devuelve { porEtiqueta: [{clave, texto, icono, n}], total (en cola, sin las pausas ni lo bloqueado), enPausa: [items], ritmo, diasParaVaciar (o null), entranPorDia,
 *   alertas: [{ id, texto, icono, detalle, items? }], porVencerUrgentes: [items] }.
 */
/** Fecha (día de Lima) de un momento guardado con hora. */
export const diaLima = (ts) => (ts ? new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }) : null);
/**
 * Ronda 16B: contactos tomados SIN MOVIMIENTO: llevan más de dias_alerta_candado días (14 por defecto) sin que nadie los atienda, o son de una persona desactivada. Nunca se sueltan solos: el
 * administrador los reparte o los suelta. candados: los de datos_cola. Devuelve [{ ...candado, dias, motivo: 'sin_movimiento' | 'persona_desactivada' }], los más antiguos primero.
 */
export function candadosSinMovimiento({ candados = [], hoy, params = {} }) {
  const limite = Number(params.dias_alerta_candado ?? 14);
  return (candados || []).map((k) => ({ ...k, dias: diffDays(diaLima(k.ultima_actividad) || hoy, hoy), motivo: k.usuario_activo === false ? 'persona_desactivada' : 'sin_movimiento' }))
    .filter((k) => k.usuario_activo === false || k.dias > limite).sort((a, b) => b.dias - a.dias || String(a.nombre).localeCompare(String(b.nombre), 'es'));
}
export function estadoCola({ items, reservas = [], hoy, params = {}, personas = 2, candados = [] }) {
  const topeDiario = Number(params.tope_diario_persona ?? 20);
  const enPausa = items.filter((i) => i.enPausa);
  const activos = items.filter((i) => !i.enPausa && !(i.bloqueo && i.bloqueo.permanente) && !i.esperaAprobacion);
  // "personas en cola": las que se pueden trabajar (libres o ya tomadas hoy); lo bloqueado por un resultado reciente o pospuesto no cuenta
  const enCola = activos.filter((i) => (!i.bloqueo || i.reserva) && !(i.candado && !i.reserva));   // ronda 16B: lo que alguien ya tiene tomado de otros días no está "por tomar" (sale en sus pendientes y en la alerta de sin movimiento)
  const porEtiqueta = ORDEN_ETIQUETAS.map((k) => ({ clave: k, texto: ETIQUETAS[k].texto, icono: ETIQUETAS[k].icono, n: enCola.filter((i) => i.etiqueta === k).length })).filter((x) => x.n > 0);
  const total = enCola.length;
  const ritmo = topeDiario * Math.max(0, Number(personas));
  const diasParaVaciar = ritmo > 0 ? Math.ceil(total / ritmo) : null;
  const desde = addDays(hoy, -(DIAS_VENTANA - 1));
  const entraron = items.filter((i) => !i.sinNumero && i.entra && i.entra >= desde && i.entra <= hoy).length;   // ronda 13: lo que no tiene número no se puede trabajar
  const entranPorDia = Math.round((entraron / DIAS_VENTANA) * 10) / 10;
  const alertas = [];
  const limiteDias = Number(params.alerta_dias_cola ?? 10);
  if (total > 0 && (entranPorDia > ritmo || (diasParaVaciar != null && diasParaVaciar > limiteDias))) {
    alertas.push({ id: 'cola_desborda', icono: '⚠', texto: 'La cola crece más rápido de lo que se atiende',
      detalle: `Entran ${entranPorDia} por día y el equipo atiende ${ritmo}; vaciarla tardaría ${diasParaVaciar ?? '—'} día(s) (límite ${limiteDias}). Sube el tope, suma a Comercial o depura la lista.` });
  }
  const urgentes = items.filter((i) => esUrgente(i, hoy));
  if (urgentes.length) {
    alertas.push({ id: 'por_vencer_urgentes', icono: '⏰', texto: `${urgentes.length} socio(s) por vencer en 3 días o menos y aún sin contactar`,
      detalle: urgentes.slice(0, 5).map((i) => `${i.nombre} (${Number(i.dias) <= 0 ? 'vence hoy' : 'en ' + i.dias + ' día' + (Number(i.dias) === 1 ? '' : 's')})`).join(' · ') + (urgentes.length > 5 ? ` · y ${urgentes.length - 5} más` : ''), items: urgentes.slice(0, 5) });
  }
  const sinMov = candadosSinMovimiento({ candados, hoy, params });
  if (sinMov.length) {
    const desactivadas = sinMov.filter((k) => k.motivo === 'persona_desactivada').length;
    alertas.push({ id: 'candados_sin_movimiento', icono: '⏳', texto: `${sinMov.length} contacto(s) tomados sin movimiento: reparte o suelta`,
      detalle: `Más de ${Number(params.dias_alerta_candado ?? 14)} días sin atenderse` + (desactivadas ? ` o de una persona desactivada (${desactivadas})` : '') + '. ' + sinMov.slice(0, 4).map((k) => `${k.nombre || 'Sin nombre'} (con ${k.usuario || 'alguien'}, ${k.dias} días)`).join(' · ') + (sinMov.length > 4 ? ` · y ${sinMov.length - 4} más` : ''), items: sinMov.slice(0, 5) });
  }
  return { porEtiqueta, total, enPausa, ritmo, diasParaVaciar, entranPorDia, alertas, porVencerUrgentes: urgentes, topeDiario, personas: Number(personas), sinMovimiento: sinMov };
}

/**
 * Resultados reales de los contactos por día (equivale a la función SQL public.resultados_contactos). resultados: filas de contact_results (celular9, fecha, resultado, usuario_id);
 * prospectos: prospects (telefono, estado, vino_a_probar, importado, fecha_prueba); membresias: memberships con su celular (celular9) o member_id + socios; catalogo: catalogs (para saber qué resultados cierran);
 * persona: solo esa persona. Ronda 16A: Hechos = primer contacto; Seguimientos = el mismo celular otra vez por la MISMA persona (de otro día) sin un cierre en medio; Vinieron = celulares distintos con
 * el resultado "Vino" o con un prospecto aprobado que vino (14 días), sin contar dos veces al mismo celular; Se inscribieron = solo una membresía aprobada (14 días), ya no el resultado por sí solo.
 * Devuelve [{ fecha, hechos, seguimientos, contestaron, agendaron, vinieron, se_inscribieron }] ordenado por fecha.
 */
export const EFECTOS_QUE_CIERRAN = ['cierra', 'invalido', 'no_contactar'];
export function resultadosDeContactos({ resultados, prospectos = [], membresias = [], socios = [], catalogo = [], desde, hasta, persona = null }) {
  const celDe = new Map(socios.map((s) => [s.id, celular9(s.celular)]));
  const pros = prospectos.filter((p) => p.estado === 'aprobado' && p.vino_a_probar && !p.importado && p.fecha_prueba).map((p) => ({ c: celular9(p.telefono), f: p.fecha_prueba }));
  const mems = membresias.filter((m) => m.estado === 'aprobado' && esCierre(m)).map((m) => ({ c: m.celular9 ?? celDe.get(m.member_id), f: m.fecha_inicio }));
  const cierra = new Set(catalogo.filter((c) => c.tipo === 'resultado_contacto' && EFECTOS_QUE_CIERRAN.includes(c.efecto)).map((c) => c.clave));
  const porCelular = new Map();
  for (const r of resultados) { const l = porCelular.get(r.celular9) || []; l.push(r); porCelular.set(r.celular9, l); }
  const esSeguimiento = (r) => { const todos = porCelular.get(r.celular9) || []; return todos.some((p) => p.usuario_id === r.usuario_id && p.fecha < r.fecha && !todos.some((k) => cierra.has(k.resultado) && k.fecha >= p.fecha && k.fecha < r.fecha)); };
  const dias = new Map(), vinieron = new Map();
  for (const r of resultados) {
    if (r.fecha < desde || r.fecha > hasta || (persona && r.usuario_id !== persona)) continue;
    const d = dias.get(r.fecha) || { fecha: r.fecha, hechos: 0, seguimientos: 0, contestaron: 0, agendaron: 0, vinieron: 0, se_inscribieron: 0 };
    if (esSeguimiento(r)) d.seguimientos++; else d.hechos++;
    if (!['no_contesto', 'numero_equivocado'].includes(r.resultado)) d.contestaron++;
    if (r.resultado === 'agendo_visita') d.agendaron++;
    const dentro = (f) => f >= r.fecha && diffDays(r.fecha, f) <= 14;
    if (r.resultado === 'vino' || pros.some((p) => p.c === r.celular9 && dentro(p.f))) { const v = vinieron.get(r.fecha) || new Set(); v.add(r.celular9); vinieron.set(r.fecha, v); }
    if (mems.some((m) => m.c === r.celular9 && dentro(m.f))) d.se_inscribieron++;
    dias.set(r.fecha, d);
  }
  for (const [f, v] of vinieron) dias.get(f).vinieron = v.size;
  return [...dias.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}
const SUMAS = ['hechos', 'seguimientos', 'contestaron', 'agendaron', 'vinieron', 'se_inscribieron'];
/** Suma de las filas de un rango. */
export const sumarResultados = (filas) => Object.fromEntries(SUMAS.map((k) => [k, filas.reduce((a, f) => a + Number(f[k] || 0), 0)]));
/** Resultados por semana (lunes a domingo) a partir de las filas por día. semanaDe(fecha) -> lunes ISO. */
export function resultadosPorSemana(filas, semanaDe) {
  const m = new Map();
  for (const f of filas) { const w = semanaDe(f.fecha); m.set(w, [...(m.get(w) || []), f]); }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([semana, fs]) => ({ semana, ...sumarResultados(fs) }));
}
/** Tasa de respuesta de los últimos 7 días (contestaron ÷ contactos, en %; contactos = hechos + seguimientos), o null si no hubo contactos. */
export function tasaRespuesta(filas, hoy) {
  const desde = addDays(hoy, -(DIAS_VENTANA - 1));
  const t = sumarResultados(filas.filter((f) => f.fecha >= desde && f.fecha <= hoy));
  const contactos = t.hechos + t.seguimientos;
  return { ...t, contactos, tasa: contactos ? Math.round((t.contestaron / contactos) * 1000) / 10 : null };
}
/** Alerta de tasa de respuesta (null si no aplica). Con pocos contactos no se opina (alerta_tasa_min_contactos). */
export function alertaTasaRespuesta(tr, params = {}) {
  const minimo = Number(params.alerta_tasa_respuesta ?? 20), minContactos = Number(params.alerta_tasa_min_contactos ?? 10);
  const n = tr.contactos ?? tr.hechos;
  if (tr.tasa == null || n < minContactos || tr.tasa >= minimo) return null;
  return { id: 'tasa_respuesta_baja', icono: '⚠', texto: `Responden pocos: ${tr.tasa}% de ${n} contactos en 7 días (mínimo ${minimo}%)`,
    detalle: 'Baja el tope o revisa los mensajes antes de seguir (riesgo de reportes de spam, informe 2.6 y 5.4).' };
}
