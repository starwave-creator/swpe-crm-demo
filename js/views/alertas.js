import { addDays } from '../lib/dates.js';
// Alertas calculadas con datos aprobados y las reglas de decisión del informe (5.5). Cada una trae su explicación y "Ver en el informe".
import { h } from '../ui/dom.js';
import { pageHeader, card, badge, semBadge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { fmtDate } from '../lib/dates.js';
import { cargarDatosTablero, construirAlertas } from './tablero.js';
import { ayudaItem, codigoLink } from './_common.js';
import { bloqueDiasLlenos, datosHoja, evaluar } from './_hoja-ui.js';
import { rutaPermitida } from '../routes.js';
import { app } from '../app.js';

const ICONO = { rojo: '■', amarillo: '▲', info: '●' };
const NIVEL_TXT = { rojo: 'Urgente', amarillo: 'Atención', info: 'Aviso' };

/** Ronda 8: lo que se le muestra al dueño describe lo que pasa; no trae "Qué hacer" ni la regla escrita para el administrador. */
export const detalleParaDueno = (txt) => String(txt || '').replace(/\s*Regla( del informe)?:.*$/s, '').trim();
export function alertasLista(alertas, { compacto, dueno = app.isOwner() } = {}) {
  if (!alertas.length) return h('p', { class: 'muted' }, 'Todo en orden: no hay alertas con los datos aprobados hasta hoy.');
  return h('div', { class: 'alert-list' }, alertas.map((a) => {
    const detalle = dueno ? detalleParaDueno(a.detalle) : a.detalle;
    const ver = dueno && a.ruta && rutaPermitida(a.ruta.slice(1).split('?')[0], app.role, app.params) ? h('p', { class: 'accion' }, h('a', { href: a.ruta, 'data-ver-alerta': a.id }, 'Ver')) : null;
    return h('div', { class: ['alert', 'alert-' + a.nivel], role: 'group' },
      h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, ICONO[a.nivel]),
      h('div', { style: { minWidth: 0 } }, h('h3', {}, h('span', { class: 'sr-only' }, NIVEL_TXT[a.nivel] + ': '), a.titulo), detalle && h('p', {}, detalle),
        !compacto && h('p', { class: 'muted' }, 'Desde: ', fmtDate(a.fecha)),
        !dueno && !compacto && (a.ayuda || a.informe_ref) && h('p', { class: 'muted' }, h('strong', {}, 'Qué significa: '), ayudaItem(a.ayuda, a.informe_ref)),
        dueno ? ver : h('p', { class: 'accion' }, h('strong', {}, 'Qué hacer: '), a.accion, ' ', a.ruta && h('a', { href: a.ruta }, 'Ir'))));
  }));
}

export default async function alertasView(app) {
  const D = await cargarDatosTablero(app);
  const reglas = await app.db.list('decision_rules', { order: ['orden'] });
  const fecha24 = D.gates.find((g) => g.numero === 2)?.fecha || '2026-11-24', minimo24 = Number(app.params.minimo_dias_llenos_regla24 ?? 3);
  const alertas = construirAlertas(app, D, app.pending);
  const activas = new Set(alertas.map((a) => a.regla).filter(Boolean));
  const datos = datosHoja(D.prospects, D.headcount_counts, D.evidence_files);
  const hoy = app.hoy();
  const tabla = crudTable({
    table: 'decision_rules', rows: reglas, addLabel: 'Agregar regla', canDuplicate: false, itemName: (r) => r.si_pasa,
    empty: { title: 'Sin reglas', text: 'Las reglas del informe (5.5) se cargan al iniciar.', example: 'Si el costo por consulta pasa de S/7 durante 3 días: cambiar el anuncio o pausarlo.' },
    defaults: { activa: true, orden: 99 },
    columns: [
      { key: 'informe_ref', label: 'Código', nowrap: true, tipo: 'codigo', valor: (r) => r.informe_ref, render: (r) => codigoLink(r.informe_ref) || '—' },
      { key: 'si_pasa', label: 'Si pasa esto', render: (r) => h('div', {}, r.si_pasa, r.ayuda && h('div', { class: 'ayuda-item muted' }, ayudaItem(r.ayuda, r.informe_ref)),
        /^dias_llenos:/.test(r.calculo || '') && h('div', { class: 'regla-calculo' }, h('strong', {}, 'Días llenos hasta hoy: ' + evaluar(app.params, datos, { hoy, hastaFecha: addDays(fecha24, -1), minimo: minimo24 }).llenos + ` de los 4 (mínimo ${minimo24})`), bloqueDiasLlenos(evaluar(app.params, datos, { hoy, hastaFecha: addDays(fecha24, -1), minimo: minimo24 }), { verPendientes: app.isAdmin() }))) }, { key: 'se_hace', label: 'Se hace esto' },
      { key: 'codigo', label: 'Ahora', sortable: false, render: (r) => (r.codigo && activas.has(r.codigo) ? semBadge('rojo', 'Se cumple ahora') : r.codigo ? badge('Sin disparar', 'neutral') : badge('Manual', 'neutral')) },
    ],
    fields: [{ name: 'si_pasa', label: 'Si pasa esto', type: 'textarea', required: true, full: true }, { name: 'se_hace', label: 'Se hace esto', type: 'textarea', required: true, full: true }, { name: 'ayuda', label: 'Explicación en palabras simples', type: 'textarea', rows: 2, full: true }, { name: 'informe_ref', label: 'Código del informe (por ejemplo 5.5-03)', type: 'text', maxlength: 12 }, { name: 'activa', label: 'Regla activa', type: 'checkbox', default: true }],
    canEdit: app.isAdmin(),
  });
  return h('div', {},
    pageHeader('Alertas y reglas de decisión', { help: 'Las alertas se calculan solas con los datos APROBADOS y las fechas de hoy (reglas del punto 5.5 del informe). No se llena nada aquí: llena la hoja, apruébala, y las alertas se actualizan. Cada alerta y cada regla explica en palabras simples qué significa y tiene el enlace "Ver en el informe". El admin puede editar las reglas.' }),
    card('Alertas de hoy', alertasLista(alertas)),
    card('Reglas de decisión del informe', tabla));
}
