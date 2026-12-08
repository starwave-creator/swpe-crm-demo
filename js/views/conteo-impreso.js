// Hoja imprimible del conteo por hora (ronda 5, punto 9.6), para los instructores de turno. Solo el administrador.
// Elige desde y hasta (por defecto el 20/03 al 04/03) y genera UNA HOJA POR SEMANA: un renglón por día y toma, según el horario de atención.
// Está pensada para A4 (@media print en styles.css): logo, instrucciones y las columnas Fecha, Día, Toma, Personas presentes, Instructor que contó y Notas.
import { h } from '../ui/dom.js';
import { pageHeader, card } from '../ui/table.js';
import { fmtDate, fmtTime } from '../lib/dates.js';
import { configHoja } from '../lib/hoja.js';
import { nombreNegocio } from '../lib/parametros-negocio.js';
import { hojaImpresa, totalTomasHoja, totalOpcionalesHoja } from '../lib/conteo.js';

export default async function conteoImpreso(app, q) {
  const cfg = configHoja(app.params);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(q.desde || '') ? q.desde : cfg.iniCon, hasta = /^\d{4}-\d{2}-\d{2}$/.test(q.hasta || '') ? q.hasta : cfg.finCon;
  const hojas = desde <= hasta ? hojaImpresa(cfg, desde, hasta) : [];
  const fDesde = h('input', { type: 'date', id: 'imp-desde', value: desde }), fHasta = h('input', { type: 'date', id: 'imp-hasta', value: hasta });
  const aplicar = () => { location.hash = `#/conteo-impreso?desde=${fDesde.value || desde}&hasta=${fHasta.value || hasta}`; };
  fDesde.addEventListener('change', aplicar); fHasta.addEventListener('change', aplicar);
  const hoja = (x) => h('section', { class: 'hoja-impresa', 'data-hoja': x.semana_inicio },
    h('header', { class: 'hoja-cab' }, h('div', { class: 'brand-mark', 'aria-hidden': 'true' }, 'CRM'), h('div', {}, h('h2', {}, `${nombreNegocio(app.params)} · Conteo por hora`), h('p', { class: 'hoja-sub' }, x.titulo))),
    h('p', { class: 'hoja-instr' }, 'Cuenta a las personas presentes a la hora indicada y anótalo. Anota tu nombre en "Instructor que contó". Entrega la hoja al proveedor al terminar la semana. Los domingos son opcionales: si hay instructor, anota la toma de las 8 am; si no, déjala en blanco.'),
    h('table', { class: 'hoja-tabla' },
      h('thead', {}, h('tr', {}, ['Fecha', 'Día', 'Toma', 'Personas presentes', 'Instructor que contó', 'Notas'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, x.filas.map((f) => h('tr', { 'data-toma-fila': '', class: f.opcional ? 'fila-opcional' : '' }, h('td', {}, fmtDate(f.fecha)), h('td', {}, f.dia, f.opcional ? h('span', { class: 'marca-opcional', 'data-opcional': '' }, ' (opcional)') : null), h('td', {}, fmtTime(f.toma)), h('td', {}), h('td', {}), h('td', {}))))));
  return h('div', {},
    pageHeader('Hoja de conteo para imprimir', { help: 'Elige desde qué día y hasta cuál. Se genera una hoja por semana (A4) con un renglón por día y toma, según el horario de atención de cada día. Entrega las hojas a los instructores de turno; cada día tú subes la foto y anotas las cantidades en "Conteo por hora".',
      actions: [h('button', { type: 'button', class: 'btn btn-primary', id: 'imprimir', onclick: () => window.print() }, 'Imprimir'), h('a', { class: 'btn', href: '#/conteo' }, 'Volver al conteo')] }),
    h('div', { class: 'no-print' }, card(null, h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'imp-desde' }, 'Desde'), fDesde), h('div', { class: 'field' }, h('label', { for: 'imp-hasta' }, 'Hasta'), fHasta)),
      h('p', { class: 'muted', id: 'imp-resumen' }, `${hojas.length} hoja(s) · ${totalTomasHoja(hojas)} toma(s) obligatoria(s)${totalOpcionalesHoja(hojas) ? ` y ${totalOpcionalesHoja(hojas)} opcional(es) de domingo` : ''}, del ${fmtDate(desde)} al ${fmtDate(hasta)}.`))),
    hojas.length ? h('div', { class: 'hojas' }, hojas.map(hoja)) : card(null, h('p', { class: 'muted' }, 'No hay tomas en esas fechas (revisa el rango y el horario de atención en Ajustes).')));
}
