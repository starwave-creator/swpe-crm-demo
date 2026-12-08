// Ofertas y precios (3.2). Precio, meses, mes efectivo y % frente a S/140 se calculan solos.
// Ingreso esperado y margen cedido: solo admin y dueño (viven en otra tabla protegida).
import { h } from '../ui/dom.js';
import { pageHeader, card, tabs, badge, dataTable } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { mesEfectivo, etiquetaVsReferencia, bajaDelPiso, ingresoCalculado, margenOferta, margenPlan, sum } from '../lib/calc.js';
import { fmtSoles, fmtDec, fmtInt } from '../lib/money.js';
import { fmtDate } from '../lib/dates.js';
import { supuestoTag, codigoLink } from './_common.js';
import { ofertaVigente, planesOrdenados, ofertasActivas, ofertasArchivadas, numeroVisible, etiquetaOferta } from '../lib/ofertas.js';
import { validarPiso } from '../lib/reglas-venta.js';

export default async function ofertas(app, q) {
  const admin = app.isAdmin(), verFin = app.role !== 'staff';
  const tabActual = verFin && q.tab === 'escenarios' ? 'escenarios' : 'precios';
  const D = await loadTables(app.db, { offers: { order: ['orden'] }, offer_plans: { order: ['orden'] }, ...(verFin ? { offer_finance: {} } : {}) });
  // El equipo solo ve las ofertas ACTIVAS (lo cierra la base) y, además, las que están en fechas hoy.
  if (!verFin) D.offers = D.offers.filter((o) => ofertaVigente(o, app.hoy()));
  const P = app.params, piso = P.piso_precio_mes ?? 57, ref = P.precio_referencia_mes ?? 140, costo = P.costo_mensual_por_socio;
  // El equipo solo ve los planes que se pueden vender hoy (sin archivados ni los que todavía no empiezan); el administrador y el dueño ven todos, con su etiqueta.
  const planesDe = (o) => planesOrdenados(D.offer_plans.filter((p) => p.offer_id === o.id && (verFin || (!p.archivado && !(p.disponible_desde && app.hoy() < p.disponible_desde)))));   // 1, 3, 5, 7 y 12 meses
  const bajos = D.offer_plans.filter((p) => !p.archivado && !p.excepcion_piso && validarPiso(p, P));
  const finDe = (o) => (D.offer_finance || []).find((x) => x.offer_id === o.id);

  // Precio por grupo: en la pantalla se escriben dos precios (2 y 3 personas) y se guardan juntos en la tabla del plan.
  const prepararPlan = (v) => {
    const { precio_2, precio_3, ...r } = v;
    r.precios_grupo = r.es_grupo ? { 2: Number(precio_2), 3: Number(precio_3) } : null;
    for (const k of ['disponible_desde', 'fecha_fin_fija', 'edad_minima']) if (r[k] === '' || r[k] === undefined) r[k] = null;
    return r;
  };
  const planFields = (o, row) => [
    { name: 'nombre', label: 'Plan', type: 'text', required: true, full: true, maxlength: 160 }, { name: 'precio', label: 'Precio', type: 'money', required: true, min: 0 },
    { name: 'meses', label: 'Meses (con los de regalo)', type: 'number', required: true, min: 0.25, step: '0.25', help: 'Ejemplo: 3 meses más 15 días = 3.5' },
    { name: 'matricula', label: 'Matrícula (S/) que se cobra con este plan', type: 'money', min: 0, default: 0, help: 'Se precarga en una inscripción nueva con este plan (S/20 en el plan de 1 mes; S/0 en los demás hasta que confirmes los precios con el dueño). Al inscribir se puede cambiar o poner 0.' },
    { name: 'dias_congelamiento', label: 'Días de congelamiento', type: 'number', integer: true, min: 0, default: 0, help: '0 = este plan no tiene congelamiento. Se puede usar UNA sola vez por membresía. Al vender, cada membresía copia estos días: si los cambias, las ya vendidas conservan los suyos.' },
    ...(admin ? [
      { name: 'archivado', label: 'Plan archivado (solo historial: ya no se vende; se ve en los socios que lo tienen)', type: 'checkbox', full: true },
      { name: 'solo_nuevos', label: 'Solo clientes nuevos (sin membresía anterior en el sistema)', type: 'checkbox', full: true },
      { name: 'edad_minima', label: 'Edad mínima (por ejemplo 60 en un segmento especial)', type: 'number', integer: true, min: 1, help: 'Al inscribir se avisa "Verificar edad con documento". Vacío = sin edad mínima.' },
      { name: 'disponible_desde', label: 'Se vende desde', type: 'date', help: 'Antes de esta fecha el plan no se puede vender. Vacío = ya se vende.' },
      { name: 'fecha_fin_fija', label: 'Fecha de fin fija', type: 'date', help: 'Si la llenas, toda membresía de este plan termina ese día, sin importar cuándo se venda.' },
      { name: 'es_grupo', label: 'Precio por grupo (se pregunta cuántas personas se inscriben juntas)', type: 'checkbox', full: true },
      { name: 'precio_2', label: 'Grupo de 2 personas: precio por persona', type: 'money', min: 0, default: row?.precios_grupo?.['2'] },
      { name: 'precio_3', label: 'Grupo de 3 personas: precio por persona', type: 'money', min: 0, default: row?.precios_grupo?.['3'] },
      { name: 'excepcion_piso', label: 'Excepción al piso de precio (única forma de bajar del piso por mes)', type: 'checkbox', full: true },
    ] : []),
    ...(admin ? [{ name: 'mezcla_pct', label: 'Mezcla de planes (%)', type: 'number', min: 0, max: 100, help: 'Qué % de los inscritos de la oferta elige este plan (supuesto). Debe sumar 100 en la oferta.' }] : []),
    { name: 'controla_cupo', label: 'Controlar cupos de este plan', type: 'checkbox' }, { name: 'cupo', label: 'Cupo anunciado', type: 'number', min: 0, integer: true, help: 'Vacío = sin tope' }, { name: 'cierra_el', label: 'Cierra el', type: 'date' },
    { name: 'nota', label: 'Nota', type: 'text', full: true, maxlength: 300 },
  ];
  const planesTabla = (o) => crudTable({
    table: 'offer_plans', rows: planesDe(o), canEdit: admin, addLabel: 'Agregar plan', fields: (row) => planFields(o, row), prepare: prepararPlan, defaults: { offer_id: o.id, matricula: 0, dias_congelamiento: 0, orden: planesDe(o).length + 1 }, itemName: (p) => p.nombre, pageSize: 50, dense: true,
    empty: { title: 'Esta oferta aún no tiene planes', text: 'Agrega los planes con su precio y meses.', example: '3 meses más 15 días · S/250 · 3.5 meses' },
    columns: [
      { key: 'nombre', label: 'Plan', render: (p) => h('div', {}, h('strong', {}, p.nombre), p.nota && h('div', { class: 'muted' }, p.nota)) },
      { key: 'precio', label: 'Precio', render: (p) => fmtSoles(p.precio) + (Number(p.matricula) ? ` + ${fmtSoles(p.matricula)} matrícula` : ''), nowrap: true },
      { key: 'meses', label: 'Meses', render: (p) => fmtDec(p.meses, p.meses % 1 ? 1 : 0) },
      { key: 'mes', label: 'Mes efectivo', sortable: false, render: (p) => h('span', {}, fmtSoles(mesEfectivo(p), 2), (!p.archivado && !p.excepcion_piso && validarPiso(p, P)) && h('div', {}, badge(`Bajo el piso de ${fmtSoles(piso)}`, 'rojo')), p.excepcion_piso && h('div', {}, badge('Excepción al piso', 'amarillo'))) , nowrap: true },
      { key: 'vs', label: `Frente a S/${ref}`, sortable: false, render: (p) => etiquetaVsReferencia(mesEfectivo(p), ref), nowrap: true },
      { key: 'dias_congelamiento', label: 'Congelamiento', sortable: false, render: (p) => (Number(p.dias_congelamiento) > 0 ? `${p.dias_congelamiento} días` : h('span', { class: 'muted' }, 'Sin congelamiento')) },
      { key: 'cupo', label: 'Cupo', render: (p) => (p.controla_cupo ? (p.cupo == null ? 'Sin tope' : p.cupo) : '—') },
      { key: 'condiciones', label: 'Condiciones', sortable: false, render: (p) => h('div', {}, p.archivado && badge('Archivado: solo historial', 'neutral'), p.solo_nuevos && badge('Solo clientes nuevos', 'neutral'), p.es_grupo && badge(`Por grupo: 2 personas S/${p.precios_grupo?.['2'] ?? '—'} · 3 personas S/${p.precios_grupo?.['3'] ?? '—'}`, 'neutral'), p.edad_minima && badge(`Desde los ${p.edad_minima} años (verificar edad con documento)`, 'neutral'), p.disponible_desde && badge(`Se vende desde el ${fmtDate(p.disponible_desde)}`, 'neutral'), p.fecha_fin_fija && badge(`Termina el ${fmtDate(p.fecha_fin_fija)}`, 'neutral')) },
      ...(admin ? [{ key: 'mezcla_pct', label: 'Mezcla', render: (p) => (p.mezcla_pct == null ? '—' : p.mezcla_pct + '%') }] : []),
    ],
  });
  const offerFields = [
    { name: 'nombre', label: 'Nombre de la oferta', type: 'text', required: true, full: true, maxlength: 200 },
    { name: 'fecha_inicio', label: 'Desde', type: 'date', required: true }, { name: 'fecha_fin', label: 'Hasta', type: 'date', required: true },
    { name: 'efecto_7pm', label: 'Efecto en las 7 pm', type: 'text', full: true }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true }, { name: 'activa', label: 'Oferta activa (el equipo solo la ve si está activa y dentro de sus fechas)', type: 'checkbox', default: true, full: true, help: 'Si la desmarcas, la oferta pasa a "Archivadas" sin perder nada. Si la reactivas, vuelve al final de la lista.' },
    { name: 'permanente', label: 'Siempre disponible (ignora las fechas: es el caso de los planes estándar)', type: 'checkbox', full: true }, { name: 'sobre_estandar', label: 'Campaña sobre los planes estándar (etiqueta y fechas: atribuye ventas y el regalo por renovar a tiempo)', type: 'checkbox', full: true },
    { name: 'exigir_inicio_en_vigencia', label: 'Exigir que el inicio caiga dentro de la vigencia', type: 'checkbox', full: true, help: 'Si lo activas, esta oferta solo se vende cuando la fecha de la venta y la fecha de inicio están entre "Desde" y "Hasta". Déjalo apagado en los planes estándar y en las campañas que solo ponen una etiqueta de fechas.' },
  ];
  const editarOferta = (o) => openForm({ title: o ? 'Editar oferta' : 'Agregar oferta', fields: offerFields, values: o || { activa: true }, onSubmit: async (v) => { if (v.fecha_fin < v.fecha_inicio) throw new Error('La fecha final debe ser después de la inicial.'); if (o) await app.db.update('offers', o.id, v); else await app.db.insert('offers', { ...v, numero: Math.max(0, ...D.offers.map((x) => x.numero)) + 1 }); toast('Guardado ✔'); app.route(); } });
  const reactivarOferta = async (o) => { try { await app.db.update('offers', o.id, { activa: true }); toast('Oferta reactivada ✔ · quedó al final de la lista.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const borrarOferta = async (o) => { if (!(await confirmDialog({ title: 'Borrar oferta', message: `¿Borrar la oferta "${o.nombre}" y todos sus planes?`, danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove('offers', o.id); toast('Oferta borrada.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };

  let cuerpo;
  if (tabActual === 'precios') {
    const nums = numeroVisible(D.offers);   // ronda 12: 1, 2, 3... entre las ofertas ACTIVAS (el número interno guardado no cambia)
    const tarjeta = (o) => card(null,
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, verFin && nums.get(o.id) ? `${nums.get(o.id)}. ${o.nombre}` : o.nombre, ' ', verFin && codigoLink(o.informe_ref, '(ver en el informe)'), o.activa === false && ' ', o.activa === false && badge('Desactivada', 'neutral'), o.permanente && ' ', o.permanente && badge('Siempre disponible', 'verde'), o.sobre_estandar && ' ', o.sobre_estandar && badge('Campaña sobre los planes estándar', 'neutral')), h('p', { class: 'muted' }, `${fmtDate(o.fecha_inicio)} al ${fmtDate(o.fecha_fin)}${verFin && o.efecto_7pm ? ' · Efecto en las 7 pm: ' + o.efecto_7pm : ''}`), o.exigir_inicio_en_vigencia && h('p', { class: 'muted', 'data-vigencia-exigida': '' }, '📅 Exige que la venta y el inicio caigan dentro de sus fechas.'), o.notas && h('p', {}, o.notas)),
        admin && h('div', { class: 'page-actions' }, o.activa === false && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => reactivarOferta(o) }, 'Reactivar'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editarOferta(o) }, 'Editar oferta'), h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrarOferta(o) }, 'Borrar oferta'))),
      planesTabla(o));
    const activas = ofertasActivas(D.offers), archivadas = ofertasArchivadas(D.offers);
    cuerpo = h('div', {},
      D.offers.length ? (activas.length ? activas.map(tarjeta) : h('p', { class: 'muted' }, 'No hay ofertas activas. Reactiva una desde "Archivadas" o agrega una nueva.')) : h('p', { class: 'muted' }, verFin ? 'No hay ofertas cargadas.' : 'Hoy no hay ofertas vigentes. Cuando empiece una, aparecerá aquí con sus planes y precios.'),
      verFin && archivadas.length ? h('details', { class: 'archivadas', 'data-archivadas': '' }, h('summary', {}, `📦 Archivadas (${archivadas.length})`), h('p', { class: 'muted' }, 'Ofertas desactivadas: ya no se venden, pero conservan su contenido y su historial. "Reactivar" la devuelve al final de la lista principal.'), archivadas.map(tarjeta)) : null);
  } else {
    const filas = D.offers.map((o) => {
      const fi = finDe(o) || {}, pl = planesDe(o);
      const calc = ingresoCalculado(pl, fi.inscritos_base);
      const mx = margenOferta(pl, fi.inscritos_base, costo);
      return { o, fi, calc, mx };
    });
    const tot = (k) => sum(filas, (r) => r.fi[k]);
    const editarFin = (r) => openForm({
      title: `Escenarios: ${r.o.nombre}`, intro: 'Los inscritos y el ingreso del informe son supuestos. Cámbialos cuando tengas datos reales.',
      fields: [{ name: 'inscritos_prudente', label: 'Inscritos, prudente', type: 'number', min: 0, integer: true }, { name: 'inscritos_base', label: 'Inscritos, base', type: 'number', min: 0, integer: true }, { name: 'inscritos_alto', label: 'Inscritos, alto', type: 'number', min: 0, integer: true },
        { name: 'ingreso_base', label: 'Ingreso esperado, base', type: 'money', min: 0 }, { name: 'margen_cedido', label: 'Margen cedido frente al precio estándar', type: 'money' }, { name: 'nota', label: 'Nota', type: 'textarea', rows: 2, full: true }],
      values: r.fi, onSubmit: async (v) => { if (r.fi.id) await app.db.update('offer_finance', r.fi.id, v); else await app.db.insert('offer_finance', { ...v, offer_id: r.o.id }); toast('Guardado.'); app.route(); },
    });
    cuerpo = h('div', {},
      card('Escenarios de inscritos, ingreso esperado y margen cedido', supuestoTag(true), h('p', { class: 'muted' }, 'Solo lo ven el administrador y el dueño. "Ingreso calculado" aparece cuando completas la mezcla de planes (debe sumar 100%). "Margen exacto" aparece cuando cargas el costo mensual por socio en Ajustes.'),
        dataTable({ rows: filas, pageSize: 10, columns: [
          { key: 'o', label: 'Oferta', render: (r) => etiquetaOferta(D.offers, r.o) },
          { key: 'p', label: 'Prudente / Base / Alto', sortable: false, render: (r) => `${r.fi.inscritos_prudente ?? '—'} / ${r.fi.inscritos_base ?? '—'} / ${r.fi.inscritos_alto ?? '—'}`, nowrap: true },
          { key: 'i', label: 'Ingreso esperado (base)', sortable: false, render: (r) => fmtSoles(r.fi.ingreso_base) },
          { key: 'c', label: 'Ingreso calculado', sortable: false, render: (r) => (r.calc == null ? h('span', { class: 'muted' }, 'Falta la mezcla') : fmtSoles(r.calc)) },
          { key: 'm', label: 'Margen cedido', sortable: false, render: (r) => (r.fi.margen_cedido == null ? '—' : fmtSoles(r.fi.margen_cedido)) },
          { key: 'x', label: 'Margen exacto', sortable: false, render: (r) => (r.mx == null ? h('span', { class: 'muted' }, costo == null ? 'Falta el costo' : 'Falta la mezcla') : fmtSoles(r.mx)) },
          ...(admin ? [{ key: 'a', label: '', sortable: false, render: (r) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editarFin(r) }, 'Editar') }] : []),
        ] }),
        h('div', { class: 'stat-row' }, h('span', {}, 'Total inscritos (prudente / base / alto)'), h('strong', {}, `${fmtInt(tot('inscritos_prudente'))} / ${fmtInt(tot('inscritos_base'))} / ${fmtInt(tot('inscritos_alto'))}`)),
        h('div', { class: 'stat-row' }, h('span', {}, 'Ingreso total esperado: informe (prudente / base / alto)'), h('strong', {}, `${fmtSoles(P.ingreso_total_prudente)} / ${fmtSoles(P.ingreso_total_base)} / ${fmtSoles(P.ingreso_total_alto)}`)),
        h('div', { class: 'stat-row' }, h('span', {}, 'Margen cedido total (sin segmento especial)'), h('strong', {}, fmtSoles(sum(filas.filter((r) => r.o.numero !== 4), (r) => r.fi.margen_cedido))))));
  }
  return h('div', {},
    pageHeader(verFin ? 'Ofertas y precios' : 'Ofertas vigentes', { actions: admin && tabActual === 'precios' ? [h('button', { type: 'button', class: 'btn btn-primary', onclick: () => editarOferta(null) }, '+ Agregar oferta')] : [],
      help: verFin ? 'Planes estándar (todo el año, con congelamiento), campañas y promociones con fechas y planes archivados (solo historial), cada uno con sus planes. El mes efectivo (precio ÷ meses) y el % frente a S/140 se calculan solos. Si algún plan baja del piso de precio, sale un aviso en rojo. El piso y el precio de referencia se cambian en Ajustes. Las ofertas se numeran 1, 2, 3... entre las activas y una oferta nueva va al final. Desactiva una con "Editar oferta" (o márcala como no activa) y pasa a "Archivadas"; el equipo deja de verla y puedes reactivarla cuando quieras.' : 'Aquí ves solo las ofertas que están corriendo hoy, con sus planes en orden (1, 3, 5, 7 y 12 meses) y su precio. Para inscribir a alguien usa "Inscripción o pago" en Mi día.' }),
    bajos.length ? h('div', { class: 'form-error', role: 'alert' }, `Aviso: ${bajos.length} plan(es) bajan del piso de ${fmtSoles(piso)} al mes: ${bajos.map((p) => p.nombre).join('; ')}.`) : null,
    verFin ? tabs([['precios', 'Ofertas y planes'], ['escenarios', 'Escenarios, ingreso y margen']], tabActual, (t) => { location.hash = '#/ofertas' + (t === 'escenarios' ? '?tab=escenarios' : ''); }) : null,
    cuerpo);
}
