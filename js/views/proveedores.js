// Proveedores e impresos (1.5): "pedir antes del" se calcula (necesidad − plazo − 1 día) y se puede corregir a mano.
import { h } from '../ui/dom.js';
import { pageHeader, badge } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { pedirAntes } from '../lib/calc.js';
import { fmtDate } from '../lib/dates.js';
import { anclaBadge, anclaCampo, codigoLink } from './_common.js';

const EST = { por_pedir: ['Por pedir', 'amarillo'], pedido: ['Pedido', 'info'], confirmado: ['Confirmado', 'info'], entregado: ['Entregado', 'verde'] };
export default async function proveedores(app) {
  const rows = await app.db.list('suppliers', { order: ['se_necesita_el'] });
  const hoy = app.hoy(), margen = Number(app.params.margen_pedido_dias ?? 1);
  const fields = [
    { name: 'necesidad', label: 'Qué se necesita', type: 'text', required: true, full: true, maxlength: 200 }, { name: 'proveedor', label: 'Proveedor', type: 'text', maxlength: 120, help: 'Vacío hasta que el equipo lo defina.' },
    { name: 'estado', label: 'Estado', type: 'select', required: true, default: 'por_pedir', options: Object.entries(EST).map(([value, [label]]) => ({ value, label })) },
    { name: 'se_necesita_el', label: 'Se necesita el', type: 'date' }, anclaCampo('ancla_necesita', 'La fecha "se necesita el"…'), anclaCampo('ancla', 'La fecha "pedir antes del"…'), { name: 'plazo_dias', label: 'Plazo del proveedor (días)', type: 'number', min: 0, integer: true, help: `Con este dato, "pedir antes del" se calcula: necesidad − plazo − ${margen} día(s).` },
    { name: 'pedir_antes_el', label: 'Pedir antes del', type: 'date', full: true, help: 'Se calcula solo al elegir la fecha y el plazo; puedes cambiarlo a mano.' },
    { name: 'plan_b', label: 'Plan B', type: 'textarea', rows: 2, full: true }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
  ];
  // recálculo automático al cambiar la fecha o el plazo
  const calc = (campo) => (v, api) => { const need = campo === 'se_necesita_el' ? v : document.querySelector('[name=se_necesita_el]').value; const plazo = campo === 'plazo_dias' ? v : document.querySelector('[name=plazo_dias]').value; const r = pedirAntes(need || null, plazo === '' ? null : plazo, margen); if (r) api.set('pedir_antes_el', r); };
  fields.find((x) => x.name === 'se_necesita_el').onChange = calc('se_necesita_el');
  fields.find((x) => x.name === 'plazo_dias').onChange = calc('plazo_dias');
  const tabla = crudTable({
    table: 'suppliers', rows, fields, canEdit: app.isAdmin(), addLabel: 'Agregar pedido', itemName: (r) => r.necesidad, defaults: { estado: 'por_pedir', orden: rows.length + 1 },
    rowClass: (r) => (r.estado === 'por_pedir' && r.pedir_antes_el && r.pedir_antes_el < hoy ? 'row-bad' : ''),
    empty: { title: 'Aún no hay pedidos', text: 'Anota cada cosa que se necesita imprimir o comprar, con su fecha y su plan B.', example: 'Volantes de Campaña destacada · se necesita el 24/03 · pedir antes del 20/03' },
    columns: [
      { key: 'informe_ref', label: 'Código', nowrap: true, render: (r) => codigoLink(r.informe_ref) || '—' }, { key: 'necesidad', label: 'Qué se necesita', render: (r) => h('strong', {}, r.necesidad) }, { key: 'proveedor', label: 'Proveedor', render: (r) => r.proveedor || h('span', { class: 'muted' }, 'Por definir') },
      { key: 'se_necesita_el', label: 'Se necesita el', render: (r) => h('span', {}, fmtDate(r.se_necesita_el), h('div', {}, anclaBadge(r.ancla_necesita))), nowrap: true },
      { key: 'pedir_antes_el', label: 'Pedir antes del', nowrap: true, render: (r) => h('span', {}, fmtDate(r.pedir_antes_el), h('div', {}, anclaBadge(r.ancla)), r.estado === 'por_pedir' && r.pedir_antes_el && r.pedir_antes_el < hoy ? h('div', {}, badge('Pedido vencido', 'rojo')) : null) },
      { key: 'plan_b', label: 'Plan B' }, { key: 'estado', label: 'Estado', render: (r) => badge(...EST[r.estado]) },
    ],
  });
  return h('div', {}, pageHeader('Proveedores e impresos', { help: 'Anota qué se necesita, el proveedor, cuándo se necesita y el plazo del proveedor: la fecha "pedir antes del" se calcula sola (necesidad − plazo − 1 día) y puedes corregirla. Si pasa la fecha y sigue "Por pedir", sale una alerta. Los nombres de proveedores los completa el administrador.' }), tabla);
}
