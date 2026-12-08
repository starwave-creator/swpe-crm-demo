// Visitantes: personas que pagan un pase de día (sin membresía). No son prospectos ni cuentan en los seis indicadores: se trabajan aparte.
// "Viene seguido" lo calcula UNA sola función (lib/visitantes.js en el demo, public.viene_seguido en Supabase, con prueba de equivalencia).
import { h } from '../ui/dom.js';
import { pageHeader, card, dataTable, badge, tabs } from '../ui/table.js';
import { confirmDialog, toast } from '../ui/modal.js';
import { fmtDate } from '../lib/dates.js';
import { celularBonito } from '../lib/celular.js';
import { FILTROS_VISITANTES, filtrarVisitantes, avisoSocioPorCelular, cajaPases, configVisitantes } from '../lib/visitantes.js';
import { fmtSoles } from '../lib/money.js';
import { loadRef, abrirRegistro } from './formularios.js';
import { abrirAltaSocio } from './_socios-forms.js';
import { tabsState, ayudaItem } from './_common.js';

export default async function visitantes(app, q) {
  const hoy = app.hoy();
  const ref = await loadRef();
  const cfg = configVisitantes(app.params);
  const lista = (await app.db.rpc('visitantes', { p_hoy: hoy })).map((v) => ({ celular: v.celular9, nombre: v.nombre, pases: Number(v.pases), ultimo: v.ultimo, vieneSeguido: !!v.viene_seguido, autoriza: !!v.autoriza_novedades, convertido: !!v.convertido }));
  const filtro = tabsState(FILTROS_VISITANTES, 'seguido');
  const go = (f) => { location.hash = '#/visitantes?tab=' + f; };
  const filas = filtrarVisitantes(lista, filtro, hoy);
  const hoyCaja = cajaPases(ref.day_passes, hoy);

  async function convertir(v) {
    const aviso = avisoSocioPorCelular(ref.filasSocios, v.celular);
    if (aviso && !(await confirmDialog({ title: 'Ese número ya es de un socio', message: `${aviso.mensaje}${aviso.sugerirReactivacion ? ' Como es ex socio, conviene una reactivación: búscalo en Socios y registra su inscripción o pago.' : ''} ¿Quieres crear un socio nuevo de todos modos?`, confirmLabel: 'Crear de todos modos' }))) return;
    const limpio = v.nombre.replace(/\s*\(demo\)\s*$/, '');
    const [nombres, ...resto] = limpio.split(' ');
    abrirAltaSocio({ ref, prefill: { nombres, apellidos: resto.join(' '), celular: v.celular, autoriza_novedades: v.autoriza }, onDone: async (m) => {
      try { await app.db.rpc('convertir_pase_en_socio', { p_celular: v.celular, p_member: m.id }); } catch (e) { toast('El socio se creó, pero no se pudo marcar el pase como convertido.', 'error'); }
      app.route();
    } });
  }
  const tabla = dataTable({
    rows: filas, pageSize: 20, caption: 'Visitantes con pase de día',
    empty: { title: filtro === 'seguido' ? `Nadie viene seguido todavía (${cfg.veces} pases en ${cfg.dias} días)` : 'No hay visitantes en esta lista', text: 'Cuando alguien pague un pase de día y lo anotes, aparecerá aquí.', example: 'Ana Pérez, 987 654 321, 3 pases en 30 días: "Viene seguido".' },
    columns: [
      { key: 'nombre', label: 'Nombre', render: (v) => h('strong', {}, v.nombre) },
      { key: 'celular', label: 'Celular', render: (v) => celularBonito(v.celular), nowrap: true },
      { key: 'pases', label: 'Pases', tipo: 'numero' },
      { key: 'ultimo', label: 'Último pase', render: (v) => fmtDate(v.ultimo), tipo: 'fecha', nowrap: true },
      { key: 'vieneSeguido', label: 'Viene seguido', valor: (v) => (v.vieneSeguido ? 1 : 0), tipo: 'numero', render: (v) => (v.vieneSeguido ? badge('★ Viene seguido', 'verde', `${cfg.veces} o más pases en los últimos ${cfg.dias} días`) : badge('— No todavía', 'neutral')) },
      { key: 'autoriza', label: 'Novedades', valor: (v) => (v.autoriza ? 1 : 0), tipo: 'numero', render: (v) => (v.autoriza ? 'Sí acepta' : 'No ha aceptado') },
      { key: '_a', label: '', sortable: false, class: 'right', render: (v) => (v.convertido ? badge('✔ Ya es socio', 'info') : h('button', { type: 'button', class: 'btn btn-sm', 'data-convertir': v.celular, onclick: () => convertir(v) }, 'Convertir en socio')) },
    ],
  });
  const conteo = (f) => filtrarVisitantes(lista, f, hoy).length;
  return h('div', {},
    pageHeader('Visitantes (pases de día)', { help: `Personas que pagan un día suelto (${fmtSoles(Number(app.params.precio_pase_dia ?? 10))}) sin membresía. Se anotan aparte: no son consultas ni entran a los seis indicadores. Quien viene seguido (${cfg.veces} pases en ${cfg.dias} días) y aceptó recibir novedades pasa a la cola de contactos para ofrecerle un plan.`,
      actions: [h('button', { type: 'button', class: 'btn btn-primary', 'data-nuevo-pase': '', onclick: () => abrirRegistro('day_passes', { ref, onDone: () => app.route() }) }, '+ Pase de día'), h('a', { class: 'btn', href: '#/cola' }, 'Cola de contactos')] }),
    card(null, h('p', { id: 'caja-pases-hoy' }, h('strong', {}, `Pases de día de hoy: ${hoyCaja.n}, ${fmtSoles(hoyCaja.total, 2)}`), ' ', h('span', { class: 'muted' }, '(línea de caja aparte del Registro del día; no se mezcla con membresías)'))),
    tabs(FILTROS_VISITANTES.map(([k, l]) => [k, `${l} (${conteo(k)})`]), filtro, go),
    card(null, tabla, ayudaItem('Un pase de día no es un prospecto: no cuenta como consulta, visita ni inscripción.', '3.2')));
}
