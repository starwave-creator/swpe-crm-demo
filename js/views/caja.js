// Flujo de caja (solo administrador y dueño). Los INGRESOS salen de lo cobrado en las membresías aprobadas (nada se escribe dos veces);
// la tabla cash_entries guarda solo lo que carga el administrador: egresos y otros ingresos.
// El equipo no ve esta pantalla: solo ve los totales de hoy en su "Resumen del día".
import { h, downloadText } from '../ui/dom.js';
import { pageHeader, card, tabs, dataTable, badge } from '../ui/table.js';
import { chartCard, palette, lineStyle, baseOptions, moneyTick } from '../charts/chart.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { cajaSemanal, cajaTotales } from '../lib/metrics.js';
import { AYUDA_OTRO_MEDIO } from '../lib/socios.js';
import { comisionTarjetaPct } from '../lib/parametros-negocio.js';
import { sum, groupBy } from '../lib/calc.js';
import { etiquetaOferta } from '../lib/ofertas.js';
import { toCSV } from '../lib/csv.js';
import { fmtSoles } from '../lib/money.js';
import { fmtDate, fmtDay, fmtDateTime, inRange, weekStart, fmtMonthYear } from '../lib/dates.js';
import { ETIQUETA_CIERRE } from '../lib/caja-personal.js';
import { cargarDatosTablero } from './tablero.js';

const MEDIOS = { efectivo: 'Efectivo', yape: 'Yape', plin: 'Plin', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
export default async function caja(app, q) {
  const D = await cargarDatosTablero(app);
  const personaQ = app.isAdmin() ? q.persona || '' : '';                    // Ronda 5: el admin filtra el flujo por persona (quién registró el cobro)
  const C = D.cash.filter((c) => !personaQ || c.persona === personaQ).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));   // movimientos aprobados: cobros de membresías + cargas del admin
  const P = app.params, desde = q.desde || P.fecha_inicio_plan || '2026-01-01', hasta = q.hasta || P.fecha_fin_plan || '2026-12-31';
  const vista = q.vista || 'semana';
  const admin = app.isAdmin();
  const go = (patch) => { const p = new URLSearchParams({ vista, desde, hasta, ...(personaQ ? { persona: personaQ } : {}), ...(q.dia ? { dia: q.dia } : {}), ...patch }); location.hash = '#/caja?' + p; };
  const R = C.filter((c) => inRange(c.fecha, desde, hasta));
  const tot = cajaTotales(C, desde, hasta);
  const [c1, , c3, , c5] = palette();
  const grupos = () => {
    const key = vista === 'dia' ? (c) => c.fecha : vista === 'mes' ? (c) => c.fecha.slice(0, 7) : (c) => weekStart(c.fecha);
    const label = (k) => (vista === 'dia' ? fmtDate(k) : vista === 'mes' ? fmtMonthYear(k + '-01') : 'Semana del ' + fmtDay(k));
    return [...groupBy(R, key)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, rows]) => { const i = sum(rows.filter((r) => r.tipo === 'ingreso'), (r) => r.monto), e = sum(rows.filter((r) => r.tipo === 'egreso'), (r) => r.monto); return { periodo: label(k), ingresos: i, egresos: e, neto: i - e, matricula: sum(rows.filter((r) => r.tipo === 'ingreso'), (r) => r.matricula || 0) }; });
  };
  const porMedio = Object.entries(MEDIOS).map(([k, l]) => ({ medio: l, ingresos: sum(R.filter((r) => r.medio === k && r.tipo === 'ingreso'), (r) => r.monto), egresos: sum(R.filter((r) => r.medio === k && r.tipo === 'egreso'), (r) => r.monto) })).filter((r) => r.ingresos || r.egresos);
  const porOferta = D.offers.map((o) => ({ oferta: etiquetaOferta(D.offers, o), ingresos: sum(R.filter((r) => r.offer_id === o.id && r.tipo === 'ingreso'), (r) => r.monto) })).filter((r) => r.ingresos);
  const sinOferta = sum(R.filter((r) => !r.offer_id && r.tipo === 'ingreso'), (r) => r.monto);
  const semanas = cajaSemanal(C, desde, hasta);
  const money = (k) => (r) => fmtSoles(r[k], 2);
  const campos = [
    { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: app.hoy() },
    { name: 'tipo', label: 'Es un', type: 'select', required: true, default: 'egreso', options: [{ value: 'egreso', label: 'Egreso (sale dinero)' }, { value: 'ingreso', label: 'Otro ingreso (entra dinero que no es una membresía)' }] },
    { name: 'concepto', label: 'Concepto', type: 'text', required: true, maxlength: 120, full: true, placeholder: 'Ejemplo: Impresión de volantes' },
    { name: 'monto', label: 'Monto', type: 'money', required: true, min: 0.01 },
    { name: 'medio', label: 'Medio de pago', type: 'select', required: true, default: 'efectivo', options: Object.entries(MEDIOS).map(([value, label]) => ({ value, label })), help: ' ', onChange: (v, c) => c.setHelp('medio', v === 'otro' ? AYUDA_OTRO_MEDIO : '') },
    { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
  ];
  const guardar = (row) => openForm({ title: row ? 'Editar movimiento' : 'Anotar egreso u otro ingreso', intro: 'Los cobros de socios NO se anotan aquí: se leen solos de las membresías aprobadas.', fields: campos, values: row || {},
    onSubmit: async (v) => { if (row) await app.db.update('cash_entries', row.id, v); else await app.db.insert('cash_entries', v); toast('Guardado ✔'); app.route(); } });
  const borrar = async (r) => { if (!(await confirmDialog({ title: 'Borrar movimiento', message: `¿Borrar "${r.concepto}"? Queda en el historial.`, danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove('cash_entries', r.id); toast('Guardado ✔ · borrado.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  // ---- Ronda 5: la caja de CADA persona en un día, con el total del equipo y las diferencias (solo admin)
  const dia = q.dia || app.hoy();
  const equipoCaja = admin ? await app.db.rpc('caja_equipo', { p_fecha: dia }) : null;
  const personasEquipo = app.perfiles.filter((p) => ['staff', 'admin'].includes(p.role) && p.active);
  const reabrir = (x) => openForm({ title: 'Reabrir la caja', intro: `${x.nombre} · ${fmtDate(x.fecha)}. Queda constancia en el historial (quién, cuándo y por qué).`, fields: [{ name: 'motivo', label: 'Motivo', type: 'text', required: true, maxlength: 200 }], submitLabel: 'Reabrir',
    onSubmit: async (v) => { await app.db.rpc('reabrir_caja', { p_persona: x.persona_id, p_fecha: x.fecha, p_motivo: v.motivo }); toast('Guardado ✔ · caja reabierta.'); app.route(); } });
  const cierreTxt = (x) => { const c = x.cierre; if (!c) return h('span', { class: 'muted' }, '○ Abierta'); if (c.estado === 'reabierta') return badge('↺ Reabierta', 'amarillo'); return c.tipo === 'automatico' ? badge('⚙ ' + ETIQUETA_CIERRE.automatico, 'amarillo') : badge('✔ Cerrada · ' + fmtDateTime(c.cerrada_en), 'verde'); };
  const cajasPersonas = admin ? card('Caja de cada persona del equipo', h('p', { class: 'muted' }, 'El cierre de caja es personal: cada una ve y cierra solo la suya. Aquí ves todas, el total del equipo y las diferencias (efectivo contado − efectivo registrado).'),
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'caja-dia' }, 'Día'), h('input', { id: 'caja-dia', type: 'date', value: dia, onchange: (e) => go({ dia: e.target.value || dia }) }))),
    dataTable({ rows: equipoCaja.personas.map((x) => ({ ...x, id: x.persona_id })), pageSize: 20, dense: true, caption: 'Caja por persona', empty: { title: 'Nadie registró cobros ese día', text: 'Cuando alguien cobre una membresía o un pase de día aparecerá aquí con su caja.' }, columns: [
      { key: 'nombre', label: 'Persona', class: 'col-nombre', render: (x) => h('div', {}, h('strong', {}, x.nombre), h('div', { class: 'muted' }, x.cargo || '')) },
      { key: 'cobros', label: 'Cobros', class: 'right', tipo: 'numero' },
      { key: 'efectivo_registrado', label: 'Efectivo registrado', tipo: 'numero', render: (x) => fmtSoles(x.efectivo_registrado, 2), class: 'right' },
      { key: 'contado', label: 'Efectivo contado', sortable: false, class: 'right', render: (x) => (x.cierre?.efectivo_contado != null ? fmtSoles(x.cierre.efectivo_contado, 2) : '—') },
      { key: 'dif', label: 'Diferencia', sortable: false, class: 'right', render: (x) => (x.cierre?.diferencia != null ? h('strong', { class: Number(x.cierre.diferencia) === 0 ? 'trend-up' : 'trend-down', 'data-diferencia': x.cierre.diferencia }, (Number(x.cierre.diferencia) > 0 ? '+' : '') + fmtSoles(x.cierre.diferencia, 2), Number(x.cierre.diferencia) === 0 ? ' ✔' : ' ⚠') : '—') },
      { key: 'otros', label: 'Otros medios (informativo)', sortable: false, render: (x) => ((x.por_medio || []).filter((m) => m.medio !== 'efectivo').map((m) => `${MEDIOS[m.medio]}: ${fmtSoles(m.total, 2)}`).join(' · ') || '—') },
      { key: 'pases', label: 'Pases de día (línea aparte)', sortable: false, render: (x) => `${x.pases?.n || 0} · ${fmtSoles(x.pases?.total || 0, 2)}` },
      { key: 'cierre', label: 'Cierre', sortable: false, class: 'col-estado', render: (x) => h('span', { 'data-cierre': x.cierre?.tipo || 'abierta' }, cierreTxt(x), x.cierre?.nota ? h('div', { class: 'muted' }, x.cierre.nota) : null) },
      { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (x) => (x.cierre?.estado === 'cerrada' ? h('button', { type: 'button', class: 'btn btn-sm', 'data-reabrir': x.persona_id, onclick: () => reabrir(x) }, 'Reabrir') : '') },
    ] }),
    h('div', { class: 'stat-row', id: 'caja-equipo-total' }, h('strong', {}, 'Total del equipo'), h('strong', {}, fmtSoles(equipoCaja.total, 2))),
    h('div', { class: 'stat-row' }, h('span', {}, 'Efectivo registrado del equipo'), h('strong', {}, fmtSoles(equipoCaja.efectivo_registrado, 2))),
    h('div', { class: 'stat-row', id: 'caja-equipo-dif' }, h('span', {}, 'Diferencia del día (cierres manuales)'), h('strong', { class: Number(equipoCaja.diferencia_total) === 0 ? 'trend-up' : 'trend-down' }, fmtSoles(equipoCaja.diferencia_total, 2))),
    equipoCaja.automaticos ? h('p', { class: 'aviso-frio', role: 'status' }, `⚙ ${equipoCaja.automaticos} caja(s) se cerraron solas a las 00:00: nadie contó el efectivo.`) : null) : null;
  const csv = () => downloadText('caja-crm-demo.csv', toCSV(R, [{ key: 'fecha', label: 'fecha' }, { key: 'tipo', label: 'tipo' }, { key: 'concepto', label: 'concepto' }, { key: 'monto', label: 'monto' }, { key: 'medio', label: 'medio' }, { key: 'origen', label: 'origen' }]), 'text/csv;charset=utf-8');
  return h('div', {},
    pageHeader('Flujo de caja', { actions: [admin && h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guardar(null) }, '+ Anotar egreso u otro ingreso'), h('button', { type: 'button', class: 'btn', onclick: csv }, 'Exportar CSV')],
      help: 'Aquí se ve el dinero que entra (ingresos) y el que sale (egresos), solo con movimientos APROBADOS. Los ingresos salen solos de lo cobrado en las membresías que el administrador aprobó; el administrador anota aquí los egresos y otros ingresos. Puedes ver por día, semana o mes, por medio de pago y por oferta.' }),
    cajasPersonas,
    h('div', { class: 'filters' }, admin && h('div', { class: 'field' }, h('label', { for: 'caja-persona' }, 'Persona'), h('select', { id: 'caja-persona', onchange: (e) => { const p = new URLSearchParams({ vista, desde, hasta, ...(q.dia ? { dia: q.dia } : {}), ...(e.target.value ? { persona: e.target.value } : {}) }); location.hash = '#/caja?' + p; } }, h('option', { value: '' }, 'Todas las personas'), personasEquipo.map((p) => h('option', { value: p.id, selected: p.id === personaQ }, p.full_name.replace(' (demo)', ''))))), h('div', { class: 'field' }, h('label', { for: 'cd' }, 'Desde'), h('input', { id: 'cd', type: 'date', value: desde, onchange: (e) => go({ desde: e.target.value || desde }) })), h('div', { class: 'field' }, h('label', { for: 'ch' }, 'Hasta'), h('input', { id: 'ch', type: 'date', value: hasta, onchange: (e) => go({ hasta: e.target.value || hasta }) }))),
    h('div', { class: 'kpi-grid' }, [['Ingresos', tot.ingresos, 'verde'], ['Egresos', tot.egresos, 'amarillo'], ['Neto', tot.neto, tot.neto >= 0 ? 'verde' : 'rojo']].map(([l, v, s]) => h('div', { class: ['kpi', 'sem-' + s] }, h('div', { class: 'kpi-label' }, l), h('div', { class: 'kpi-value' }, fmtSoles(v, 2)), l === 'Ingresos' ? h('div', { class: 'muted', id: 'caja-de-lo-cual-matricula' }, `de lo cual matrícula: ${fmtSoles(tot.matricula || 0, 2)}`) : null))),
    chartCard({ title: 'Ingresos, egresos y neto por semana', aria: 'Caja por semana', config: { type: 'bar', data: { labels: semanas.map((s) => 'Sem. ' + s.label), datasets: [{ label: 'Ingresos', data: semanas.map((s) => s.ingresos), backgroundColor: c3 }, { label: 'Egresos', data: semanas.map((s) => s.egresos), backgroundColor: c5 }, { type: 'line', label: 'Neto', data: semanas.map((s) => s.neto), ...lineStyle(c1) }] }, options: { ...baseOptions(), scales: { y: { ticks: { callback: moneyTick } } } } }, table: { head: ['Semana', 'Ingresos', 'Egresos', 'Neto'], rows: semanas.map((s) => ['Sem. ' + s.label, fmtSoles(s.ingresos, 2), fmtSoles(s.egresos, 2), fmtSoles(s.neto, 2)]) } }),
    card('Resumen', tabs([['dia', 'Por día'], ['semana', 'Por semana'], ['mes', 'Por mes']], vista, (v) => go({ vista: v })),
      dataTable({ rows: grupos(), pageSize: 15, dense: true, empty: { title: 'Sin movimientos aprobados en este rango', text: 'Cuando se aprueben inscripciones o pagos, o el administrador anote movimientos, aparecerán aquí.', example: 'Plan 3 meses, Ana · S/ 250 · Yape' }, columns: [{ key: 'periodo', label: 'Periodo' }, { key: 'ingresos', label: 'Ingresos', render: money('ingresos'), class: 'right' }, { key: 'egresos', label: 'Egresos', render: money('egresos'), class: 'right' }, { key: 'neto', label: 'Neto', render: money('neto'), class: 'right' }, { key: 'matricula', label: 'De lo cual matrícula', render: money('matricula'), class: 'right' }] })),
    h('div', { class: 'grid grid-2' },
      card('Por medio de pago', h('p', { class: 'muted', id: 'comision-tarjeta' }, `Comisión estimada de la tarjeta (${comisionTarjetaPct(app.params)} %): ${fmtSoles(Math.round(sum(R.filter((r) => r.medio === 'tarjeta' && r.tipo === 'ingreso'), (r) => r.monto) * comisionTarjetaPct(app.params)) / 100, 2)}. Es solo un dato informativo: no cambia ningún monto cobrado.`), dataTable({ rows: porMedio, dense: true, empty: { title: 'Sin datos', text: 'Aparece cuando haya movimientos aprobados.' }, columns: [{ key: 'medio', label: 'Medio' }, { key: 'ingresos', label: 'Ingresos', render: money('ingresos') }, { key: 'egresos', label: 'Egresos', render: money('egresos') }] })),
      card('Ingresos por oferta', dataTable({ rows: [...porOferta, ...(sinOferta ? [{ oferta: 'Sin oferta asociada', ingresos: sinOferta }] : [])], dense: true, empty: { title: 'Sin datos', text: 'Se llena con los cobros de membresías aprobadas.' }, columns: [{ key: 'oferta', label: 'Oferta' }, { key: 'ingresos', label: 'Ingresos', render: money('ingresos') }] }))),
    card('Movimientos aprobados', dataTable({ rows: R, pageSize: 15, dense: true, empty: { title: 'Sin movimientos', text: 'Aún no hay movimientos aprobados en este rango.' }, columns: [
      { key: 'fecha', label: 'Fecha', render: (r) => fmtDate(r.fecha), nowrap: true }, { key: 'concepto', label: 'Concepto' }, { key: 'tipo', label: 'Tipo', render: (r) => (r.tipo === 'ingreso' ? '▲ Ingreso' : '▼ Egreso') }, { key: 'monto', label: 'Monto', render: money('monto'), class: 'right' }, { key: 'matricula', label: 'De lo cual matrícula', render: (r) => (r.matricula ? fmtSoles(r.matricula, 2) : '—'), class: 'right' }, { key: 'medio', label: 'Medio', render: (r) => MEDIOS[r.medio] }, { key: 'origen', label: 'Origen', render: (r) => (r.origen === 'membresia' ? 'Cobro de membresía' : 'Cargado por el administrador') },
      ...(admin ? [{ key: 'a', label: '', sortable: false, render: (r) => (r.origen === 'admin' ? h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => guardar(D.cash_entries.find((x) => x.id === r.id)) }, 'Editar'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrar(r) }, 'Borrar')) : '') }] : [])] })));
}
