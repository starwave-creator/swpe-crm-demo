// Cerrar semana (admin): ventana con los seis indicadores y su semáforo, el número de videos, la lista de faltantes y el botón "Cerrar semana" (siempre activo desde el domingo).
// También: la tarjeta del panel, el aviso persistente y la lista de hojas cerradas (el dueño las lee). Los cálculos viven en lib/cierre-semana.js.
import { avisoPersistente } from '../ui/aviso.js';
import { h } from '../ui/dom.js';
import { card, dataTable, badge, semBadge } from '../ui/table.js';
import { openModal, toast, friendlyError, confirmDialog } from '../ui/modal.js';
import { openForm } from '../ui/form.js';
import { loadTables } from '../data/index.js';
import { fmtDate, fmtDay, fmtDateTimeFull, addDays } from '../lib/dates.js';
import { fmtInt } from '../lib/money.js';
import { configHoja } from '../lib/hoja.js';
import { SEMAFORO_ICONO } from '../lib/calc.js';
import { indicadoresDeSemana, faltantesDeSemana, advertenciaCierre, semanasPorCerrar, peorSemaforo, puedeCerrarSemana, domingoDe } from '../lib/cierre-semana.js';
import { TABLAS_OPERATIVAS } from './formularios.js';

export const domingosDelPlan = (tasks) => (tasks || []).filter((t) => t.calculo === 'cierre_semana' && t.fecha_limite).map((t) => t.fecha_limite).sort();

/** Datos necesarios para calcular una semana (frescos). D: el resultado de cargarDatosTablero. */
async function datosCierre(app, D) {
  const pend = await loadTables(app.db, Object.fromEntries(TABLAS_OPERATIVAS.filter((t) => t !== 'headcount_counts').map((t) => [t, { eq: { estado: 'pendiente' } }])));
  const extra = await loadTables(app.db, { evidence_files: {}, week_closings: {}, headcount_counts: {} });
  const pendientes = Object.entries(pend).flatMap(([t, rows]) => rows.map((r) => ({ _t: t, fecha: r.fecha || (r.creado_en ? String(r.creado_en).slice(0, 10) : null) })));
  return { ...D, fotosC: extra.evidence_files.filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado'), cierres: extra.week_closings, conteosC: extra.headcount_counts.filter((c) => c.estado === 'aprobado'), pendientes };
}
export function calcularSemana(app, X, semana, videos) {
  const P = app.params, um = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const videosSemana = videos != null && videos !== '' ? Number(videos) : null;
  const inds = indicadoresDeSemana({ K: X.k, semana, waves: X.waves, metasEquipo: X.team_weekly_goals, params: P, videos: videosSemana, umbral: um });
  const faltantes = faltantesDeSemana({ semana, hoy: app.hoy(), cfg: configHoja(P), prospectos: X.prospects, conteos: X.conteosC, fotos: X.fotosC, pendientes: X.pendientes, videosAnotados: videosSemana, tareas: X.tasks, entregables: X.deliverables });
  return { inds, faltantes };
}
const tablaIndicadores = (inds) => h('div', { class: 'table-scroll' }, h('table', { class: 'table dense', id: 'cs-indicadores' }, h('thead', {}, h('tr', {}, ['Indicador', 'Valor', 'Meta', 'Semáforo'].map((c) => h('th', { scope: 'col' }, c)))),
  h('tbody', {}, inds.map((i) => h('tr', { 'data-indicador': i.clave }, h('th', { scope: 'row' }, i.nombre), h('td', {}, fmtInt(i.valor)), h('td', {}, i.meta == null ? h('span', { class: 'muted' }, 'sin meta') : fmtInt(i.meta)),
    h('td', {}, i.semaforo ? semBadge(i.semaforo) : badge('Sin meta', 'neutral')))))));

/** Ventana "Cerrar semana". semanaInicial: lunes (opcional). onDone: se llama al cerrar. */
export async function abrirCierreSemana({ app, semanaInicial, onDone }) {
  const D = await (await import('./tablero.js')).cargarDatosTablero(app);
  const X = await datosCierre(app, D);
  const hoy = app.hoy(), domingos = domingosDelPlan(D.tasks);
  const porCerrar = semanasPorCerrar({ hoy, domingos, cierres: X.cierres });
  if (!porCerrar.length) { openModal({ title: 'Cerrar semana', size: 'sm', content: h('p', {}, domingos.find((d) => d > hoy) ? `Todavía no hay una semana para cerrar: la próxima se puede cerrar el domingo ${fmtDate(domingos.find((d) => d > hoy))}.` : 'No hay semanas pendientes de cerrar.'), actions: [{ label: 'Entendido', variant: 'primary' }] }); return null; }
  let semana = porCerrar.includes(semanaInicial) ? semanaInicial : porCerrar[porCerrar.length - 1];
  const sel = h('select', { id: 'cs-semana', 'aria-label': 'Semana a cerrar' }, porCerrar.map((w) => h('option', { value: w, selected: w === semana }, `Semana del ${fmtDay(w)} al ${fmtDay(domingoDe(w))}`)));
  const videos = h('input', { type: 'number', min: 0, step: 1, id: 'cs-videos', inputmode: 'numeric' });
  const notas = h('textarea', { id: 'cs-notas', rows: 2, maxlength: 400 });
  const cuerpo = h('div', { id: 'cs-cuerpo' });
  const estadoTxt = h('p', { id: 'cs-estado', role: 'status' });
  const videosPlan = (w) => X.k.filter((k) => k.fecha >= w && k.fecha <= addDays(w, 6)).reduce((a, k) => a + Number(k.videos || 0), 0);
  let calc;
  const pintar = () => {
    calc = calcularSemana(app, X, semana, videos.value);
    cuerpo.replaceChildren(h('p', { class: 'muted' }, `Se cuenta solo lo APROBADO y no importado, frente a la meta de la ola vigente. Cierra el domingo ${fmtDate(domingoDe(semana))} o cualquier día después: el cierre siempre se puede hacer.`), tablaIndicadores(calc.inds),
      h('div', { class: 'detalle-comentarios' }, h('h3', {}, calc.faltantes.length ? '⚠ Lo que faltó (la hoja quedará "Incompleta")' : '✔ No falta nada'), calc.faltantes.length ? h('ul', { id: 'cs-faltantes' }, calc.faltantes.map((f) => h('li', {}, f))) : h('p', { class: 'muted', id: 'cs-faltantes' }, 'La hoja quedará completa.')));
    estadoTxt.textContent = calc.faltantes.length ? 'Se puede cerrar igual: nada bloquea el cierre.' : '';
  };
  sel.addEventListener('change', () => { semana = sel.value; videos.value = videosPlan(semana) || ''; pintar(); });
  videos.addEventListener('input', pintar);
  videos.value = videosPlan(semana) || '';
  pintar();
  return openModal({ title: 'Cerrar semana', size: 'lg', content: h('div', { class: 'cs-form' },
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'cs-semana' }, 'Semana'), sel), h('div', { class: 'field' }, h('label', { for: 'cs-videos' }, 'Videos publicados esta semana'), videos, h('small', { class: 'help' }, 'Lo anotas tú al cerrar (3 o más es verde, 2 amarillo, 1 o ninguno rojo).'))),
    cuerpo, h('div', { class: 'field' }, h('label', { for: 'cs-notas' }, 'Notas'), notas), estadoTxt),
  actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Cerrar semana', variant: 'primary', onClick: async (close) => {
    try {
      calc = calcularSemana(app, X, semana, videos.value);
      await app.db.rpc('cerrar_semana', { p_semana: semana, p_datos: { indicadores: calc.inds, faltantes: calc.faltantes, videos: videos.value === '' ? '' : String(videos.value), notas: notas.value.trim() || '' } });
      toast(calc.faltantes.length ? 'Guardado ✔ · semana cerrada como incompleta (con la lista de lo que faltó).' : 'Guardado ✔ · semana cerrada.'); close(); onDone && onDone();
    } catch (e) { toast(friendlyError(e), 'error'); }
  } }] });
}

/** Tarjeta del panel: aviso persistente + botón. Devuelve { aviso, tarjeta } (nodos) para ponerlos donde convenga. */
export function tarjetaCierre({ app, D, cierres, hoy }) {
  const domingos = domingosDelPlan(D.tasks);
  const adv = advertenciaCierre({ hoy, domingos, cierres });
  const porCerrar = semanasPorCerrar({ hoy, domingos, cierres });
  const proxima = domingos.find((d) => d > hoy);
  const abrir = () => abrirCierreSemana({ app, onDone: () => app.route() });
  const aviso = (id = 'aviso-cierre') => (adv ? avisoPersistente({ id, nivel: adv.vencida ? 'rojo' : 'amarillo', titulo: adv.texto, datos: { 'data-aviso-cierre': adv.vencida ? 'vencida' : 'hoy' },
    cuerpo: h('p', {}, 'Cierra la hoja de los seis indicadores de la semana del ', fmtDate(adv.semana), '. Aunque falten datos se puede cerrar: queda marcada como incompleta. Este aviso no se apaga hasta que la cierres.'),
    botones: [h('button', { type: 'button', class: 'btn btn-primary', 'data-cerrar-semana': '', onclick: abrir }, 'Cerrar semana')] }) : null);   // ronda 7: mismo componente que el aviso del tope de contactos
  const tarjeta = card('Cierre de semana', h('p', { class: 'muted' }, porCerrar.length ? `${porCerrar.length} semana${porCerrar.length > 1 ? 's' : ''} lista${porCerrar.length > 1 ? 's' : ''} para cerrar.` : proxima ? `La próxima se puede cerrar el domingo ${fmtDate(proxima)}.` : 'No hay más semanas por cerrar.'),
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-cerrar-semana', 'data-cerrar-semana': '', disabled: !porCerrar.length, title: porCerrar.length ? 'Cerrar la hoja de los seis indicadores' : 'Se activa desde el domingo', onclick: abrir }, 'Cerrar semana'), h('a', { class: 'btn', href: '#/kpis?tab=cerradas' }, 'Ver hojas cerradas')));
  return { aviso, tarjeta, adv };
}

/** Lista de hojas cerradas (admin y dueño). El admin además reabre. */
export function hojasCerradas({ app, cierres }) {
  const admin = app.isAdmin();
  const rows = cierres.slice().sort((a, b) => (a.semana_inicio < b.semana_inicio ? 1 : -1));
  const ver = (c) => openModal({ title: `Semana del ${fmtDate(c.semana_inicio)} al ${fmtDate(c.semana_fin)}`, size: 'lg', content: h('div', { class: 'detalle' },
    h('p', { 'data-hoja-estado': c.estado }, c.estado === 'reabierta' ? badge('↺ Reabierta (el nuevo cierre la reemplaza)', 'amarillo') : c.incompleta ? badge('⚠ Incompleta', 'amarillo') : badge('✔ Completa', 'verde'), ' · Cerrada por ', app.persona(c.cerrada_por) || '—', ' el ', fmtDateTimeFull(c.cerrada_en)),
    tablaIndicadores(c.indicadores || []), c.videos != null ? h('p', {}, 'Videos publicados: ', h('strong', {}, String(c.videos))) : null,
    c.incompleta ? h('div', { class: 'detalle-comentarios' }, h('h3', {}, 'Lo que faltó'), h('ul', {}, (c.faltantes || []).map((f) => h('li', {}, f)))) : null, c.notas ? h('p', {}, 'Notas: ', c.notas) : null,
    (c.historial || []).length ? h('div', {}, h('h3', {}, 'Historial'), h('ul', {}, c.historial.map((x) => h('li', {}, `${x.accion === 'reabierta' ? 'Reabierta' : x.accion} el ${fmtDateTimeFull(x.en)} por ${app.persona(x.por) || '—'}${x.motivo ? ': ' + x.motivo : ''}`)))) : null), actions: [{ label: 'Cerrar', variant: 'primary' }] });
  const reabrir = (c) => openForm({ title: 'Reabrir la semana', intro: `Semana del ${fmtDate(c.semana_inicio)}. Queda constancia y el nuevo cierre reemplaza la hoja (la anterior se conserva en el historial).`, fields: [{ name: 'motivo', label: 'Motivo', type: 'text', required: true, maxlength: 200 }], submitLabel: 'Reabrir',
    onSubmit: async (v) => { await app.db.rpc('reabrir_semana', { p_semana: c.semana_inicio, p_motivo: v.motivo }); toast('Guardado ✔ · semana reabierta.'); app.route(); } });
  return dataTable({ rows: rows.map((c) => ({ ...c, id: c.id })), pageSize: 15, caption: 'Hojas de cierre de semana', codigo: (c) => c.semana_inicio,
    empty: { title: 'Todavía no hay hojas cerradas', text: 'Cada domingo el administrador cierra la hoja de los seis indicadores de la semana.', example: 'Semana del 16/03 al 22/03 · Incompleta' },
    columns: [
      { key: 'semana_inicio', label: 'Semana', tipo: 'fecha', class: 'nowrap', valor: (c) => c.semana_inicio, render: (c) => `${fmtDay(c.semana_inicio)} al ${fmtDay(c.semana_fin)}` },
      { key: 'estado', label: 'Hoja', class: 'col-estado', valor: (c) => (c.estado === 'reabierta' ? 'Reabierta' : c.incompleta ? 'Incompleta' : 'Completa'), render: (c) => h('span', { 'data-hoja': c.semana_inicio }, c.estado === 'reabierta' ? badge('↺ Reabierta', 'amarillo') : c.incompleta ? badge('⚠ Incompleta', 'amarillo') : badge('✔ Completa', 'verde')) },
      { key: 'sem', label: 'Semáforo', sortable: false, render: (c) => { const p = peorSemaforo(c.indicadores || []); return p ? semBadge(p) : badge('Sin meta', 'neutral'); } },
      { key: 'faltantes', label: 'Faltantes', sortable: false, render: (c) => (c.incompleta ? `${(c.faltantes || []).length}` : '—') },
      { key: 'cerrada_por', label: 'Cerrada por', valor: (c) => app.persona(c.cerrada_por), render: (c) => h('div', {}, app.persona(c.cerrada_por) || '—', h('div', { class: 'muted' }, fmtDateTimeFull(c.cerrada_en))) },
      { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (c) => h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-hoja': c.semana_inicio, onclick: () => ver(c) }, 'Ver hoja'), admin && c.estado === 'cerrada' ? h('button', { type: 'button', class: 'btn btn-sm', 'data-reabrir-semana': c.semana_inicio, onclick: () => reabrir(c) }, 'Reabrir') : null) },
    ] });
}
