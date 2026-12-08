// Agregaciones para los gráficos. Siempre reciben filas ya filtradas a "aprobado".
import { addDays, weekStart, weeksBetween, inRange, fmtDay } from './dates.js';
import { sum, semaforo } from './calc.js';
import { celular9 } from './celular.js';

export const CAMPOS = ['consultas', 'visitas', 'inscripciones', 'reactivaciones', 'renovaciones', 'referidos', 'videos'];

/**
 * Filas unificadas por fecha para los gráficos y alertas: el registro del día (consultas y visitas) +
 * lo CALCULADO desde socios y membresías aprobados (inscripciones, reactivaciones, renovaciones, referidos) +
 * los datos de la red social y anuncios que carga el admin (videos, seguidores, gasto). Todo ya filtrado a "aprobado".
 */
export function armarKpis({ k = [], prospects = [], deriv = [], social = [] }) {
  const base = (r) => ({ consultas: 0, visitas: 0, inscripciones: 0, reactivaciones: 0, renovaciones: 0, referidos: 0, videos: 0, seguidores_red_social: null, gasto_anuncios: null, ...r });
  return [
    // Consultas y visitas se calculan desde los registros INDIVIDUALES (prospectos); el Registro del día solo aporta las "sin registro individual" (anónimas).
    ...consultasVisitasIndividuales(prospects).map((r) => base(r)),
    ...k.map((r) => base({ fecha: r.fecha, consultas: r.consultas_anonimas || 0, visitas: r.visitas_anonimas || 0, atribuido_a: r.atribuido_a })),
    ...deriv.map((r) => base(r)),
    ...social.map((s) => base({ fecha: s.fecha, videos: s.videos || 0, seguidores_red_social: s.seguidores_red_social, gasto_anuncios: s.gasto_anuncios })),
  ];
}
/**
 * Consultas y visitas de los prospectos APROBADOS (no importados, sin los registros "Hoy no hubo consultas").
 * Una consulta cuenta una vez el día de la consulta. Una VISITA = una PERSONA DISTINTA con "Vino al negocio" (vino_a_probar; el mismo celular es la misma persona):
 * cuenta UNA vez (aunque haya varios días de prueba o dos registros), el día de su primera visita (fecha_prueba, o la visita agendada, o la consulta).
 * El pase de prueba de 3 días es visita; el pase de día NO es ni consulta ni visita. Es el ÚNICO criterio de visita (ronda 6): meta, embudo, KPIs, Mi meta y los seis indicadores.
 * El Registro del día solo suma las consultas y visitas SIN registro individual. Equivale a la vista SQL v_visitas_personas.
 */
export function consultasVisitasIndividuales(prospects) {
  const out = [];
  const personas = new Map();
  for (const p of prospects || []) {
    if (p.estado !== 'aprobado' || p.sin_consultas || p.importado) continue;
    out.push({ fecha: p.fecha, consultas: 1, visitas: 0, atribuido_a: p.atribuido_a });
    if (p.vino_a_probar) {
      const clave = celular9(p.telefono) || 'id:' + p.id, fecha = p.fecha_prueba || p.visita_agendada || p.fecha;
      const previa = personas.get(clave);
      if (!previa || fecha < previa.fecha || (fecha === previa.fecha && String(p.creado_en || '') < String(previa.creado_en || ''))) personas.set(clave, { fecha, atribuido_a: p.atribuido_a, creado_en: p.creado_en });
    }
  }
  for (const v of personas.values()) out.push({ fecha: v.fecha, consultas: 0, visitas: 1, atribuido_a: v.atribuido_a });
  return out;
}
const TIPO_TXT = { inscripcion_nueva: 'inscripción', renovacion: 'renovación', segunda_cuota: 'segunda cuota' };
/** Movimientos de caja: cobros de membresías aprobadas (ingresos, por fecha de pago) + lo que carga el admin. Sin doble conteo. */
export function movimientosCaja({ membresias = [], pases = [], cash = [], nombreSocio = () => '' }) {
  return [
    // Pases de día: línea de caja aparte (no son membresías ni indicadores)
    ...pases.filter((p) => p.estado === 'aprobado').map((p) => ({ fecha: p.fecha, tipo: 'ingreso', monto: Number(p.monto), medio: p.medio_pago, concepto: 'Pase de día · ' + p.nombre, offer_id: null, origen: 'pase_dia', id: p.id, persona: p.creado_por })),
    ...membresias.filter((m) => m.estado === 'aprobado').map((m) => ({ fecha: m.fecha_pago || m.fecha_inicio, tipo: 'ingreso', monto: Number(m.monto_cobrado), medio: m.medio_pago, concepto: nombreSocio(m.member_id) + ' · ' + TIPO_TXT[m.tipo], offer_id: m.offer_id, origen: 'membresia', id: m.id, persona: m.creado_por, matricula: Number(m.matricula_cobrada || 0) })),
    ...cash.map((c) => ({ fecha: c.fecha, tipo: c.tipo, monto: Number(c.monto), medio: c.medio, concepto: c.concepto, offer_id: null, origen: 'admin', id: c.id })),
  ];
}

export function totales(kpis, from, to) {
  const rows = kpis.filter((k) => inRange(k.fecha, from, to));
  const t = Object.fromEntries(CAMPOS.map((c) => [c, sum(rows, (k) => k[c])]));
  t.gasto = sum(rows, (k) => k.gasto_anuncios);
  return t;
}
/** Serie semanal (lunes) de cada indicador entre dos fechas. */
export function serieSemanal(kpis, from, to) {
  return weeksBetween(from, to).map((w) => {
    const rows = kpis.filter((k) => inRange(k.fecha, w, addDays(w, 6)));
    return { semana: w, label: fmtDay(w), ...Object.fromEntries(CAMPOS.map((c) => [c, sum(rows, (k) => k[c])])) };
  });
}
/** Meta semanal de consultas vigente en esa semana (la de la ola que contiene el miércoles de la semana). */
export function metaSemanalConsultas(waves, semana) {
  const mid = addDays(semana, 2);
  const w = waves.filter((x) => inRange(mid, x.fecha_inicio, x.fecha_fin)).sort((a, b) => (a.orden || 0) - (b.orden || 0)).pop()
    || waves.filter((x) => inRange(addDays(semana, 6), x.fecha_inicio, x.fecha_fin))[0];
  return w ? w.meta_consultas_semana : null;
}
/** Consultas por canal de origen: cuenta los prospectos aprobados de la hoja de seguimiento, por "Cómo llegó". */
export function porCanal(prospectos, from, to, canales) {
  const rows = prospectos.filter((k) => inRange(k.fecha, from, to));
  const out = canales.map((c) => ({ canal: c, nombre: c.nombre, consultas: rows.filter((k) => k.canal_id === c.id).length, gasto: 0 }));
  const sinCanal = rows.filter((k) => !k.canal_id || !canales.some((c) => c.id === k.canal_id)).length;
  if (sinCanal) out.push({ canal: null, nombre: 'Sin canal', consultas: sinCanal, gasto: 0 });
  return out.filter((o) => o.consultas > 0).sort((a, b) => b.consultas - a.consultas);
}
/** Costo por consulta diario de los anuncios: gasto del día (datos de la red social y anuncios) ÷ consultas anotadas con el canal Anuncios ese día. */
export function costoDiario(social, prospectos, canalId, from, to) {
  const dias = [...new Set(social.filter((k) => inRange(k.fecha, from, to) && Number(k.gasto_anuncios) > 0).map((k) => k.fecha))].sort();
  return dias.map((d) => {
    const gasto = sum(social.filter((k) => k.fecha === d), (k) => k.gasto_anuncios), cons = prospectos.filter((p) => p.fecha === d && p.canal_id === canalId).length;
    return { fecha: d, label: fmtDay(d), gasto, consultas: cons, costo: cons > 0 ? gasto / cons : null };
  });
}
export function cajaSemanal(cash, from, to) {
  return weeksBetween(from, to).map((w) => {
    const rows = cash.filter((c) => inRange(c.fecha, w, addDays(w, 6)));
    const ing = sum(rows.filter((c) => c.tipo === 'ingreso'), (c) => c.monto), egr = sum(rows.filter((c) => c.tipo === 'egreso'), (c) => c.monto);
    return { semana: w, label: fmtDay(w), ingresos: ing, egresos: egr, neto: ing - egr };
  });
}
export function cajaTotales(cash, from, to) {
  const rows = cash.filter((c) => inRange(c.fecha, from, to));
  const ing = sum(rows.filter((c) => c.tipo === 'ingreso'), (c) => c.monto), egr = sum(rows.filter((c) => c.tipo === 'egreso'), (c) => c.monto);
  return { ingresos: ing, egresos: egr, neto: ing - egr, matricula: sum(rows.filter((c) => c.tipo === 'ingreso'), (c) => c.matricula || 0) };   // matricula: de lo cual matrícula
}
export function tareasPorEstado(tasks) {
  const o = { pendiente: 0, en_curso: 0, hecho: 0, bloqueado: 0 };
  for (const t of tasks) o[t.estado] = (o[t.estado] || 0) + 1;
  return o;
}
export function tareasApiladas(tasks, grupos, keyFn) {
  return grupos.map((g) => { const ts = tasks.filter((t) => keyFn(t) === g.id); return { grupo: g, ...tareasPorEstado(ts), total: ts.length }; });
}
/** Membresías aprobadas por oferta: inscritos (la segunda cuota no es una venta nueva) e ingreso cobrado. */
export function ventasPorOferta(membresias, offers) {
  return offers.map((o) => { const s = membresias.filter((x) => x.offer_id === o.id); return { offer: o, inscritos: s.filter((x) => x.tipo !== 'segunda_cuota').length, ingreso: sum(s, (x) => x.monto_cobrado) }; });
}
/** Tendencia simple: últimos 7 días contra los 7 anteriores. */
export function tendencia(kpis, campo, hoy) {
  const a = sum(kpis.filter((k) => inRange(k.fecha, addDays(hoy, -6), hoy)), (k) => k[campo]);
  const b = sum(kpis.filter((k) => inRange(k.fecha, addDays(hoy, -13), addDays(hoy, -7))), (k) => k[campo]);
  return { actual: a, previo: b, dir: a > b ? 'up' : a < b ? 'down' : 'flat' };
}
export function seguidoresSerie(kpis, hasta) {
  return kpis.filter((k) => k.seguidores_red_social != null && k.fecha <= hasta).sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).map((k) => ({ fecha: k.fecha, label: fmtDay(k.fecha), valor: Number(k.seguidores_red_social) }));
}
export function conteoPico(headcount, hora) {
  return headcount.filter((h) => h.hora === hora).sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).map((h) => ({ fecha: h.fecha, label: fmtDay(h.fecha), personas: Number(h.personas) }));
}
export { semaforo, weekStart };
