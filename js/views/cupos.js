// Control de cupos: cupo anunciado, vendidos y quedan por oferta (solo ventas aprobadas), con aviso al llegar al límite.
import { h } from '../ui/dom.js';
import { pageHeader, dataTable, badge } from '../ui/table.js';
import { estadoCupo } from '../lib/calc.js';
import { etiquetaOferta } from '../lib/ofertas.js';
import { fmtDate } from '../lib/dates.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { loadTables } from '../data/index.js';

export default async function cupos(app) {
  const rows = await app.db.rpc('cupos_por_plan');
  const admin = app.isAdmin();
  // Ronda 5: SOLO el admin crea y edita cupos. El equipo y el dueño ven la pantalla en solo lectura (sin botón, sin "Editar"). "Vendidos" sale de las inscripciones
  // aprobadas (no importadas) y no se edita a mano. Registrar inscripciones y pagos sigue en su pantalla de siempre (Registrar y Mi día).
  const D = admin ? await loadTables(app.db, { offers: { order: ['orden'] }, offer_plans: { order: ['orden'] } }) : null;
  const refrescar = () => app.route();
  const guardarCupo = async (planId, offerId, v) => {
    if (v.fecha_inicio && v.fecha_fin && v.fecha_fin < v.fecha_inicio) throw new Error('La fecha final debe ser después de la inicial.');
    await app.db.update('offer_plans', planId, { controla_cupo: true, cupo: v.sin_tope ? null : (v.cupo == null ? null : Number(v.cupo)), cierra_el: v.cierra_el || null });
    const patch = {}; if (v.fecha_inicio) patch.fecha_inicio = v.fecha_inicio; if (v.fecha_fin) patch.fecha_fin = v.fecha_fin; patch.activa = !!v.activa;
    await app.db.update('offers', offerId, patch);
  };
  const camposCupo = [
    { name: 'sin_tope', label: 'Sin tope de cupos', type: 'checkbox', onChange: (v, c) => c.show('cupo', !v) },
    { name: 'cupo', label: 'Cupo anunciado', type: 'number', min: 0, integer: true, help: 'Cuántas inscripciones se anunciaron. Vendidos se calcula solo con las aprobadas.' },
    { name: 'cierra_el', label: 'Cierra el', type: 'date', help: 'La oferta se cierra en esta fecha y no se extiende.' },
    { name: 'fecha_inicio', label: 'La oferta empieza', type: 'date' }, { name: 'fecha_fin', label: 'La oferta termina', type: 'date' },
    { name: 'activa', label: 'Oferta activa (el equipo solo la ve si está activa y en fechas)', type: 'checkbox', full: true, default: true },
  ];
  const editar = (r) => { const o = D.offers.find((x) => x.id === r.offer_id) || {}; openForm({ title: `Editar cupo: ${r.plan}`, intro: `${r.oferta}. Vendidos (${r.vendidos}) se calcula solo desde las inscripciones aprobadas: no se edita a mano.`, fields: camposCupo,
    values: { sin_tope: r.cupo == null, cupo: r.cupo, cierra_el: r.cierra_el, fecha_inicio: o.fecha_inicio, fecha_fin: o.fecha_fin, activa: o.activa !== false }, afterBuild: (f) => f.ctx.show('cupo', r.cupo != null),
    onSubmit: async (v) => { await guardarCupo(r.plan_id, r.offer_id, v); toast('Guardado ✔'); refrescar(); } }); };
  const nuevo = () => {
    const ofertas = D.offers.map((o) => ({ value: o.id, label: etiquetaOferta(D.offers, o) }));
    const planesDe = (id) => D.offer_plans.filter((p) => p.offer_id === id).map((p) => ({ value: p.id, label: p.nombre }));
    openForm({ title: 'Nueva oferta o cupo', size: 'lg', intro: 'Pon un cupo a un plan de una oferta que ya existe, o crea una oferta nueva con su primer plan.',
      fields: [
        { name: 'modo', label: 'Quiero', type: 'select', required: true, default: 'cupo', options: [{ value: 'cupo', label: 'Poner cupo a un plan de una oferta existente' }, { value: 'oferta', label: 'Crear una oferta nueva con su primer plan' }],
          onChange: (v, c) => { const nueva = v === 'oferta'; for (const n of ['offer_id', 'plan_id']) c.show(n, !nueva); for (const n of ['nombre', 'plan_nombre', 'precio', 'meses']) c.show(n, nueva); } },
        { name: 'offer_id', label: 'Oferta', type: 'select', options: ofertas, onChange: (v, c) => { c.setOptions('plan_id', planesDe(v), false); const o = D.offers.find((x) => x.id === v); if (o) { c.set('fecha_inicio', o.fecha_inicio); c.set('fecha_fin', o.fecha_fin); c.set('activa', o.activa !== false); } } },
        { name: 'plan_id', label: 'Plan', type: 'select', options: [] },
        { name: 'nombre', label: 'Nombre de la oferta nueva', type: 'text', maxlength: 200, full: true }, { name: 'plan_nombre', label: 'Primer plan', type: 'text', maxlength: 160, full: true },
        { name: 'precio', label: 'Precio del plan', type: 'money', min: 0 }, { name: 'meses', label: 'Meses del plan', type: 'number', min: 0.25, step: '0.25' },
        ...camposCupo,
      ],
      afterBuild: (f) => { for (const n of ['nombre', 'plan_nombre', 'precio', 'meses']) f.ctx.show(n, false); },
      onSubmit: async (v) => {
        if (v.modo === 'cupo') { if (!v.offer_id || !v.plan_id) throw new Error('Elige la oferta y el plan.'); await guardarCupo(v.plan_id, v.offer_id, v); }
        else {
          if (!v.nombre || !v.plan_nombre || v.precio == null || !v.meses || !v.fecha_inicio || !v.fecha_fin) throw new Error('Para una oferta nueva completa el nombre, el plan, el precio, los meses y las fechas.');
          if (v.fecha_fin < v.fecha_inicio) throw new Error('La fecha final debe ser después de la inicial.');
          const [o] = await app.db.insert('offers', { numero: Math.max(0, ...D.offers.map((x) => x.numero)) + 1, nombre: v.nombre, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin, activa: !!v.activa, orden: D.offers.length + 1 });
          await app.db.insert('offer_plans', { offer_id: o.id, nombre: v.plan_nombre, precio: v.precio, meses: v.meses, matricula: 0, controla_cupo: true, cupo: v.sin_tope ? null : v.cupo, cierra_el: v.cierra_el || null, orden: 1 });
        }
        toast('Guardado ✔'); refrescar();
      } });
  };
  const aviso = Number(app.params.cupo_aviso_pct ?? 80);
  const ev = (r) => estadoCupo(r.cupo, r.vendidos, aviso);
  const alertas = rows.filter((r) => ['agotado', 'por_agotarse'].includes(ev(r).tipo));
  return h('div', {},
    pageHeader('Cupos de ofertas', { actions: admin ? [h('button', { type: 'button', class: 'btn btn-primary', 'data-nueva-oferta': '', onclick: nuevo }, '+ Nueva oferta o cupo')] : [],
      help: 'Aquí ves cuántos cupos se anunciaron, cuántos se vendieron (solo cuentan las inscripciones y renovaciones aprobadas por el administrador; la segunda cuota no es una venta nueva) y cuántos quedan. Cuando se agotan, la oferta se cierra en la fecha anunciada: no se extiende. Para marcar qué planes tienen cupo, edita el plan en Ofertas y precios.' }),
    alertas.map((r) => h('div', { class: ['alert', ev(r).tipo === 'agotado' ? 'alert-rojo' : 'alert-amarillo'], role: 'alert' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, ev(r).tipo === 'agotado' ? '■' : '▲'), h('div', {}, h('h3', {}, ev(r).tipo === 'agotado' ? 'Cupos agotados: ' : 'Cupos por agotarse: ', r.plan), h('p', {}, ev(r).tipo === 'agotado' ? 'Cierra la oferta y avisa; no la extiendas.' : `Quedan ${ev(r).quedan} de ${r.cupo}.`)))),
    dataTable({ rows, pageSize: 20,
      empty: { title: 'Ningún plan tiene cupos controlados', text: 'Marca "Controlar cupos" en un plan de Ofertas y precios para verlo aquí.', example: 'Un plan con 20 cupos que cierra el 31/03' },
      columns: [
        { key: 'oferta', label: 'Oferta' }, { key: 'plan', label: 'Plan', render: (r) => h('strong', {}, r.plan) }, { key: 'cupo', label: 'Cupo anunciado', render: (r) => (r.cupo == null ? 'Sin tope' : r.cupo) },
        { key: 'vendidos', label: 'Vendidos' }, { key: 'quedan', label: 'Quedan', render: (r) => (r.quedan == null ? '—' : r.quedan) },
        { key: 'cierra_el', label: 'Cierra', render: (r) => fmtDate(r.cierra_el), nowrap: true },
        { key: 'e', label: 'Estado', sortable: false, render: (r) => { const e = ev(r); return e.tipo === 'agotado' ? badge('Agotado', 'rojo') : e.tipo === 'por_agotarse' ? badge('Por agotarse', 'amarillo') : e.tipo === 'sin_tope' ? badge('Sin tope', 'neutral') : badge('Disponible', 'verde'); } },
        ...(admin ? [{ key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (r) => h('button', { type: 'button', class: 'btn btn-sm', 'data-editar-cupo': r.plan_id, onclick: () => editar(r) }, 'Editar') }] : []),
        { key: 'b', label: 'Avance', sortable: false, render: (r) => (r.cupo ? h('div', { class: ['bar', ev(r).tipo === 'agotado' ? 'sem-rojo' : ev(r).tipo === 'por_agotarse' ? 'sem-amarillo' : 'sem-verde'], style: { minWidth: '90px' } }, h('span', { style: { width: Math.min(100, (r.vendidos / r.cupo) * 100) + '%' } })) : '') },
      ] }));
}
