// Reporte para el dueño (solo administrador, ronda 8, bloque 4): el dueño no quiere cuadros ni números sueltos, quiere ver resultados y dinero. Administrador genera el reporte y se lo muestra.
// Periodo: esta semana, este mes o un rango de fechas. Vista previa en pantalla y tres exportaciones: PDF, Excel (.xlsx) y un texto corto para WhatsApp. No se envía nada solo.
// Las cifras salen de resumenDinero(), la MISMA función del resumen del dueño y del Panel.
import { h, downloadBlob, copyText } from '../ui/dom.js';
import { pageHeader, card, dataTable } from '../ui/table.js';
import { toast, friendlyError } from '../ui/modal.js';
import { fmtDate } from '../lib/dates.js';
import { resumenDinero, periodoDe } from '../lib/resumen-dinero.js';
import { modeloReporte, textoWhatsApp, nombreArchivo, hojasExcel } from '../lib/reporte-dueno.js';
import { nombreNegocio } from '../lib/parametros-negocio.js';
import { generarPdf } from '../lib/pdf-min.js';
import { generarXlsx } from '../lib/xlsx-min.js';
import { sum } from '../lib/calc.js';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export default async function reporte(app, q = {}) {
  const hoy = app.hoy();
  const clave = ['semana', 'mes', 'rango'].includes(q.p) ? q.p : 'mes';
  const rango = { desde: /^\d{4}-\d{2}-\d{2}$/.test(q.desde || '') ? q.desde : periodoDe('mes', hoy).desde, hasta: /^\d{4}-\d{2}-\d{2}$/.test(q.hasta || '') ? q.hasta : hoy };
  const ir = (patch) => { const p = new URLSearchParams({ p: clave, ...(clave === 'rango' ? rango : {}), ...patch }); if (p.get('p') !== 'rango') { p.delete('desde'); p.delete('hasta'); } location.hash = '#/reporte?' + p; };

  let periodo, error = null;
  try { periodo = periodoDe(clave, hoy, rango); } catch (e) { error = e.message; periodo = periodoDe('mes', hoy); }
  const datos = await app.db.rpc('ventas_registradas', { p_desde: periodo.desde, p_hasta: periodo.hasta, p_hoy: hoy });
  // si el periodo cubre todo el plan y ya existe una meta de ingresos (la de las ofertas), se usa esa; si no, meta de cierres × ticket promedio
  const planDesde = app.params.fecha_inicio_plan || '2026-01-01', planHasta = app.params.fecha_fin_plan || '2026-12-31';
  let metaIngresos = null;
  if (periodo.desde <= planDesde && periodo.hasta >= planHasta) { const fin = await app.db.list('offer_finance').catch(() => []); metaIngresos = sum(fin, (x) => x.ingreso_base) || null; }
  const r = resumenDinero(datos, { hoy, periodo, params: app.params, metaIngresos });
  const m = modeloReporte(r, { negocio: nombreNegocio(app.params), generado: fmtDate(hoy) });
  const wa = textoWhatsApp(r, { negocio: nombreNegocio(app.params) });

  const bajar = (ext, mime, hacer) => async () => {
    const nombre = nombreArchivo(periodo, ext);
    try { downloadBlob(nombre, hacer(), mime); toast(`Descargado ✔ · ${nombre}`); } catch (e) { toast(`No se pudo descargar ${nombre}: ${friendlyError(e)}`, 'error'); }
  };
  const copiar = async () => { (await copyText(wa)) ? toast('Copiado ✔ · pégalo en WhatsApp.') : toast('No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error'); };

  const controles = h('div', { class: 'filters no-print' },
    h('div', { class: 'field' }, h('label', { for: 'rep-periodo' }, 'Periodo'), h('select', { id: 'rep-periodo', onchange: (e) => ir({ p: e.target.value }) },
      [['semana', 'Esta semana'], ['mes', 'Este mes'], ['rango', 'Rango de fechas']].map(([k, l]) => h('option', { value: k, selected: k === clave }, l)))),
    clave === 'rango' ? h('div', { class: 'field' }, h('label', { for: 'rep-desde' }, 'Desde'), h('input', { id: 'rep-desde', type: 'date', value: rango.desde, onchange: (e) => ir({ p: 'rango', desde: e.target.value || rango.desde, hasta: rango.hasta }) })) : null,
    clave === 'rango' ? h('div', { class: 'field' }, h('label', { for: 'rep-hasta' }, 'Hasta'), h('input', { id: 'rep-hasta', type: 'date', value: rango.hasta, onchange: (e) => ir({ p: 'rango', desde: rango.desde, hasta: e.target.value || rango.hasta }) })) : null);

  const vista = h('div', { id: 'reporte-vista', class: 'reporte-hoja' },
    h('div', { class: 'reporte-cab' }, h('h2', {}, m.titulo), h('p', {}, h('strong', {}, `Ventas registradas ${m.periodoTxt}`)), h('p', { class: 'muted', id: 'reporte-generado' }, `Generado el ${m.generado}`)),
    h('div', { class: 'reporte-resumen' }, m.resumen.map((x) => h('div', { class: ['reporte-fila', 'f-' + x.clave], 'data-reporte': x.clave }, h('div', { class: 'reporte-etq' }, x.etiqueta, x.nota ? h('div', { class: 'muted' }, x.nota) : null), h('div', { class: 'reporte-val' }, x.valor)))),
    h('h3', {}, 'Socios nuevos y renovaciones del periodo'),
    dataTable({ rows: m.detalle.rows.map((fila, i) => ({ id: i, fila })), pageSize: 25, dense: true, caption: 'Socios nuevos y renovaciones', empty: { title: 'No hay socios nuevos ni renovaciones aprobadas en este periodo', text: 'Cuando se aprueben aparecerán aquí con su nombre y monto.' },
      columns: m.detalle.head.map((t, i) => ({ key: 'c' + i, label: t, sortable: false, class: i === 3 ? 'right' : '', render: (x) => x.fila[i] })) }),
    m.pendientesTexto ? h('p', { class: 'muted', id: 'reporte-pendientes' }, m.pendientesTexto) : null,
    h('p', { class: 'muted', id: 'reporte-pie' }, m.pie));

  return h('div', {},
    pageHeader('Reporte para el dueño', { subtitle: 'Resultados y dinero, sin gráficos. Para mostrárselo o enviárselo tú.', help: 'Elige el periodo y revisa la vista previa. Las cifras son las mismas del resumen del dueño y de tu Panel. Descarga el PDF para mostrarlo, el Excel (resumen y detalle en hojas separadas) o copia el texto corto para pegarlo en WhatsApp. La herramienta no envía nada sola.' }),
    controles, error ? h('p', { class: 'alert alert-rojo', role: 'alert', id: 'reporte-error' }, error + ' Se muestra este mes.') : null,
    card('Exportar', h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'rep-pdf', onclick: bajar('pdf', 'application/pdf', () => generarPdf({ ...m, nivel: r.estado.nivel })) }, 'Descargar PDF'),
      h('button', { type: 'button', class: 'btn', id: 'rep-xlsx', onclick: bajar('xlsx', MIME_XLSX, () => generarXlsx(hojasExcel(r, m))) }, 'Descargar Excel (.xlsx)'),
      h('button', { type: 'button', class: 'btn', id: 'rep-copiar', onclick: copiar }, 'Copiar texto para WhatsApp')),
      h('p', { class: 'muted' }, 'Los archivos se llaman ', h('code', {}, nombreArchivo(periodo, 'pdf')), ' y ', h('code', {}, nombreArchivo(periodo, 'xlsx')), '.'),
      h('label', { for: 'rep-texto', class: 'sr-only' }, 'Texto para WhatsApp'), h('textarea', { id: 'rep-texto', class: 'reporte-wa', rows: 8, readonly: true }, wa)),
    card('Vista previa', vista));
}
