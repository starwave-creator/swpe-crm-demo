// Líneas compactas de Mi día y la insignia de "Mis pendientes" (ronda 7 punto 2, presentadas distinto en la ronda 8). El cálculo vive en lib/alertas-equipo.js
// (una sola función) y el agrupado en lib/pendientes-equipo.js.
import { h } from '../ui/dom.js';
import { miMetaSemana, veSuMeta } from '../lib/mi-meta.js';
import { alertasEquipo } from '../lib/alertas-equipo.js';
import { lineasMiDia, totalPendientes } from '../lib/pendientes-equipo.js';

/** Carga lo que la persona puede leer (RLS) y calcula sus alertas. cargado: tablas ya leídas por la vista (para no pedirlas dos veces). */
export async function cargarAlertasEquipo(app, cargado = {}) {
  if (!app.isStaff()) return [];
  const hoy = app.hoy(), uid = app.user.id;
  const conMeta = veSuMeta(app.params, app.cargo(uid) || app.profile?.cargo);
  // Rendimiento 2: las tablas que faltan por leer salen en UNA petición por lote (la cola en vivo, contact_reservations, se pide aparte); lo que la pantalla ya trajo no se vuelve a pedir
  const faltan = ['tasks', 'deliverables', 'task_updates', 'deliverable_updates', ...(conMeta ? ['staff_goals', 'prospects', 'kpi_entries', 'memberships'] : [])].filter((t) => !cargado[t]);
  if (app.db.leerLote && faltan.length >= 2) app.db.leerLote(faltan).catch(() => {});
  const L = async (t) => cargado[t] || app.db.list(t).catch(() => []);
  // todo a la vez (antes las lecturas de la meta esperaban a las de tareas y entregables)
  const [[tareas, entregables, taskUpdates, deliverableUpdates], datosMeta] = await Promise.all([
    Promise.all([L('tasks'), L('deliverables'), L('task_updates'), L('deliverable_updates')]),
    conMeta ? Promise.all([L('staff_goals'), L('prospects'), L('kpi_entries'), L('memberships'), L('contact_reservations')]) : null]);
  let miMeta = null;
  if (conMeta) {
    const [goals, prospects, kpis, memberships, reservas] = datosMeta;
    miMeta = miMetaSemana({ goals, prospects, kpis, memberships, reservas }, uid, hoy);
  }
  return alertasEquipo({ hoy, uid, params: app.params, tareas, entregables, taskUpdates, deliverableUpdates, miMeta });
}

/**
 * Bloque de Mi día: hasta 3 líneas cortas (tareas, entregables, metas), cada una solo si el número es mayor que cero; la más urgente primero.
 * Sin pendientes: una sola línea tranquila. Cada línea tiene un botón "Ver" que abre la pestaña de Mis pendientes; en tareas y entregables resalta lo vencido o por vencer, y en metas no resalta nada.
 */
export function bloqueLineas(alertas) {
  const { lineas, tranquilo, textoTranquilo } = lineasMiDia(alertas);
  if (tranquilo) return h('p', { class: 'lineas-pendientes lineas-tranquilas', id: 'lineas-pendientes', 'data-sin-pendientes': '' }, h('span', { 'aria-hidden': 'true' }, '✔ '), textoTranquilo);
  return h('ul', { class: 'lineas-pendientes', id: 'lineas-pendientes', 'aria-label': 'Tus pendientes' },
    lineas.map((l) => h('li', { class: ['linea-pendiente', 'nivel-' + l.nivel], 'data-linea': l.pestaña },
      h('span', { class: 'alerta-ico', 'aria-hidden': 'true' }, l.icono), h('span', { class: 'alerta-txt' }, l.texto),
      h('a', { class: 'btn btn-sm', href: l.ruta, 'data-ir-linea': l.pestaña }, 'Ver'))));
}

/** Pone el total en la insignia de "Mis pendientes" del menú (con aria-label descriptivo). */
export function pintarInsignias(alertas) {
  const n = totalPendientes(alertas);
  const a = document.querySelector('.sidenav a[data-path="/mis-pendientes"]'); if (!a) return;
  let b = a.querySelector('.nav-badge-alertas');
  if (!n) { b && b.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'nav-badge nav-badge-alertas'; a.append(b); }
  b.textContent = String(n); b.setAttribute('aria-label', `${n} ${n === 1 ? 'pendiente' : 'pendientes'}`);
}
