// Mis pendientes (equipo, ronda 8): lo propio de la persona en tres pestañas — Tareas, Entregables y Mi meta (Comercial no tiene Mi meta).
// Reúne lo que antes estaba repartido en Mi día y "Mis entregables". Cada persona ve solo lo suyo (lo impone RLS). Ruta: #/mis-pendientes?tab=tareas|entregables|meta
// Ronda 8C: ninguna pestaña resalta ni marca nada. Si llega un enlace antiguo con foco o solo, se ignoran y la pestaña se abre normal.
import { h } from '../ui/dom.js';
import { pageHeader, card, tabs } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { fmtDayLong } from '../lib/dates.js';
import { abrirRegistro, loadRef } from './formularios.js';
import { miMetaSemana, veSuMeta } from '../lib/mi-meta.js';
import { cargarAlertasEquipo, pintarInsignias } from './_alertas-equipo.js';
import { resumenPendientes } from '../lib/pendientes-equipo.js';
import { tablaTareas } from './_tareas-equipo.js';
import { tablaEntregables, cargarEntregablesEquipo } from './_entregables-equipo.js';
import { tarjetaMiMeta } from './_meta-equipo.js';

const NOMBRE_PESTAÑA = { tareas: 'Tareas', entregables: 'Entregables', meta: 'Mi meta' };

export default async function misPendientes(app, q = {}) {
  const hoy = app.hoy(), yo = app.user.id;
  const cargo = app.cargo(yo) || app.profile?.cargo;
  const verMeta = veSuMeta(app.params, cargo);
  const pestañas = ['tareas', 'entregables', ...(verMeta ? ['meta'] : [])];
  const tab = pestañas.includes(q.tab) ? q.tab : 'tareas';

  const [E, tasks, taskUpdates] = await Promise.all([cargarEntregablesEquipo(app), app.db.list('tasks', { order: ['fecha_limite'] }), app.db.list('task_updates').catch(() => [])]);
  const ref = E.ref;
  const D2 = verMeta ? await loadTables(app.db, { staff_goals: {}, prospects: {}, kpi_entries: {}, memberships: {}, contact_reservations: {} }) : null;
  const alertas = await cargarAlertasEquipo(app, { tasks, deliverables: E.D.deliverables, task_updates: taskUpdates, deliverable_updates: E.D.deliverable_updates, ...(D2 ? { staff_goals: D2.staff_goals, prospects: D2.prospects, kpi_entries: D2.kpi_entries, memberships: D2.memberships, contact_reservations: D2.contact_reservations } : {}) });
  pintarInsignias(alertas);
  const res = resumenPendientes(alertas);
  const refrescar = () => app.route();

  // ---- cuerpo de la pestaña
  const mias = tasks.filter((t) => t.responsable_id === yo && t.estado !== 'hecho');
  const misEnt = E.D.deliverables.filter((d) => d.responsable_id === yo && d.estado !== 'hecho');
  let cuerpo, total;
  if (tab === 'tareas') {
    const filas = mias; total = mias.length;
    cuerpo = tablaTareas({ rows: filas, hoy, params: app.params, onReportar: (t) => abrirRegistro('task_updates', { ref, prefill: { task_id: t.id }, onDone: refrescar }) });
  } else if (tab === 'entregables') {
    const filas = misEnt; total = misEnt.length;
    cuerpo = tablaEntregables({ app, D: E.D, ref, rows: filas, refrescar });
  } else {
    const miMeta = miMetaSemana({ goals: D2.staff_goals, prospects: D2.prospects, kpis: D2.kpi_entries, memberships: D2.memberships, reservas: D2.contact_reservations }, yo, hoy);
    total = miMeta.sinMeta ? 0 : miMeta.filas.length;
    cuerpo = tarjetaMiMeta(miMeta);
  }

  const etiqueta = (p) => `${NOMBRE_PESTAÑA[p]}${res[p].n ? ` (${res[p].n})` : ''}`;
  return h('div', {},
    pageHeader('Mis pendientes', { subtitle: fmtDayLong(hoy), help: 'Aquí está lo tuyo en tres pestañas: las tareas que te asignaron, tus entregables y (si tienes) tu meta de la semana. Cada fila dice si está vencida, vence hoy o está pendiente, con texto y símbolo. Solo ves lo tuyo; no se compara con nadie.' }),
    tabs(pestañas.map((p) => [p, etiqueta(p)]), tab, (t) => { location.hash = '#/mis-pendientes?tab=' + t; }),
    h('p', { class: 'muted', id: 'resumen-pestaña' }, total ? (res[tab].n ? `${res[tab].n} para atender pronto` + (res[tab].vencidas ? `, ${res[tab].vencidas} ${tab === 'entregables' ? 'vencidos' : 'vencidas'}` : '') + (res[tab].hoy ? `, ${res[tab].hoy} ${res[tab].hoy === 1 ? 'vence hoy' : 'vencen hoy'}` : '') + '.' : 'Nada vencido ni por vencer.') : (tab === 'meta' ? 'Todavía no tienes meta para esta semana.' : 'No tienes nada pendiente aquí.')),
    tab === 'meta' ? cuerpo : card(null, cuerpo));
}
