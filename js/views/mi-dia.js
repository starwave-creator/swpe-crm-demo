// Mi día (equipo): primero "Registrar" (lo que Recepción usa todo el turno), después hasta 3 líneas cortas con lo pendiente (el detalle está en "Mis pendientes"),
// los avisos de la cola, lo que te devolvieron y los accesos al resumen del día y a tus registros.
// El equipo NO ve metas ni resultados de nadie, ni tareas que no tiene asignadas.
import { h } from '../ui/dom.js';
import { pageHeader, card } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { fmtDayLong } from '../lib/dates.js';
import { abrirRegistro, loadRef, REGISTROS, TABLAS_OPERATIVAS, FORMULARIOS_EQUIPO } from './formularios.js';
import { abrirAltaSocio } from './_socios-forms.js';
import { cargarAlertasEquipo, bloqueLineas, pintarInsignias } from './_alertas-equipo.js';
import { cargarAvisos, bloqueAvisos } from './_avisos-equipo.js';
import { resumenContactosHoy, textoContactosHoy, topeDiarioDe } from '../lib/cola.js';

const ETIQ = { deliverable_updates: 'Avance de un entregable', prospects: 'Consulta o prospecto', day_passes: 'Pase de día', memberships: 'Inscripción o pago', task_updates: 'Avance de tarea', kpi_entries: 'Registro del día' };

export default async function miDia(app, q = {}) {
  const hoy = app.hoy(), yo = app.user.id;
  const D = await loadTables(app.db, { tasks: { order: ['fecha_limite'] }, ...Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, {}])) });
  const ref = await loadRef();
  const alertas = await cargarAlertasEquipo(app, { tasks: D.tasks, deliverables: ref.deliverables, task_updates: D.task_updates, deliverable_updates: D.deliverable_updates, prospects: D.prospects, kpi_entries: D.kpi_entries, memberships: D.memberships });
  pintarInsignias(alertas);
  const avisosEquipo = bloqueAvisos(app, await cargarAvisos(app));
  // ronda 16B: "Contactos de hoy: X de 20 nuevos + Y seguimientos agendados para hoy" (y los atrasados), con lo que ya trae datos_cola: sin consultas nuevas. El dueño no llega a esta pantalla.
  let bloqueContactos = null;
  try {
    const dc = await app.db.rpc('datos_cola', { p_hoy: hoy });
    const r = resumenContactosHoy({ candados: dc.candados || [], reservas: dc.reservas || [], hoy, uid: yo, tope: topeDiarioDe({ params: app.params, topesHoy: dc.topes_hoy, uid: yo }) });
    bloqueContactos = card('Contactos de hoy', h('p', { class: 'kpi-line', id: 'contactos-hoy', 'data-nuevos': String(r.nuevos), 'data-seguimientos': String(r.seguimientos), 'data-atrasados': String(r.atrasados) }, h('span', { 'aria-hidden': 'true' }, r.atrasados ? '⚠ ' : '✆ '), textoContactosHoy(r)),
      h('p', { class: 'muted' }, 'Lo que tomaste es tuyo hasta que se cierre o lo sueltes. Los seguimientos no gastan tus 20 del día.'), h('a', { class: 'btn', href: '#/cola?tab=mios', 'data-ir-mios': '' }, 'Ir a Los míos'));
  } catch { /* sin cola todavía */ }
  const propios = TABLAS_OPERATIVAS.flatMap((t) => D[t].filter((r) => r.creado_por === yo).map((r) => ({ ...r, _t: t })));
  const rechazados = propios.filter((r) => r.estado === 'rechazado' && !['members', 'member_contacts', 'evidence_files'].includes(r._t));
  const abrir = (t, extra) => abrirRegistro(t, { ref, onDone: () => app.route(), ...extra });
  // enlace directo de un entregable ("Ir a Registrar: Consulta o prospecto"): #/?registrar=prospects abre el formulario al entrar
  if (q.registrar && FORMULARIOS_EQUIPO.includes(q.registrar)) app.alMontar = () => { history.replaceState(null, '', '#/'); abrir(q.registrar); };

  return h('div', {},
    pageHeader('Mi día', { subtitle: fmtDayLong(hoy), help: 'Aquí registras tu trabajo con formularios cortos y un solo botón "Guardar". Lo que guardas llega al administrador para revisión; cuenta en los resultados cuando lo apruebe. Debajo ves, en pocas líneas, lo que tienes pendiente: cada línea te lleva a "Mis pendientes". En "Resumen del día" ves que lo tuyo llegó.' }),
    card('Registrar', h('div', { class: 'quick-grid' }, [...FORMULARIOS_EQUIPO.map((t) => h('button', { type: 'button', class: 'btn quick', 'data-quick': t, onclick: () => abrir(t) }, h('span', { class: 'q-ico', 'aria-hidden': 'true' }, REGISTROS[t].ico), ETIQ[t])),
      h('button', { type: 'button', class: 'btn quick', 'data-quick': 'socio', onclick: () => abrirAltaSocio({ ref, onDone: () => app.route() }) }, h('span', { class: 'q-ico', 'aria-hidden': 'true' }, '☺'), 'Agregar socio nuevo')])),
    bloqueContactos,
    bloqueLineas(alertas),
    avisosEquipo,
    rechazados.length ? card('Te devolvieron estos registros', h('p', { class: 'muted' }, 'Corrígelos y vuelve a guardarlos.'), h('ul', { class: 'checklist' }, rechazados.map((r) => h('li', {}, h('div', {}, h('strong', {}, REGISTROS[r._t].label), ': ', REGISTROS[r._t].describe(r, ref), h('div', { class: 'trend-down' }, 'Motivo: ', r.comentario_revision || '—')), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrir(r._t, { existing: r }) }, 'Corregir'))))) : null,
    h('div', { class: 'grid grid-2' },
      card('Resumen del día', h('p', { class: 'muted' }, 'Para confirmar que lo que guardaste llegó, y ver tu caja de hoy.'), h('a', { class: 'btn btn-link', href: '#/dia' }, 'Ver resumen del día')),
      card('Mis registros', h('p', {}, `Recibidos (por revisar): ${propios.filter((r) => r.estado === 'pendiente').length} · Por corregir: ${rechazados.length} · Aprobados: ${propios.filter((r) => r.estado === 'aprobado').length}`), h('a', { class: 'btn', href: '#/registros' }, 'Ver mis registros'))));
}
