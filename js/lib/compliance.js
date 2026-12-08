// Cumplimiento por trabajador (módulo 18). Solo cuenta lo APROBADO. Sin comisiones.
import { addDays, weekStart, weeksBetween, tsToISO, inRange } from './dates.js';
import { semaforo, pct, sum } from './calc.js';
import { consultasVisitasIndividuales } from './metrics.js';

export const METRICAS = {
  cierres: { label: 'Cierres (clientes inscritos)', unidad: 'cierres' },
  consultas: { label: 'Consultas', unidad: 'consultas' },
  visitas: { label: 'Visitas', unidad: 'visitas' },
  inscripciones: { label: 'Inscripciones (hoja de indicadores)', unidad: 'inscripciones' },
  tareas: { label: 'Tareas hechas', unidad: 'tareas' },
  conteos: { label: 'Conteos por hora', unidad: 'tomas' },
  contactos: { label: 'Contactos hechos (con resultado)', unidad: 'contactos' },
  otra: { label: 'Otra (la creas tú)', unidad: '' },
};

/** Meta vigente para una semana (el lunes `semana`): la de mayor vigente_desde que alcance esa semana. */
export function metaVigente(goals, trabajadorId, metrica, semana, periodo = 'semana') {
  const fin = addDays(semana, 6);
  const c = goals.filter((g) => g.trabajador_id === trabajadorId && g.metrica === metrica && g.periodo === periodo
    && g.vigente_desde <= fin && (!g.vigente_hasta || g.vigente_hasta >= semana));
  c.sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1));
  return c[0] || null;
}

/** Cambiar una meta SIN recalcular semanas anteriores: cierra la anterior y crea una nueva desde `desde`. */
export function versionarMeta(goal, nuevoValor, desde) {
  const cierre = { id: goal.id, patch: { vigente_hasta: addDays(desde, -1) } };
  const nueva = { ...goal, id: undefined, valor: Number(nuevoValor), vigente_desde: desde, vigente_hasta: null };
  delete nueva.id; delete nueva.creado_en; delete nueva.creado_por;
  return { cierre, nueva };
}

const ESTADOS_ENVIO = ['pendiente', 'aprobado', 'rechazado'];

/**
 * Calcula el cumplimiento de un trabajador en una semana (lunes).
 * datos: { sales, kpis, prospects, conteos, reservas, tasks, goals, logros, drafts } donde sales/kpis/prospects/drafts traen estado y atribuido_a / creado_por.
 * Consultas y visitas = registros INDIVIDUALES (prospects) atribuidos a la persona + sus "anónimas" del Registro del día. Lo importado no cuenta.
 */
export function cumplimientoSemana(datos, trabajador, semana, today) {
  const fin = addDays(semana, 6);
  const id = trabajador.id;
  const aprob = (r) => r.estado === 'aprobado';
  const cierres = (datos.sales || []).filter((s) => aprob(s) && !s.importado && s.atribuido_a === id && inRange(s.fecha, semana, fin));
  const kp = (datos.kpis || []).filter((k) => aprob(k) && k.atribuido_a === id && inRange(k.fecha, semana, fin));
  const tareasSem = (datos.tasks || []).filter((t) => t.responsable_id === id && t.fecha_limite && inRange(t.fecha_limite, semana, fin));
  const hechasSem = (datos.tasks || []).filter((t) => t.responsable_id === id && t.estado === 'hecho' && t.completada_en && inRange(tsToISO(t.completada_en), semana, fin));
  const tareas = {
    asignadas: tareasSem.length,
    hechas: tareasSem.filter((t) => t.estado === 'hecho').length,
    en_curso: tareasSem.filter((t) => t.estado === 'en_curso').length,
    bloqueadas: tareasSem.filter((t) => t.estado === 'bloqueado').length,
    vencidas: tareasSem.filter((t) => t.estado !== 'hecho' && t.fecha_limite < today).length,
    a_tiempo: tareasSem.filter((t) => t.estado === 'hecho' && t.completada_en && tsToISO(t.completada_en) <= t.fecha_limite).length,
  };
  const mios = (datos.drafts || []).filter((r) => r.creado_por === id && inRange(tsToISO(r.creado_en), semana, fin));
  const borradores = {
    enviados: mios.filter((r) => ESTADOS_ENVIO.includes(r.estado)).length,
    aprobados: mios.filter((r) => r.estado === 'aprobado').length,
    rechazados: mios.filter((r) => r.estado === 'rechazado').length,
    pendientes: mios.filter((r) => r.estado === 'pendiente').length,
  };
  const diasLlenos = new Set(mios.filter((r) => ['kpi', 'headcount', 'prospect'].includes(r._tipo)).map((r) => tsToISO(r.creado_en))).size;
  const ind = consultasVisitasIndividuales((datos.prospects || []).filter((p) => p.atribuido_a === id)).filter((r) => inRange(r.fecha, semana, fin));
  const conteosSem = (datos.conteos || []).filter((c) => aprob(c) && c.atribuido_a === id && inRange(c.fecha, semana, fin)).length;
  // contactos: los que tiene asignados (reservados esa semana) y los que ya tienen resultado
  const reservasSem = (datos.reservas || []).filter((r) => r.usuario_id === id && r.estado !== 'liberada' && inRange(r.fecha, semana, fin));
  const logradoPor = { cierres: cierres.length, consultas: sum(ind, (k) => k.consultas) + sum(kp, (k) => k.consultas_anonimas), visitas: sum(ind, (k) => k.visitas) + sum(kp, (k) => k.visitas_anonimas),
    inscripciones: cierres.length, tareas: hechasSem.length, conteos: conteosSem, contactos: reservasSem.filter((r) => r.estado === 'trabajada').length };
  const metas = [];
  for (const m of Object.keys(METRICAS)) {
    const g = metaVigente(datos.goals || [], id, m, semana, 'semana');
    if (!g) continue;
    let logrado = logradoPor[m];
    if (m === 'otra') {
      const todas = (datos.goals || []).filter((x) => x.trabajador_id === id && x.metrica === 'otra' && x.periodo === 'semana' && x.vigente_desde <= fin && (!x.vigente_hasta || x.vigente_hasta >= semana));
      // varias metas "otra": cada una con su nombre
      for (const og of todas) {
        const lg = (datos.logros || []).find((l) => l.goal_id === og.id && l.semana_inicio === semana);
        const val = lg ? Number(lg.valor) : 0;
        metas.push({ goal: og, metrica: 'otra', nombre: og.nombre_metrica, unidad: og.unidad, meta: og.valor, logrado: val, pct: pct(val, og.valor), semaforo: semaforo(val, og.valor, datos.umbral) });
      }
      continue;
    }
    metas.push({ goal: g, metrica: m, nombre: METRICAS[m].label, unidad: g.unidad || METRICAS[m].unidad, meta: g.valor, logrado, pct: pct(logrado, g.valor), semaforo: semaforo(logrado, g.valor, datos.umbral) });
  }
  return { trabajador, semana, cierres, consultas: logradoPor.consultas, visitas: logradoPor.visitas, inscripciones: logradoPor.inscripciones,
    tareas, borradores, diasLlenos, metas, tieneMeta: metas.length > 0 };
}

/** Todas las semanas entre dos fechas para un trabajador. */
export function cumplimientoRango(datos, trabajador, desde, hasta, today) {
  return weeksBetween(desde, hasta).map((w) => cumplimientoSemana(datos, trabajador, w, today));
}

/** Resumen de un rango (ola o varias semanas): suma de lo hecho y, si hay metas semanales, de lo meta/logrado por métrica. */
export function resumenRango(semanas) {
  const r = { cierres: [], consultas: 0, visitas: 0, inscripciones: 0, tareas: { asignadas: 0, hechas: 0, en_curso: 0, bloqueadas: 0, vencidas: 0, a_tiempo: 0 },
    borradores: { enviados: 0, aprobados: 0, rechazados: 0, pendientes: 0 }, diasLlenos: 0, metas: {} };
  for (const s of semanas) {
    r.cierres.push(...s.cierres); r.consultas += s.consultas; r.visitas += s.visitas; r.inscripciones += s.inscripciones;
    for (const k of Object.keys(r.tareas)) r.tareas[k] += s.tareas[k];
    for (const k of Object.keys(r.borradores)) r.borradores[k] += s.borradores[k];
    r.diasLlenos += s.diasLlenos;
    for (const m of s.metas) {
      const key = m.metrica === 'otra' ? 'otra:' + m.nombre : m.metrica;
      const a = (r.metas[key] ||= { nombre: m.nombre, unidad: m.unidad, meta: 0, logrado: 0, semanas: 0 });
      a.meta += Number(m.meta); a.logrado += Number(m.logrado); a.semanas += 1;
    }
  }
  return r;
}
export { weekStart };
