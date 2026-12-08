// Panel del administrador: mis tareas (hoy y vencidas), pendientes, socios, alertas, lo que vence, respaldo y el tablero completo.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge, tareaBadge, TAREA_ESTADO } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { toast, friendlyError, errorBox } from '../ui/modal.js';
import { bloqueDiferido } from '../ui/esqueleto.js';
import { fmtDayLong, fmtDate, fmtDay, diffDays, addDays } from '../lib/dates.js';
import { clasificarMembresias, contarEstados } from '../lib/socios.js';
import { cargarDatosTablero, construirAlertas, tablero } from './tablero.js';
import { TIPO_LABEL, TABLAS_OPERATIVAS } from './formularios.js';
import { loadTables } from '../data/index.js';
import { codigoLink, tareaLink, anclaBadge } from './_common.js';
import { datosHoja, evaluar } from './_hoja-ui.js';
import { cargarEstadoCola, cargarResultados, tarjetaEstadoCola, tarjetaResultados } from './_estado-cola.js';
import { avisoTope } from './_aviso-tope.js';
import { cargarAvisos, bloqueAvisos } from './_avisos-equipo.js';
import { textoFalta, configHoja } from '../lib/hoja.js';
import { estadoConteoDia, textoFaltaConteo } from '../lib/conteo.js';
import { tarjetaCierre } from './cierre-semana.js';
import { cargarResumenDinero, tarjetaResumenDinero } from './_resumen-dinero.js';
import { vencidasEnBloques, proximos7, esMiaDelAdmin, proximosEntregables, ETIQUETA_INSTRUCTOR } from '../lib/asignacion.js';

export default async function panelAdmin(app) {
  // Rendimiento 2: TODO lo que el Panel necesita sale a la vez. Las tablas van en UNA petición por lote (más, de las tres que crecen con el tiempo, solo las pendientes); las pendientes del resto salen de las tablas
  // completas (la caché las filtra sin pedir nada). Lo demás (estado y resultados de la cola, resumen en dinero, aviso del tope) se pide en paralelo y se pinta cuando llega, sin frenar el Panel.
  // La primera llamada arma el lote antes de que nadie pida esas tablas sueltas: el orden de las líneas de abajo importa.
  const PEND = { eq: { estado: 'pendiente' } };
  const pD = cargarDatosTablero(app, { extras: { week_closings: {}, team_notices: {}, catalogs: {}, task_updates: PEND, change_requests: PEND, deliverable_updates: PEND } });
  const pCola = Promise.all([cargarEstadoCola(app), cargarResultados(app)]).catch(() => null);   // sin cola todavía: las dos tarjetas no se muestran
  const pDinero = cargarResumenDinero(app).catch((e) => ({ error: e }));
  const D = await pD;
  const pend = await loadTables(app.db, Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, PEND])));
  const avisos = await cargarAvisos(app);
  const total = TABLAS_OPERATIVAS.reduce((a, t) => a + pend[t].length, 0);
  const hoy = app.hoy(), yo = app.user.id, P = app.params;
  const alertas = construirAlertas(app, D, total);
  const proxDec = D.decisions.filter((d) => d.estado !== 'resuelta').sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : 1)).slice(0, 3);
  const dias = (f) => { const n = diffDays(hoy, f); return n < 0 ? `vencida hace ${-n} día${-n > 1 ? 's' : ''}: se aplica la regla por defecto` : n === 0 ? 'vence hoy' : `faltan ${n} día${n > 1 ? 's' : ''}`; };
  const cE = contarEstados(D.filasSocios), activos = cE.vigente + cE.por_vencer;
  const mes = hoy.slice(0, 7), clase = clasificarMembresias(D.memberships.filter((m) => !m.importado));
  const renovMes = D.memberships.filter((m) => !m.importado && clase.get(m.id) === 'renovacion' && m.fecha_inicio.slice(0, 7) === mes).length;
  const cerrados = addDays(hoy, -1);
  const evHoja = evaluar(P, datosHoja(D.prospects, D.headcount_counts, D.evidence_files), { hoy, hastaFecha: hoy, desdeFecha: ((c0) => (c0.iniCon && c0.iniSeg && c0.iniCon < c0.iniSeg ? c0.iniCon : c0.iniSeg))(configHoja(P)), minimo: Number(P.minimo_dias_llenos_puerta1 ?? 2) });
  const cfgH = configHoja(P);
  // Ronda 5: "Hoy falta" del admin ya no pide las tomas de hoy (las cuentan los instructores a mano); pide cargar el conteo de AYER (cantidades y foto)
  const fotosC = D.evidence_files.filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado');
  const conteoAyer = estadoConteoDia(cfgH, cerrados, { conteos: D.hc, fotos: fotosC });
  // ---- mis tareas y vencidas en tres bloques
  const bloques = vencidasEnBloques(D.tasks, yo, hoy);
  const cierres = D.week_closings;
  const cierre = tarjetaCierre({ app, D, cierres, hoy });   // ronda 5: aviso persistente de "Cerrar semana" + tarjeta
  const sig = proximos7(D.tasks, yo, hoy, D.deliverables);
  const proxEnt = proximosEntregables(D.deliverables, 5);
  const ESTADO_ENT = { pendiente: ['Pendiente', 'neutral'], en_curso: ['En curso', 'info'], hecho: ['Hecho', 'verde'] };
  const nombre = (id) => (app.persona(id) || 'alguien').replace(' (demo)', '');
  const avance = (t) => openForm({ title: 'Avance: ' + t.codigo, intro: t.titulo, fields: [{ name: 'estado', label: 'Estado', type: 'select', required: true, options: Object.entries(TAREA_ESTADO).map(([value, label]) => ({ value, label })) }, { name: 'evidencia_url', label: 'Evidencia (enlace)', type: 'url', full: true }], values: t, onSubmit: async (v) => { await app.db.update('tasks', t.id, v); toast('Guardado ✔ · avance anotado.'); app.route(); } });
  const hecha = async (t) => { try { await app.db.update('tasks', t.id, { estado: 'hecho' }); toast('Guardado ✔ · marcada como hecha.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const lista = (ts, conNombre) => (ts.length ? h('ul', { class: 'checklist' }, ts.slice(0, 6).map((t) => h('li', {}, h('div', { style: { flex: 1 } }, h('strong', {}, tareaLink(t), ' '), t.titulo, h('div', { class: 'muted' }, `vence ${fmtDay(t.fecha_limite)}`, conNombre && t.responsable_id ? ' · ' + nombre(t.responsable_id) : '')))), ts.length > 6 ? h('li', { class: 'muted' }, `y ${ts.length - 6} más`) : null) : h('p', { class: 'muted' }, 'Ninguna.'));
  const misHoy = sig.hoyYVencidas.sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : 1));
  const tarjeta = (titulo, valor, texto, enlace, etiqueta, id) => card(titulo, h('p', { class: 'kpi-value', id }, valor), h('p', { class: 'muted' }, texto), h('a', { class: 'btn', href: enlace }, etiqueta));
  const ultimo = P.ultimo_respaldo ? diffDays(P.ultimo_respaldo, hoy) : null, avisoDias = Number(P.dias_aviso_respaldo ?? 7);
  // ronda 6: estado de la cola (ritmo, días para vaciarla, alertas) y resultados de los contactos; ronda 8: el resumen en dinero; ronda 7: el aviso del tope. Rendimiento 2: bloques que se llenan cuando llegan sus datos.
  const bCola = bloqueDiferido(), bResultados = bloqueDiferido(), bDinero = bloqueDiferido(), bTope1 = bloqueDiferido(), bTope2 = bloqueDiferido();
  pCola.then((r) => {
    if (!r) { bCola.poner(null); bResultados.poner(null); return; }
    const [{ datos, items }, filasRes] = r;
    bCola.poner(tarjetaEstadoCola(app, { items, datos, equipo: app.perfiles.filter((pp) => pp.role === 'staff' && pp.active) }));
    bResultados.poner(tarjetaResultados(app, filasRes, { titulo: 'Resultados de los contactos (todo el equipo)', ayuda: 'Sirve para decidir si subir o bajar el tope diario por persona.' }));
  });
  pDinero.then((dinero) => bDinero.poner(dinero.error ? errorBox(dinero.error, () => app.route()) : tarjetaResumenDinero(dinero, { titulo: 'Resumen en dinero (lo mismo que ve el dueño)' })));   // ronda 8: el mismo resumen en dinero que ve el dueño
  avisoTope(app, { tareas: D.tasks }).catch(() => null).then((topeAviso) => { bTope1.poner(topeAviso ? topeAviso('aviso-tope') : null); bTope2.poner(topeAviso ? topeAviso('aviso-tope-mis-tareas') : null); });   // ronda 7: "Mañana / Hoy toca revisar el tope de contactos"
  return h('div', {},
    pageHeader('Panel del administrador', { subtitle: fmtDayLong(hoy), help: 'Tu punto de partida. Arriba: tus tareas de hoy y vencidas, lo pendiente de revisar, los socios y lo que vence. Abajo: los gráficos con datos APROBADOS. Si algo parece raro, revisa primero la bandeja de pendientes.' }),
    cierre.aviso('aviso-cierre'),
    bTope1.nodo,
    bloqueAvisos(app, avisos),
    bDinero.nodo,
    h('p', {}, h('a', { class: 'btn', href: '#/reporte', 'data-ir-reporte': '' }, 'Armar el reporte para el dueño')),
    h('div', { class: 'arriba-panel' },
    card('Mis tareas de hoy y vencidas', h('p', { class: 'muted' }, 'Tus tareas con fecha de hoy y las vencidas. Los compromisos del plan (🔒) solo cambian de avance, cierre y evidencia; su fecha solo se mueve con "Correr cronograma".'),
      misHoy.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'table dense', id: 'mis-tareas' }, h('thead', {}, h('tr', {}, ['Código', 'Tarea', 'Fecha', 'Estado', ''].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, misHoy.map((t) => h('tr', { class: t.fecha_limite < hoy ? 'row-bad' : '' }, h('td', { 'data-label': 'Código', class: 'nowrap' }, tareaLink(t)), h('td', { 'data-label': 'Tarea' }, h('div', {}, h('strong', {}, t.titulo), t.compromiso_plan && h('div', {}, badge('🔒 Compromiso del plan', 'info')))),
          h('td', { 'data-label': 'Fecha', class: 'nowrap' }, fmtDate(t.fecha_limite), t.fecha_limite < hoy ? h('span', { class: 'trend-down' }, ' (vencida)') : '', h('div', {}, anclaBadge(t.ancla))), h('td', { 'data-label': 'Estado' }, tareaBadge(t.estado)),
          h('td', { class: 'right' }, h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => avance(t) }, 'Avance o evidencia'), h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: t.estado === 'hecho', onclick: () => hecha(t) }, 'Hecha')))))))) : h('p', { class: 'muted', id: 'mis-tareas-vacio' }, 'No tienes tareas para hoy ni vencidas. 🎉'),
      sig.manana.length || sig.entregablesManana.length ? h('div', { class: 'alert alert-amarillo', role: 'status', id: 'aviso-manana' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, 'Mañana vence' + (sig.manana.length + sig.entregablesManana.length > 1 ? 'n' : '') + [sig.manana.length ? ` ${sig.manana.length} tarea${sig.manana.length > 1 ? 's' : ''} tuya${sig.manana.length > 1 ? 's' : ''}` : '', sig.entregablesManana.length ? `${sig.manana.length ? ' y' : ''} ${sig.entregablesManana.length} entregable${sig.entregablesManana.length > 1 ? 's' : ''}` : ''].join('')), h('p', {}, (() => { const todos = [...sig.manana.map((t) => `${t.codigo} ${t.titulo}`), ...sig.entregablesManana.map((d) => 'Entregable: ' + d.nombre)]; return todos.slice(0, 4).join(' · ') + (todos.length > 4 ? ` · y ${todos.length - 4} más` : ''); })()))) : null,
      cierre.aviso('aviso-cierre-mis-tareas'), bTope2.nodo,
      h('h3', {}, 'Mirada de 7 días'), cierre.aviso('aviso-cierre-7dias'), h('div', { class: 'siete-dias', id: 'siete-dias' }, sig.dias.map((d) => h('div', { class: 'dia-card', 'data-dia': d.fecha }, h('strong', {}, d.fecha === hoy ? 'Hoy' : fmtDayLong(d.fecha).split(' ')[0]), h('div', { class: 'muted' }, fmtDay(d.fecha)), d.tareas.length ? h('div', {}, h('span', { class: 'kpi-mini' }, String(d.tareas.length)), ' tarea' + (d.tareas.length > 1 ? 's' : '')) : null, d.entregables.length ? h('div', { 'data-entregables-dia': d.fecha }, h('span', { class: 'kpi-mini' }, String(d.entregables.length)), ' entregable' + (d.entregables.length > 1 ? 's' : '')) : null, !d.tareas.length && !d.entregables.length ? h('span', { class: 'muted' }, '—') : null)))),
    // Ronda 5: los próximos 5 entregables, junto a mis tareas; los vencidos van resaltados con texto e ícono
    card('Próximos entregables', h('p', { class: 'muted' }, 'Los 5 que vencen primero. En rojo (⚠), los vencidos.'),
      proxEnt.length ? h('ul', { class: 'checklist', id: 'proximos-entregables' }, proxEnt.map((d) => { const venc = d.fecha_limite < hoy; return h('li', { class: venc ? 'row-bad' : '', 'data-entregable': d.id },
        h('div', { style: { flex: 1 } }, h('strong', {}, d.nombre), ' ', codigoLink(d.informe_ref, null), h('div', { class: ['muted', venc ? 'trend-down' : ''] }, venc ? `⚠ Vencido hace ${diffDays(d.fecha_limite, hoy)} día${diffDays(d.fecha_limite, hoy) > 1 ? 's' : ''} (${fmtDate(d.fecha_limite)})` : `Vence el ${fmtDate(d.fecha_limite)}`, ' · ', d.responsable_id ? nombre(d.responsable_id) : d.asignacion_sugerida === 'instructor' ? ETIQUETA_INSTRUCTOR : 'Sin asignar'), h('div', {}, anclaBadge(d.ancla))), badge(...(ESTADO_ENT[d.estado] || ['—', 'neutral']))); })) : h('p', { class: 'muted', id: 'proximos-entregables-vacio' }, 'No hay entregables pendientes. 🎉'),
      h('a', { class: 'btn', href: '#/entregables', 'data-ver-entregables': '' }, 'Ver todos'))),
    h('div', { class: 'grid grid-3' },
      card('Pendientes de revisión', h('p', { class: 'kpi-value', id: 'pend-total' }, total), h('p', { class: 'muted' }, total ? TABLAS_OPERATIVAS.filter((t) => pend[t].length).map((t) => `${TIPO_LABEL[t]}: ${pend[t].length}`).join(' · ') : 'Nada por revisar.'), h('a', { class: 'btn btn-primary', href: '#/pendientes' }, 'Abrir la bandeja')),
      card('Tareas vencidas', h('div', { class: 'vencidas-3', id: 'vencidas' },
        h('div', { 'data-bloque': 'mias' }, h('h3', {}, 'Mías ', h('span', { class: 'kpi-mini', id: 'venc-mias' }, String(bloques.mias.length))), lista(bloques.mias, false)),
        h('div', { 'data-bloque': 'equipo' }, h('h3', {}, 'Del equipo ', h('span', { class: 'kpi-mini', id: 'venc-equipo' }, String(bloques.equipo.length))), lista(bloques.equipo, true)),
        h('div', { 'data-bloque': 'sin' }, h('h3', {}, 'Sin asignar ', h('span', { class: 'kpi-mini', id: 'venc-sin' }, String(bloques.sinAsignar.length))), lista(bloques.sinAsignar, false))),
        h('a', { class: 'btn', href: '#/plan?filtro=vencidas' }, 'Ver tareas vencidas')),
      card('Próximas decisiones del dueño', proxDec.length ? h('ul', { class: 'checklist' }, proxDec.map((d) => h('li', {}, h('div', {}, h('strong', {}, d.titulo), ' ', codigoLink(d.informe_ref, '(ver en el informe)'), h('div', { class: ['countdown', diffDays(hoy, d.fecha_limite) < 0 ? 'trend-down' : ''] }, fmtDate(d.fecha_limite), ' · ', dias(d.fecha_limite)))))) : h('p', { class: 'muted' }, 'No hay decisiones pendientes.'), h('a', { class: 'btn', href: '#/puertas' }, 'Puertas y decisiones'))),
    h('div', { class: 'grid grid-3' },
      cierre.tarjeta,
      tarjeta('Socios activos', activos, 'Con una membresía aprobada que no ha vencido.', '#/socios?filtro=activos', 'Ver socios', 'socios-activos'),
      tarjeta('Socios por vencer', cE.por_vencer, 'Vencen en los próximos días de Ajustes: toca ofrecerles la renovación.', '#/cola?tab=por_vencer', 'Ver la cola de contactos', 'socios-por-vencer'),
      tarjeta('Renovaciones del mes', renovMes, 'Renovaciones aprobadas con inicio este mes.', '#/socios', 'Ver socios', 'renovaciones-mes'),
      card('Días llenos de la hoja', h('p', { class: 'kpi-value', id: 'dias-llenos-total' }, evHoja.llenos), h('p', { class: 'muted' }, 'de ' + evHoja.dias.length + ' días cerrados. Un día es lleno cuando tiene las consultas (o "sin consultas") y, del ' + fmtDay(cfgH.iniCon) + ' al ' + fmtDay(cfgH.finCon) + ', las tomas del conteo que caen dentro del horario de atención de ese día.'),
        evHoja.enCurso && h('p', { id: 'dias-llenos-hoy' }, h('strong', {}, 'Hoy: '), evHoja.enCurso.cerrado ? 'cerrado' : textoFalta(evHoja.enCurso.falta.filter((f) => !/^toma de las/.test(f)))),
        conteoAyer.exige ? h('p', { id: 'hoy-falta-conteo-ayer', class: conteoAyer.completo ? 'trend-up' : 'trend-down' }, conteoAyer.completo ? '✔ Conteo de ayer cargado' : h('span', {}, h('strong', {}, 'Cargar conteo de ayer'), ` (${fmtDay(cerrados)}): ${textoFaltaConteo(conteoAyer)} `, h('a', { href: '#/conteo' }, 'Cargarlo'))) : null,
        h('a', { class: 'btn', href: '#/puertas' }, 'Ver la puerta 1')),
      card('Respaldo', h('p', { class: ['kpi-value', ultimo == null || ultimo > avisoDias ? 'trend-down' : ''], id: 'respaldo-hace' }, ultimo == null ? 'Sin respaldo' : `Hace ${ultimo} día${ultimo === 1 ? '' : 's'}`), h('p', { class: 'muted' }, ultimo == null ? 'Todavía no descargaste ningún respaldo.' : ultimo > avisoDias ? `⚠ Pasaron más de ${avisoDias} días desde el último respaldo.` : `Último respaldo: ${fmtDate(P.ultimo_respaldo)}.`), h('a', { class: 'btn', href: '#/ajustes?tab=respaldo' }, 'Descargar respaldo completo (CSV)'))),
    bCola.nodo,
    bResultados.nodo,
    tablero(app, D, { alertas }));
}
