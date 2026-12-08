// Resumen del día (equipo): para ver, casi en tiempo real, que lo que guardé llegó. Sin metas ni resultados de nadie.
//  - Lo que guardé hoy, con hora y estado ("Recibido", "Aprobado" o "Por corregir" con el comentario y un botón para corregir).
//  - Tarjeta de confirmación de cada inscripción o pago ("Guardada y recibida").
//  - Pendientes del día: conteos de las tomas configuradas y registro del día, hecho o pendiente (sin mostrar nombres).
//  - Caja de hoy: solo totales del día por medio de pago (de todo el equipo), sin nombres ni historial.
// Se actualiza sola: suscripción a sus propias filas (Realtime) y refresco de respaldo cada 30 segundos.
import { h, mount } from '../ui/dom.js';
import { pageHeader, card, estadoBadge, badge } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { fmtDayLong, fmtDateTime, fmtDate, tsToISO } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { MEDIOS_PAGO } from '../lib/socios.js';
import { configHoja, faltaHoy } from '../lib/hoja.js';
import { conservarVista } from '../ui/vista.js';
import { openModal, toast, friendlyError } from '../ui/modal.js';
import { diferenciaCaja, validarCierre, otrosMedios, ETIQUETA_CIERRE } from '../lib/caja-personal.js';
import { abrirRegistro, loadRef, REGISTROS, TABLAS_OPERATIVAS } from './formularios.js';

const hora = (ts) => String(fmtDateTime(ts)).split(' ').slice(1).join(' ');
const TABLAS_VIVAS = ['kpi_entries', 'prospects', 'cash_closings', 'memberships', 'member_contacts', 'task_updates', 'members', 'change_requests'];

export default async function resumenDia(app) {
  const yo = app.user.id;
  const cuerpo = h('div', {});
  const estado = h('p', { class: 'muted', id: 'ultima-act', role: 'status' }, 'Cargando…');
  let vivo = true, reintento = null;

  async function cargar() {
    const hoy = app.hoy();
    const [D, ref, dia, cj, cierres] = await Promise.all([loadTables(app.db, Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, {}]))), loadRef(), app.db.rpc('resumen_dia', { p_hoy: hoy }),
      app.db.rpc('caja_dia', { p_fecha: hoy }), app.db.list('cash_closings', { order: [['fecha', 'desc']], limit: 8 })]);
    const propios = TABLAS_OPERATIVAS.flatMap((t) => D[t].filter((r) => r.creado_por === yo && tsToISO(r.creado_en) === hoy).map((r) => ({ ...r, _t: t })));
    propios.sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
    return { hoy, ref, dia, propios, cj, cierres };
  }
  /** Cerrar MI caja: escribo el efectivo contado, veo la diferencia y confirmo. Después no se agregan ni editan cobros de ese día (solo el admin reabre). */
  function cerrarMiCaja(cj, hoy, refrescar) {
    const contado = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', id: 'cierre-contado', 'aria-describedby': 'cierre-dif' });
    const nota = h('input', { type: 'text', maxlength: 200, id: 'cierre-nota', placeholder: 'Opcional: por qué hay diferencia, por ejemplo' });
    const dif = h('p', { id: 'cierre-dif', role: 'status', class: 'cierre-dif' });
    const error = h('div', { class: 'form-error', role: 'alert', hidden: true, id: 'cierre-error' });
    contado.addEventListener('input', () => {
      if (contado.value === '') { dif.textContent = ''; return; }
      const d = diferenciaCaja(cj.efectivo_registrado, contado.value);
      dif.textContent = d === 0 ? '✔ Cuadra: no hay diferencia.' : d > 0 ? `⚠ Sobran ${fmtSoles(d, 2)} frente a lo registrado.` : `⚠ Faltan ${fmtSoles(-d, 2)} frente a lo registrado.`;
    });
    const otros = otrosMedios(cj);
    openModal({ title: 'Cerrar mi caja de hoy', size: 'md', content: h('div', {},
      h('p', { id: 'cierre-registrado' }, 'Efectivo registrado: ', h('strong', {}, fmtSoles(cj.efectivo_registrado, 2)), ` (cobros en efectivo y pases de día de hoy, solo los tuyos).`),
      otros.length ? h('p', { class: 'muted' }, 'Otros medios (solo informativo, no se cuenta): ' + otros.map((m) => `${MEDIOS_PAGO[m.medio] || m.medio} ${fmtSoles(m.total, 2)}`).join(' · ')) : null,
      h('div', { class: 'field' }, h('label', { for: 'cierre-contado' }, 'Efectivo que contaste'), h('div', { class: 'money' }, h('span', { 'aria-hidden': 'true' }, 'S/'), contado)), dif,
      h('div', { class: 'field' }, h('label', { for: 'cierre-nota' }, 'Nota'), nota),
      h('p', { class: 'muted' }, 'Después de cerrar no se agregan ni editan cobros de hoy. Solo el administrador puede reabrir la caja.'), error),
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Cerrar mi caja', variant: 'primary', onClick: async (close) => {
      const msg = validarCierre({ fecha: hoy, hoy, contado: contado.value }); error.hidden = !msg; error.textContent = msg || '';
      if (msg) return;
      try { await app.db.rpc('cerrar_caja', { p_fecha: hoy, p_contado: Number(contado.value), p_nota: nota.value.trim() || null }); toast('Guardado ✔ · tu caja de hoy quedó cerrada.'); close(); refrescar(); }
      catch (e) { error.hidden = false; error.textContent = 'No se cerró. ' + friendlyError(e); }
    } }] });
  }
  /** Tarjeta "Mi caja de hoy": SOLO lo mío (la otra persona no ve mi caja ni yo la suya). */
  function tarjetaMiCaja({ hoy, dia, cj, cierres }, refrescar) {
    const caja = dia.caja || [];
    const totalCaja = caja.reduce((a, c) => a + Number(c.total || 0), 0), cobros = caja.reduce((a, c) => a + Number(c.cobros || 0), 0);
    const cierre = cj.cierre, cerrada = cj.cerrada;
    const estadoCierre = cerrada
      ? h('p', { class: 'hoy-falta ok', id: 'caja-estado', role: 'status' }, h('strong', {}, '✔ Tu caja de hoy está cerrada. '), cierre.tipo === 'automatico' ? ETIQUETA_CIERRE.automatico : `Contaste ${fmtSoles(cierre.efectivo_contado, 2)} · diferencia ${(Number(cierre.diferencia) > 0 ? '+' : '') + fmtSoles(cierre.diferencia, 2)}${Number(cierre.diferencia) === 0 ? ' ✔' : ' ⚠'}.`)
      : h('p', { class: 'muted', id: 'caja-estado' }, cierre?.estado === 'reabierta' ? '↺ El administrador reabrió tu caja de hoy: ciérrala de nuevo cuando termines.' : 'Tu caja de hoy sigue abierta. Si no la cierras, se cierra sola a las 00:00 sin diferencia.');
    return card('Mi caja de hoy', h('p', { class: 'muted' }, 'Solo lo que tú cobraste hoy. "Por revisar" es lo que el administrador aún no aprueba.'),
      caja.length ? h('div', {}, caja.map((c) => h('div', { class: 'stat-row', 'data-medio': c.medio }, h('span', {}, `${MEDIOS_PAGO[c.medio] || c.medio} · ${c.cobros} cobro${c.cobros === 1 ? '' : 's'}`, Number(c.por_revisar) > 0 && h('div', { class: 'muted' }, `recibido, por revisar: ${fmtSoles(c.por_revisar, 2)}`)), h('strong', {}, fmtSoles(c.total, 2)))),
        h('div', { class: 'stat-row' }, h('strong', {}, `Total · ${cobros} cobro${cobros === 1 ? '' : 's'}`), h('strong', { id: 'caja-total' }, fmtSoles(totalCaja, 2))), Number(cj.matricula || 0) > 0 ? h('div', { class: 'stat-row muted', id: 'caja-matricula' }, h('span', {}, 'De lo cual matrícula'), h('span', {}, fmtSoles(cj.matricula, 2))) : null) : h('p', { class: 'muted' }, 'Todavía no cobraste nada hoy.'),
      h('div', { class: 'stat-row', id: 'caja-pases' }, h('span', {}, `Pases de día: ${dia.pases_hoy?.n || 0}`, h('div', { class: 'muted' }, 'línea aparte: no son membresías ni indicadores')), h('strong', {}, fmtSoles(dia.pases_hoy?.total || 0, 2))),
      h('div', { class: 'stat-row', id: 'caja-efectivo' }, h('span', {}, 'Efectivo registrado hoy (cobros + pases)'), h('strong', {}, fmtSoles(cj.efectivo_registrado, 2))),
      estadoCierre,
      !cerrada ? h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-primary', id: 'cerrar-caja', 'data-cerrar-caja': '', onclick: () => cerrarMiCaja(cj, hoy, refrescar) }, 'Cerrar mi caja')) : null,
      cierres.length ? h('details', { class: 'cierres-previos' }, h('summary', {}, 'Mis cierres anteriores'), h('ul', { class: 'checklist' }, cierres.map((c) => h('li', { 'data-cierre-previo': c.fecha }, h('span', { style: { flex: 1 } }, fmtDate(c.fecha), ' · efectivo registrado ', fmtSoles(c.efectivo_registrado, 2), c.tipo === 'automatico' ? ' · ' + ETIQUETA_CIERRE.automatico : ` · contado ${fmtSoles(c.efectivo_contado, 2)} · diferencia ${fmtSoles(c.diferencia, 2)}`), c.estado === 'reabierta' ? badge('↺ Reabierta', 'amarillo') : badge(c.tipo === 'automatico' ? '⚙ Automático' : '✔ Manual', c.tipo === 'automatico' ? 'amarillo' : 'verde'))))) : null);
  }
  function pintar({ hoy, ref, dia, propios, cj, cierres }) {
    const refrescar = () => actualizar(true);
    const falta = faltaHoy(configHoja(app.params), hoy, { seguimientoHoy: dia.seguimiento_hoy, conTomas: false });   // solo lo que falta de la hoja de hoy, sin nombres ni resultados
    const memb = propios.filter((r) => r._t === 'memberships');
    // Ronda 5: el conteo por hora ya no es del equipo (lo cargan el administrador y los instructores a mano)
    const pendHoy = [['Registro del día', dia.registro_dia]];
    const porTipo = TABLAS_OPERATIVAS.map((t) => [t, propios.filter((r) => r._t === t)]).filter(([, rs]) => rs.length);
    mount(cuerpo,
      h('p', { class: ['hoy-falta', falta.length ? 'falta' : 'ok'], id: 'hoy-falta', role: 'status' }, falta.length ? [h('strong', {}, 'Hoy falta: '), falta.join(' · ')] : h('strong', {}, 'La hoja de hoy está completa ✔')),
      memb.length ? card('Inscripciones y pagos que guardaste hoy', h('div', { class: 'confirm-grid' }, memb.map((r) => h('article', { class: ['confirm-card', 'est-' + r.estado], 'data-confirm': r.id },
        h('strong', {}, REGISTROS.memberships.describe(r, ref).split(' · ')[0]), h('div', {}, ref.planById.get(r.plan_id)?.nombre || 'Plan'), h('div', { class: 'kpi-value' }, fmtSoles(r.monto_cobrado, Number.isInteger(Number(r.monto_cobrado)) ? 0 : 2)),
        h('div', { class: 'muted' }, `${MEDIOS_PAGO[r.medio_pago] || ''} · ${hora(r.creado_en)}`), h('div', { class: 'confirm-ok' }, '✔ Guardada y recibida'), estadoBadge(r.estado, true),
        r.estado === 'rechazado' && h('div', { class: 'trend-down' }, 'Motivo: ', r.comentario_revision || '—'))))) : null,
      card('Lo que guardé hoy', porTipo.length ? porTipo.map(([t, rs]) => h('div', { class: 'dia-grupo' }, h('h3', {}, REGISTROS[t].label, ' ', badge(String(rs.length), 'neutral')),
        h('ul', { class: 'checklist' }, rs.map((r) => h('li', {}, h('div', { style: { flex: 1 } }, REGISTROS[t].describe(r, ref), h('div', { class: 'muted' }, 'Guardado a las ', hora(r.creado_en)), r.estado === 'rechazado' && h('div', { class: 'trend-down' }, 'Por corregir: ', r.comentario_revision || '—')),
          estadoBadge(r.estado, true), ['pendiente', 'rechazado'].includes(r.estado) && !['members', 'member_contacts', 'evidence_files'].includes(t) && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrirRegistro(t, { existing: r, ref, onDone: refrescar }) }, r.estado === 'rechazado' ? 'Corregir' : 'Editar')))))) : h('p', { class: 'muted' }, 'Todavía no guardaste nada hoy. Lo que guardes aparecerá aquí en unos segundos.')),
      h('div', { class: 'grid grid-2' },
        card('Pendientes del día', h('p', { class: 'muted' }, 'Se marcan hechos aunque los haya hecho otra persona del equipo.'), h('ul', { class: 'checklist' }, pendHoy.map(([l, ok]) => h('li', { 'data-pend': l }, h('span', { class: ok ? 'trend-up' : 'trend-down', 'aria-hidden': 'true' }, ok ? '✔' : '○'), h('span', { style: { flex: 1 } }, l), ok ? badge('Hecho', 'verde') : badge('Pendiente', 'amarillo'))))),
        tarjetaMiCaja({ hoy, dia, cj, cierres }, refrescar)));
    estado.textContent = `${fmtDayLong(hoy)} · Última actualización: ${new Date().toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false })}`;
  }
  async function actualizar(mostrarError) {
    if (!vivo) return;
    try { const datos = await cargar(); if (!vivo) return; conservarVista(cuerpo, () => pintar(datos), { valores: true }); } catch (e) { if (mostrarError) estado.textContent = 'No se pudo actualizar. Se reintentará solo.'; }
  }
  const baja = app.db.subscribe ? app.db.subscribe(TABLAS_VIVAS, () => actualizar(false)) : null;
  const timer = setInterval(() => actualizar(false), 30000);
  app.refrescarVista = () => actualizar(false);
  app.limpiarVista = () => { vivo = false; clearInterval(timer); baja && baja(); app.limpiarVista = null; };
  await actualizar(true);
  return h('div', {}, pageHeader('Resumen del día', { help: 'Sirve para confirmar que lo que guardaste llegó y ver tu caja de hoy. Se actualiza solo cada vez que algo cambia (y cada 30 segundos). No muestra metas, caja ni resultados de nadie más.' }), estado, cuerpo);
}
