// Datos de la red social y anuncios (solo administrador): seguidores, videos publicados y gasto en anuncios, por fecha.
// Alimentan la regla de los 600 seguidores, los KPIs de la red social y el costo por consulta.
// Más "Ajustes manuales": inscripciones, reactivaciones y referidos de días ANTERIORES a cargar los socios.
import { h } from '../ui/dom.js';
import { pageHeader, card, tabs } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { loadTables } from '../data/index.js';
import { fmtDate } from '../lib/dates.js';
import { fmtSoles, fmtInt } from '../lib/money.js';

export default async function datosSociales(app, q) {
  const tab = q.tab === 'ajustes' ? 'ajustes' : 'red_social';
  const D = await loadTables(app.db, { social_metrics: { order: [['fecha', 'desc']] }, manual_adjustments: { order: [['fecha', 'desc']] } });
  const hoy = app.hoy();
  const nota = (r) => r.notas || r.nota || '';
  const red_social = crudTable({
    table: 'social_metrics', rows: D.social_metrics, addLabel: 'Cargar datos de un día', canDuplicate: false, itemName: (r) => 'los datos del ' + fmtDate(r.fecha), pageSize: 15,
    defaults: { videos: 0 },
    empty: { title: 'Todavía no hay datos de la red social ni de anuncios', text: 'Carga una vez por día (o por semana) los seguidores de la red social, los videos publicados y lo gastado en anuncios.', example: '20/03 · 120 seguidores · 1 video · S/ 0' },
    fields: [
      { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: hoy, help: 'Un solo registro por fecha.' },
      { name: 'seguidores_red_social', label: 'Seguidores de la red social (ese día)', type: 'number', min: 0, integer: true, help: 'Sirve para la regla de seguidores mínimos de Ajustes.' },
      { name: 'videos', label: 'Videos publicados', type: 'number', min: 0, integer: true, default: 0, help: 'Meta: 3 o 4 por semana.' },
      { name: 'gasto_anuncios', label: 'Gasto en anuncios', type: 'money', min: 0, help: 'Con esto y las consultas con canal "Anuncios" se calcula el costo por consulta.' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
    ],
    columns: [
      { key: 'fecha', label: 'Fecha', render: (r) => fmtDate(r.fecha), nowrap: true }, { key: 'seguidores_red_social', label: 'Seguidores', render: (r) => (r.seguidores_red_social == null ? '—' : fmtInt(r.seguidores_red_social)) },
      { key: 'videos', label: 'Videos', render: (r) => fmtInt(r.videos) }, { key: 'gasto_anuncios', label: 'Gasto en anuncios', render: (r) => (r.gasto_anuncios == null ? '—' : fmtSoles(r.gasto_anuncios, 2)) }, { key: 'notas', label: 'Notas', render: nota },
    ],
  });
  const manual = crudTable({
    table: 'manual_adjustments', rows: D.manual_adjustments, addLabel: 'Agregar ajuste manual', canDuplicate: false, itemName: (r) => 'el ajuste del ' + fmtDate(r.fecha), pageSize: 15,
    defaults: { inscripciones: 0, reactivaciones: 0, referidos: 0 },
    empty: { title: 'No hay ajustes manuales', text: 'Úsalos solo para inscripciones, reactivaciones y referidos de días anteriores a cargar los socios. Desde que los socios están cargados, esos números se calculan solos.', example: '20/03 · 2 inscripciones · 1 reactivación' },
    fields: [
      { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: hoy }, { name: 'inscripciones', label: 'Inscripciones', type: 'number', min: 0, integer: true, default: 0 },
      { name: 'reactivaciones', label: 'Reactivaciones', type: 'number', min: 0, integer: true, default: 0 }, { name: 'referidos', label: 'Referidos', type: 'number', min: 0, integer: true, default: 0 },
      { name: 'nota', label: 'Nota (de dónde sale el dato)', type: 'textarea', rows: 2, full: true, help: 'Por ejemplo: "del cuaderno de altas".' },
    ],
    columns: [{ key: 'fecha', label: 'Fecha', render: (r) => fmtDate(r.fecha), nowrap: true }, { key: 'inscripciones', label: 'Inscripciones' }, { key: 'reactivaciones', label: 'Reactivaciones' }, { key: 'referidos', label: 'Referidos' }, { key: 'nota', label: 'Nota', render: nota }],
  });
  return h('div', {}, pageHeader('Datos de la red social y anuncios', { help: 'Solo tú cargas estos datos. Los seguidores, los videos y el gasto en anuncios alimentan la regla de los 600 seguidores, los KPIs de la red social y el costo por consulta. En "Ajustes manuales" puedes sumar inscripciones, reactivaciones y referidos de días anteriores a cargar los socios; después se calculan solos.' }),
    tabs([['red_social', 'red social y anuncios'], ['ajustes', 'Ajustes manuales']], tab, (t) => { location.hash = '#/datos' + (t === 'ajustes' ? '?tab=ajustes' : ''); }),
    tab === 'red_social' ? card('Datos por fecha', red_social) : card('Ajustes manuales (días anteriores a cargar los socios)', manual));
}
