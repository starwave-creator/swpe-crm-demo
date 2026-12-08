// Tarjetas de la cola (ronda 6, punto 9): "Estado de la cola" (admin; el dueño lee) y "Resultados de los contactos" (admin todos; cada persona los suyos; el dueño el total).
// Los cálculos viven en lib/estado-cola.js; aquí solo se dibujan. Cada alerta lleva texto e ícono (el color nunca es el único aviso).
import { h } from '../ui/dom.js';
import { card, dataTable } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { toast, friendlyError, confirmDialog } from '../ui/modal.js';
import { fmtDate, fmtDay, weekStart, addDays } from '../lib/dates.js';
import { estadoCola, tasaRespuesta, alertaTasaRespuesta, resultadosPorSemana, diaLima } from '../lib/estado-cola.js';
import { topeDiarioDe, construirCola } from '../lib/cola.js';
import { armarFilasSocios } from '../lib/socios.js';

export const NOTA_TOPE = 'El tope diario te ayuda a no saturar a las personas y a cuidar el número de WhatsApp. Lo que no alcances hoy vuelve a la cola mañana, empezando por lo más urgente.';

/** Alertas en una lista con ícono y texto. */
const listaAlertas = (alertas) => (alertas.length
  ? h('ul', { class: 'alertas-cola', 'aria-label': 'Alertas de la cola' }, alertas.map((a) => h('li', { class: 'alerta-cola', 'data-alerta-cola': a.id }, h('span', { 'aria-hidden': 'true' }, a.icono + ' '), h('strong', {}, a.texto), a.detalle ? h('div', { class: 'muted' }, a.detalle) : null,
    a.id === 'por_vencer_urgentes' ? h('a', { href: '#/cola?tab=por_vencer&urgentes=1', class: 'btn btn-sm', 'data-ir-urgentes': '' }, 'Ir a la cola') : null)))
  : h('p', { class: 'muted' }, '✔ Sin alertas: el ritmo del equipo alcanza y no hay socios por vencer sin contactar.'));

/**
 * Tarjeta "Estado de la cola". items: la cola (construirCola); datos: lo de datos_cola (reservas, personas_activas, topes_hoy); equipo: perfiles staff activos.
 * soloLectura: el dueño la lee pero no cambia nada. Con admin y no soloLectura se puede cambiar el tope de hoy de cada persona.
 */
export function tarjetaEstadoCola(app, { items, datos, equipo = [], soloLectura = false, alCambiar }) {
  const hoy = app.hoy(), P = app.params;
  const e = estadoCola({ items, reservas: datos.reservas, hoy, params: P, personas: datos.personas_activas ?? equipo.length, candados: datos.candados || [] });
  const usados = (uid) => datos.reservas.filter((r) => r.usuario_id === uid && ['activa', 'trabajada'].includes(r.estado) && (r.modo || 'normal') === 'normal' && !r.es_seguimiento).length;
  const cambiarTope = (p) => openForm({ title: `Tope de hoy: ${p.full_name.replace(' (demo)', '')}`, intro: `Cambia el tope solo por hoy (${fmtDate(hoy)}). Mañana vuelve a ${P.tope_diario_persona ?? 20}. Queda en el historial.`,
    fields: [{ name: 'tope', label: 'Tope de hoy (contactos)', type: 'number', required: true, min: 0, max: 1000, default: topeDiarioDe({ params: P, topesHoy: datos.topes_hoy, uid: p.id }), help: 'Por ejemplo 30 para que hoy tome más.' }],
    submitLabel: 'Guardar tope de hoy', onSubmit: async (v) => { try { await app.db.rpc('fijar_tope_hoy', { p_persona: p.id, p_tope: Math.floor(Number(v.tope)), p_fecha: hoy }); toast('Guardado ✔ · tope de hoy cambiado.'); alCambiar ? alCambiar() : app.route(); } catch (err) { toast(friendlyError(err), 'error'); throw err; } } });
  const porPersona = equipo.length ? h('div', { class: 'tope-hoy' }, h('h3', {}, 'Tope de hoy por persona'),
    dataTable({ rows: equipo, pageSize: 10, dense: true, caption: 'Tope de hoy por persona', empty: { title: 'Sin personas del equipo', text: 'Cuando haya personas activas de Recepción o Comercial aparecerán aquí.' },
      columns: [
        { key: 'full_name', label: 'Persona', valor: (p) => p.full_name, render: (p) => h('div', {}, h('strong', {}, p.full_name.replace(' (demo)', '')), h('div', { class: 'muted' }, app.cargo(p.id) || '')) },
        { key: 'lleva', label: 'Lleva hoy', sortable: false, class: 'num', render: (p) => h('span', { 'data-lleva-hoy': p.id }, String(usados(p.id))) },
        { key: 'tope', label: 'Tope de hoy', sortable: false, class: 'num', render: (p) => { const t = topeDiarioDe({ params: P, topesHoy: datos.topes_hoy, uid: p.id }), cambio = (datos.topes_hoy || []).some((x) => x.persona_id === p.id); return h('span', { 'data-tope-hoy': p.id }, String(t), cambio ? h('span', { class: 'muted' }, ' (cambiado hoy)') : null); } },
        ...(!soloLectura ? [{ key: 'a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (p) => h('button', { type: 'button', class: 'btn btn-sm', 'data-cambiar-tope': p.id, onclick: () => cambiarTope(p) }, 'Cambiar tope de hoy') }] : []),
      ] })) : null;
  const nombreCorto = (n) => String(n || '').replace(' (demo)', '');
  const otrasPersonas = (id) => equipo.filter((p) => p.active !== false && p.role === 'staff' && p.id !== id);
  const hecho = (msg) => { toast(msg); alCambiar ? alCambiar() : app.route(); };
  const fallo = (err) => toast(friendlyError(err), 'error');
  const pasarUno = async (k, usuario) => { try { await app.db.rpc('reasignar_candado', { p_celular9: k.celular9, p_usuario: usuario }); hecho('Guardado ✔ · reasignado: se avisó a las dos personas.'); } catch (err) { fallo(err); } };
  const soltarUno = async (k) => {
    if (!(await confirmDialog({ title: 'Soltar el contacto', message: `${k.nombre || 'Este contacto'} (con ${nombreCorto(k.usuario) || 'alguien'}): se conservan las notas y vuelve a la cola general, sin fecha. Se le avisará a la persona. ¿Lo sueltas?`, confirmLabel: 'Sí, soltarlo' }))) return;
    try { await app.db.rpc('soltar_candado', { p_celular9: k.celular9 }); hecho('Lo soltaste: vuelve a la cola general.'); } catch (err) { fallo(err); }
  };
  const pasarTodos = (p, n) => openForm({ title: `Pasar los contactos de ${nombreCorto(p.full_name)}`, intro: `Se pasarán ${n} contacto${n === 1 ? '' : 's'} (con sus notas y su historial) a la persona que elijas. Se avisa a las dos. Queda en el historial de cambios.`,
    fields: [{ name: 'destino', label: 'Pasarlos a', type: 'select', required: true, options: otrasPersonas(p.id).map((x) => ({ value: x.id, label: nombreCorto(x.full_name) })) }], submitLabel: `Sí, pasar ${n} contacto${n === 1 ? '' : 's'}`,
    onSubmit: async (v) => { try { const movidos = await app.db.rpc('reasignar_candados_de', { p_origen: p.id, p_destino: v.destino }); hecho(`Guardado ✔ · se pasaron ${movidos} contacto${Number(movidos) === 1 ? '' : 's'}.`); } catch (err) { fallo(err); throw err; } } });
  const soltarTodos = async (p, n) => {
    if (!(await confirmDialog({ title: `Soltar los contactos de ${nombreCorto(p.full_name)}`, message: `Se soltarán ${n} contacto${n === 1 ? '' : 's'}: se conservan las notas y vuelven a la cola general, sin fecha. Se le avisa a la persona. ¿Seguro?`, danger: true, confirmLabel: `Sí, soltar ${n}` }))) return;
    try { const sueltos = await app.db.rpc('soltar_candados_de', { p_origen: p.id }); hecho(`Guardado ✔ · se soltaron ${sueltos} contacto${Number(sueltos) === 1 ? '' : 's'}.`); } catch (err) { fallo(err); }
  };
  const candadosDe = (id) => (datos.candados || []).filter((k) => k.usuario_id === id);
  const sinMov = e.sinMovimiento.length ? h('div', { class: 'sin-movimiento', 'data-sin-movimiento': '' }, h('h3', {}, 'Contactos sin movimiento'),
    h('p', { class: 'muted' }, `Los tomó una persona y llevan más de ${Number(P.dias_alerta_candado ?? 14)} días sin atenderse, o son de una persona desactivada. Nunca se sueltan solos: tú decides.`),
    dataTable({ rows: e.sinMovimiento, pageSize: 8, dense: true, caption: 'Contactos sin movimiento', filaId: (k) => k.celular9, empty: { title: 'Sin contactos parados', text: 'Todo lo que se tomó tuvo movimiento.' },
      columns: [
        { key: 'nombre', label: 'Contacto', valor: (k) => k.nombre || '', render: (k) => h('div', {}, h('strong', {}, k.nombre || 'Sin nombre'), h('div', { class: 'muted' }, k.celular9)) },
        { key: 'usuario', label: 'Lo tiene', valor: (k) => k.usuario || '', render: (k) => h('div', {}, nombreCorto(k.usuario) || 'Alguien', k.motivo === 'persona_desactivada' ? h('div', { class: 'muted' }, '⚠ Persona desactivada') : null) },
        { key: 'dias', label: 'Sin movimiento', valor: (k) => k.dias, tipo: 'numero', render: (k) => h('span', { 'data-dias-sin-movimiento': k.celular9 }, `desde el ${fmtDate(diaLima(k.ultima_actividad))} (${k.dias} días)`) },
        ...(!soloLectura ? [{ key: 'a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (k) => h('div', { class: 'btn-row' },
          h('select', { class: 'sel-sm', 'aria-label': 'Reasignar a…', 'data-reasignar-sin-mov': k.celular9, onchange: (ev) => { if (ev.target.value) pasarUno(k, ev.target.value); } }, h('option', { value: '' }, 'Reasignar a…'), otrasPersonas(k.usuario_id).map((x) => h('option', { value: x.id }, nombreCorto(x.full_name)))),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-soltar-sin-mov': k.celular9, onclick: () => soltarUno(k) }, 'Soltar')) }] : []),
      ] })) : null;
  const tomadosPorPersona = !soloLectura && (datos.candados || []).length ? h('div', { class: 'tomados-persona', 'data-tomados-persona': '' }, h('h3', {}, 'Contactos tomados por persona'),
    h('p', { class: 'muted' }, 'Si una persona falta varios días, pasa todos sus contactos a otra persona o suéltalos. Antes de confirmar se te dice cuántos son.'),
    dataTable({ rows: (app.perfiles || equipo).filter((p) => p.role === 'staff' && candadosDe(p.id).length), pageSize: 10, dense: true, caption: 'Contactos tomados por persona', empty: { title: 'Nadie tiene contactos tomados', text: 'Aparecen cuando alguien toma un contacto.' },
      columns: [
        { key: 'full_name', label: 'Persona', valor: (p) => p.full_name, render: (p) => h('div', {}, h('strong', {}, nombreCorto(p.full_name)), p.active === false ? h('div', { class: 'muted' }, '⚠ Desactivada') : null) },
        { key: 'n', label: 'Contactos tomados', sortable: false, class: 'num', render: (p) => h('span', { 'data-tomados-de': p.id }, String(candadosDe(p.id).length)) },
        { key: 'a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (p) => { const n = candadosDe(p.id).length; return h('div', { class: 'btn-row' }, otrasPersonas(p.id).length ? h('button', { type: 'button', class: 'btn btn-sm', 'data-pasar-todos': p.id, onclick: () => pasarTodos(p, n) }, 'Pasar todos a otra persona') : null, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-soltar-todos': p.id, onclick: () => soltarTodos(p, n) }, 'Soltar todos')); } },
      ] })) : null;
  const pausa = e.enPausa.length ? h('details', { class: 'cola-pausa', 'data-en-pausa': '' }, h('summary', {}, `⏸ En pausa (${e.enPausa.length}): 3 intentos sin respuesta en 7 días`),
    h('ul', {}, e.enPausa.slice(0, 15).map((i) => h('li', {}, `${i.nombre} · vuelve a la cola el ${fmtDate(i.pausaHasta)}`)), e.enPausa.length > 15 ? h('li', { class: 'muted' }, `y ${e.enPausa.length - 15} más (pestaña "En pausa" de la cola)`) : null)) : null;
  return card('Estado de la cola',
    h('div', { id: 'estado-cola' },
      h('div', { class: 'kpi-grid' },
        h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Personas en cola'), h('div', { class: 'kpi-value', id: 'cola-total' }, String(e.total))),
        h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Ritmo del equipo por día'), h('div', { class: 'kpi-value', id: 'cola-ritmo' }, String(e.ritmo)), h('div', { class: 'kpi-meta' }, `${e.topeDiario} × ${e.personas} persona(s)`)),
        h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Días para vaciarla'), h('div', { class: 'kpi-value', id: 'cola-dias-vaciar' }, e.diasParaVaciar == null ? '—' : String(e.diasParaVaciar)), h('div', { class: 'kpi-meta' }, `Límite de alerta: ${P.alerta_dias_cola ?? 10} días`)),
        h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Entran por día'), h('div', { class: 'kpi-value', id: 'cola-entran' }, String(e.entranPorDia)), h('div', { class: 'kpi-meta' }, 'Promedio de los últimos 7 días'))),
      listaAlertas(e.alertas),
      h('ul', { class: 'cola-etiquetas', 'aria-label': 'Personas en cola por etiqueta' }, e.porEtiqueta.map((x) => h('li', { 'data-etq-cola': x.clave }, h('span', { 'aria-hidden': 'true' }, x.icono + ' '), `${x.texto}: `, h('strong', {}, String(x.n))))),
      sinMov, tomadosPorPersona, pausa, porPersona));
}

/** Resultados ya calculados por día (RPC resultados_contactos) de las últimas 4 semanas. persona: solo admin. */
export async function cargarResultados(app, { persona = null } = {}) {
  const hoy = app.hoy();
  return app.db.rpc('resultados_contactos', { p_desde: addDays(hoy, -27), p_hasta: hoy, p_persona: persona });
}
/**
 * Tarjeta "Resultados de los contactos": por día (últimos 7 días) y por semana, con la tasa de respuesta y su alerta.
 * titulo distingue lo propio ("Mis resultados"), lo del equipo (admin) y el total (dueño).
 */
export function tarjetaResultados(app, filas, { titulo = 'Resultados de los contactos', ayuda } = {}) {
  const hoy = app.hoy(), P = app.params;
  const tr = tasaRespuesta(filas, hoy), alerta = alertaTasaRespuesta(tr, P);
  const ult7 = filas.filter((f) => f.fecha >= addDays(hoy, -6) && f.fecha <= hoy).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const semanas = resultadosPorSemana(filas, weekStart).reverse();
  const cols = (primera) => [primera, ...[['hechos', 'Hechos'], ['seguimientos', 'Seguimientos'], ['contestaron', 'Contestaron'], ['agendaron', 'Agendaron visita'], ['vinieron', 'Vinieron'], ['se_inscribieron', 'Se inscribieron']].map(([k, l]) => ({ key: k, label: l, sortable: false, class: 'num', render: (r) => String(r[k]) }))];
  return card(titulo, h('div', { id: 'resultados-contactos' },
    ayuda ? h('p', { class: 'muted' }, ayuda) : null,
    h('div', { class: 'kpi-grid' },
      h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Tasa de respuesta (7 días)'), h('div', { class: 'kpi-value', id: 'tasa-respuesta' }, tr.tasa == null ? '—' : tr.tasa + ' %'), h('div', { class: 'kpi-meta' }, `Contestaron ${tr.contestaron} de ${tr.contactos} contactos hechos`)),
      h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Agendaron visita (7 días)'), h('div', { class: 'kpi-value' }, String(tr.agendaron))),
      h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Vinieron (7 días)'), h('div', { class: 'kpi-value' }, String(tr.vinieron))),
      h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, 'Se inscribieron (7 días)'), h('div', { class: 'kpi-value' }, String(tr.se_inscribieron)))),
    alerta ? h('p', { class: 'alerta-cola', role: 'alert', 'data-alerta-cola': alerta.id }, h('span', { 'aria-hidden': 'true' }, alerta.icono + ' '), h('strong', {}, alerta.texto), h('span', { class: 'muted' }, ' · ' + alerta.detalle)) : null,
    h('h3', {}, 'Por día'),
    dataTable({ rows: ult7, pageSize: 7, dense: true, caption: 'Resultados por día', codigo: (r) => r.fecha, empty: { title: 'Todavía no hay contactos registrados', text: 'Cuando se registre el resultado de un contacto aparecerá aquí.', example: 'Lunes: 12 contactos, 4 contestaron, 2 agendaron visita' }, columns: cols({ key: 'fecha', label: 'Día', sortable: false, render: (r) => fmtDay(r.fecha) }) }),
    h('h3', {}, 'Por semana'),
    dataTable({ rows: semanas, pageSize: 6, dense: true, caption: 'Resultados por semana', codigo: (r) => r.semana, empty: { title: 'Sin semanas con contactos', text: 'Aparecerán cuando haya resultados registrados.' }, columns: cols({ key: 'semana', label: 'Semana del', sortable: false, render: (r) => fmtDay(r.semana) }) }),
    h('p', { class: 'muted' }, 'Hechos = la primera vez que contactas a alguien. Seguimientos = cuando vuelves a contactar a la misma persona otro día (aparte, no suma a Hechos). Contestaron = cualquier resultado que no sea "No contestó" ni "Número equivocado". Vinieron = quien vino (resultado "Vino" o una visita registrada en los 14 días siguientes), sin contar dos veces a la misma persona. Se inscribieron = solo una inscripción o renovación aprobada en los 14 días siguientes. Lo importado no cuenta.')));
}

/** Carga lo necesario para pintar "Estado de la cola" (el administrador y el dueño, que solo lee): la cola armada con lo de datos_cola. */
export async function cargarEstadoCola(app) {
  const hoy = app.hoy(), P = app.params;
  const [datos, miembros, membresias, catalogos] = await Promise.all([app.db.rpc('datos_cola', { p_hoy: hoy }), app.db.list('members'), app.db.rpc('membresias_publicas').catch(() => []), app.db.list('catalogs')]);
  const filasSocios = armarFilasSocios(miembros, membresias, [], hoy, Number(P.dias_por_vencer ?? 10));
  const items = construirCola({ hoy, params: P, catalogo: catalogos, filasSocios, prospectos: datos.prospectos, pases: datos.pases, leads: datos.leads, resultados: datos.resultados, reservas: datos.reservas, noContactar: datos.no_contactar, cierres: datos.cierres || [], candados: datos.candados || [], uid: null });
  return { datos, items };
}
