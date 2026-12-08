// Socios: la base de datos de socios, el corazón de la renovación (informe 2.1 y 3.1).
// Estados (los decide UNA sola función, estadoSocio en lib/socios.js): vigente (verde), por vencer (rojo), vencido (violeta), ex socio (gris plomo), pendiente (ámbar).
// El DNI completo solo lo ve el administrador (la base nunca lo envía al dueño ni al equipo).
// Listas de contacto: Por vencer, Ex socios y 60 años o más, con WhatsApp y consentimiento (Ley 29733, informe 1.8).
import { h } from '../ui/dom.js';
import { resaltarFoco } from '../ui/foco.js';
import { pageHeader, card, dataTable, badge } from '../ui/table.js';
import { openModal, confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { openForm } from '../ui/form.js';
import { loadTables } from '../data/index.js';
import { bloqueDiferido } from '../ui/esqueleto.js';
import { fmtDate, fmtDay, fmtDateTime, tsToISO } from '../lib/dates.js';
import { celular9 } from '../lib/celular.js';
import { fmtSoles } from '../lib/money.js';
import { edadEn, armarFilasSocios, filtrarSocios, FILTROS_SOCIOS, contarEstados, contadoresPestanas, DESDE_EX, ESTADOS, nombreCompleto, dniOculto, celularCorto, celularOSinNumero, puedeContactar, contadorContactos, TIPOS_MEMBRESIA, MEDIOS_PAGO, TIPOS_CONTACTO, esAdultoMayor } from '../lib/socios.js';
import { numeroVisible } from '../lib/whatsapp.js';
import { abrirRegistro, loadRef } from './formularios.js';
import { abrirAltaSocio, abrirCorreccion } from './_socios-forms.js';
import { abrirInscripcionGrupo } from './_inscripcion-grupo.js';
import { abrirImportacion, exportarSocios } from './_socios-importar.js';
import { puedeCongelar, ajusteReactivacion, validarDiasCongelamiento, congeladaHoy, textoDerecho } from '../lib/congelamiento.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const COLOR_TXT = { verde: 'Activo', rojo: 'Atención', gris: 'Sin membresía' };

export default async function socios(app, q) {
  const admin = app.isAdmin(), owner = app.isOwner(), staff = app.isStaff();
  const hoy = app.hoy(), dpv = Number(app.params.dias_por_vencer ?? 10), tope = admin ? null : Number(app.params.tope_diario_persona ?? 20);   // ronda 6: el tope es por persona; el admin no tiene
  // Al abrir solo se piden los socios, sus contactos y sus membresías; los planes, los canales y los congelamientos se piden cuando se abre una ficha o un formulario (y se comparten con el resto de la sesión).
  let contactadosHoy = 0, topeHoy = tope;   // el dueño no ve el contador de contactos, así que no necesita ni pide nada para calcularlo
  const bContador = bloqueDiferido();
  const pContador = owner ? Promise.resolve() : (async () => { try { const dc = await app.db.rpc('datos_cola', { p_hoy: hoy }); contactadosHoy = admin ? Number(dc.contactados_hoy || 0) : dc.reservas.filter((r) => r.usuario_id === app.user.id && ['activa', 'trabajada'].includes(r.estado) && (r.modo || 'normal') === 'normal').length;
    const o = (dc.topes_hoy || []).find((t) => t.persona_id === app.user.id); if (o) topeHoy = Number(o.tope); } catch { /* sin cola: queda el resumen del día */ try { contactadosHoy = Number((await app.db.rpc('resumen_dia', { p_hoy: hoy })).contactos_hoy || 0); } catch { /* sin resumen */ } } })();
  // Rendimiento 2: todo sale a la vez (los socios, sus contactos y el DNI —en una sola petición por lote—, las membresías y el contador de hoy); antes cada lectura esperaba a la anterior. Los socios se piden con su orden
  // por apellido (texto: se ordena con la intercalación de la base) y el contador de contactos se pinta cuando llega, sin frenar la lista.
  const [D, mp] = await Promise.all([loadTables(app.db, { members: { order: ['apellidos'] }, member_contacts: {}, ...(admin ? { member_dni: {} } : {}) }), app.db.rpc('membresias_publicas')]);
  const dnis = new Map(admin ? D.member_dni.map((d) => [d.member_id, d.dni]) : []);
  const todas = armarFilasSocios(D.members, mp, D.member_contacts, hoy, dpv);
  const porId = new Map(todas.map((f) => [f.socio.id, f]));
  const filtro = FILTROS_SOCIOS.some(([k]) => k === q.filtro) ? q.filtro : 'todos';
  const texto = q.texto || '';
  const desde = DESDE_EX.some(([k]) => k === q.desde) ? q.desde : 'todos';
  const refrescar = () => app.route();
  const go = (patch) => { const p = new URLSearchParams({ filtro, texto, desde, ...patch }); [...p.keys()].forEach((k) => (!p.get(k) || (k === 'filtro' && p.get(k) === 'todos') || (k === 'desde' && p.get(k) === 'todos')) && p.delete(k)); location.hash = '#/socios' + (p.toString() ? '?' + p : ''); };
  const nt = norm(texto), dig = texto.replace(/\D/g, '');
  let filas = filtrarSocios(todas, filtro, hoy, { desde }).filter((f) => !texto || norm(nombreCompleto(f.socio)).includes(nt) || (dig.length >= 3 && String(f.socio.celular || '').replace(/\D/g, '').includes(dig)) || (dig.length >= 4 && (f.socio.dni_ultimos4 === dig || String(dnis.get(f.socio.id) || '').startsWith(dig))));
  const ORDEN = { por_vencer: 0, vencido: 1, pendiente: 2, congelado: 3, vigente: 4, sin_membresia: 5, ex_socio: 6 };
  // dentro de cada estado: lo que vence pronto (el más cercano arriba), lo vencido más reciente arriba, los ex socios por fecha
  const urg = (f) => (f.est.clave === 'ex_socio' ? -Date.parse(f.est.desde || '1970-01-01') / 864e5 : f.est.dias == null ? 1e9 : f.est.dias >= 0 ? f.est.dias : -f.est.dias);
  const estadoChip = (e) => h('span', { class: ['badge', 'est-' + e.color], title: e.etiqueta }, h('span', { 'aria-hidden': 'true' }, e.icono + ' '), e.etiqueta === e.texto ? e.texto : e.etiqueta + ' · ' + e.texto);
  filas.sort((a, b) => (ORDEN[a.est.clave] - ORDEN[b.est.clave]) || (urg(a) - urg(b)) || (a.socio.apellidos < b.socio.apellidos ? -1 : 1));

  const planDe = (f) => f.est.membresia?.plan || '';

  // ---------------------------------------------------------------- contactar por WhatsApp
  const tipoPara = (f) => (filtro === 'adulto_mayor' ? 'campana' : f.est.clave === 'ex_socio' ? 'reactivacion' : 'renovacion');   // Ex socio: reactivación; por vencer y vencido: renovación
  // Ronda 4: ya no se le escribe a nadie desde aquí; los contactos se trabajan en la Cola de contactos, que reserva a la persona y respeta el tope compartido.
  // Ronda 10: se quitó el botón "Ir a la cola" de la ficha y de cada fila; solo queda la etiqueta "No contactar" cuando no se le puede escribir.
  const etiquetaNoContactar = (f) => {
    const tipo = tipoPara(f), chk = puedeContactar(f.socio, tipo);
    if (!chk.ok) return h('span', { class: 'badge badge-rojo', title: chk.motivo }, '🚫 No contactar');
    return null;
  };

  // ---------------------------------------------------------------- congelamiento (ronda 10)
  // La base hace valer las reglas (un solo uso, solo con derecho, no con segunda cuota sin pagar, el dueño no registra); aquí se explican en palabras simples.
  const addDiasISO = (iso, n) => (iso ? new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10) : iso);
  function abrirCongelar(f, puede) {
    const m = puede.membresia;
    openForm({
      title: `Congelar la membresía de ${f.socio.nombres}`, size: 'md',
      intro: `Se congela desde hoy y el vencimiento se corre esos días. Tiene derecho a hasta ${puede.maximo} día${puede.maximo === 1 ? '' : 's'}. Solo se puede congelar UNA vez por membresía: aunque use menos días, no se vuelve a congelar, y los días que no use se pierden. No se congela si debe una segunda cuota.`,
      fields: [
        { name: 'dias', label: `Cuántos días (de 1 a ${puede.maximo})`, type: 'number', integer: true, min: 1, max: puede.maximo, required: true, default: puede.maximo, validate: (v) => validarDiasCongelamiento(v, puede.maximo) || '' },
        { name: 'motivo', label: 'Motivo (obligatorio)', type: 'textarea', rows: 2, maxlength: 200, required: true, full: true, placeholder: 'Ejemplo: viaje por trabajo, lesión' }],
      submitLabel: 'Congelar',
      onSubmit: async (v) => {
        const msg = validarDiasCongelamiento(v.dias, puede.maximo); if (msg) throw new Error(msg);
        const r = await app.db.rpc('congelar_membresia', { p_membership_id: m.id, p_dias: Number(v.dias), p_motivo: String(v.motivo || '').trim(), p_hoy: hoy });
        toast(`Guardado ✔ · congelada ${r.dias} día${r.dias === 1 ? '' : 's'}: vuelve el ${fmtDate(r.vuelve)} y vence el ${fmtDate(r.nueva_fin)}.`); refrescar();
      },
    });
  }
  async function reactivarAhora(f) {
    const m = congeladaHoy(f.membresias, hoy); if (!m) return;
    const fr = (await app.db.list('membership_freezes')).find((c) => c.membership_id === m.id); if (!fr) return;
    const aj = ajusteReactivacion({ fin: m.fecha_fin, dias: fr.dias, desde: fr.fecha_inicio, hoy });
    if (!(await confirmDialog({ title: 'Reactivar ahora', message: `${nombreCompleto(f.socio)} vuelve hoy. Usó ${aj.diasUsados} de ${fr.dias} días: el vencimiento pasa del ${fmtDate(m.fecha_fin)} al ${fmtDate(aj.nuevaFin)} y los ${aj.diasPerdidos} días que no usó se pierden. No se podrá volver a congelar esta membresía.`, confirmLabel: 'Sí, reactivar' }))) return;
    try { await app.db.rpc('reactivar_congelamiento', { p_membership_id: m.id, p_hoy: hoy }); toast('Guardado ✔ · el socio vuelve hoy como activo.'); refrescar(); } catch (e) { toast(friendlyError(e), 'error'); }
  }
  // Solo el administrador corrige los días de una membresía puntual (y solo si no se usaron); queda en el Historial de cambios.
  function corregirDias(m, cerrarFicha) {
    openForm({ title: 'Días de congelamiento de esta membresía', intro: 'Se copian del plan al vender la membresía; aquí corriges solo esta. Si ya se usó el congelamiento, no se puede cambiar. El cambio queda en el Historial de cambios.',
      fields: [{ name: 'dias', label: 'Días de congelamiento (0 = sin congelamiento)', type: 'number', integer: true, min: 0, required: true }], values: { dias: m.dias_congelamiento_derecho ?? 0 }, submitLabel: 'Guardar',
      onSubmit: async (v) => { const n = Number(v.dias); if (!Number.isInteger(n) || n < 0) throw new Error('Escribe un número entero de 0 en adelante.'); await app.db.update('memberships', m.id, { dias_congelamiento_derecho: n }); toast('Guardado ✔ · días de congelamiento corregidos.'); cerrarFicha(); refrescar(); } });
  }

  // ---------------------------------------------------------------- ficha
  async function abrirFicha(f) {
    const s = f.socio;
    const ms = admin || owner ? await app.db.list('memberships', { eq: { member_id: s.id }, order: [['fecha_inicio', 'desc']] }) : f.membresias.slice().sort((a, b) => (a.fecha_inicio < b.fecha_inicio ? 1 : -1));
    const cs = D.member_contacts.filter((c) => c.member_id === s.id).sort((a, b) => (a.fecha_hora < b.fecha_hora ? 1 : -1));
    const rec = s.recomendado_por ? D.members.find((x) => x.id === s.recomendado_por) : null;
    const [congelamientos, planes] = await Promise.all([app.db.list('membership_freezes'), app.db.list('offer_plans')]);   // solo se piden al abrir una ficha
    const fz = congelamientos.filter((c) => c.member_id === s.id).sort((a, b) => (a.fecha_inicio < b.fecha_inicio ? 1 : -1));
    const diasUsados = (c) => ajusteReactivacion({ fin: c.fecha_fin_prevista, dias: c.dias, desde: c.fecha_inicio, hoy: c.fecha_fin_real }).diasUsados;
    // ronda 16A: el historial de la cola (cómo salió cada atención, su próximo contacto y su nota); el dueño no lo ve (no usa la cola)
    let notasCola = [], etiquetasRes = new Map();
    if (!owner && s.celular) { try { notasCola = await app.db.rpc('notas_contacto', { p_celular9: celular9(s.celular) }); etiquetasRes = new Map((await loadRef()).catalogs.filter((c) => c.tipo === 'resultado_contacto').map((c) => [c.clave, c.etiqueta])); } catch { notasCola = []; } }
    const dato = (k, v) => h('div', { class: 'stat-row' }, h('span', {}, k), h('strong', {}, v ?? '—'));
    const cerrar = () => modal.close();
    const accion = (label, fn, cls = '') => h('button', { type: 'button', class: ['btn btn-sm', cls], onclick: fn }, label);
    const ref = () => loadRef();
    const puede = puedeCongelar({ socio: s, membresias: f.membresias, hoy, params: app.params });
    const barra = h('div', { class: 'btn-row' },
      !owner && accion('Inscripción o pago', async () => { cerrar(); abrirRegistro('memberships', { ref: await ref(), prefill: { member_id: s.id, tipo: f.est.clave === 'sin_membresia' ? 'inscripcion_nueva' : 'renovacion' }, onDone: refrescar }); }, 'btn-primary'),
      !owner && s.celular && etiquetaNoContactar(f),
      !owner && puede.ok && accion('Congelar', () => { cerrar(); abrirCongelar(f, puede); }),
      !owner && f.est.clave === 'congelado' && accion('Reactivar ahora', () => { cerrar(); reactivarAhora(f); }),
      staff && accion('Pedir corrección', () => { cerrar(); abrirCorreccion({ socio: s, onDone: refrescar }); }),
      admin && accion('Editar', async () => { cerrar(); abrirRegistro('members', { existing: s, ref: await ref(), onDone: refrescar }); }),
      admin && accion(s.situacion === 'baja' ? 'Reactivar socio' : 'Dar de baja', async () => {
        const baja = s.situacion !== 'baja';
        if (!(await confirmDialog({ title: baja ? 'Dar de baja' : 'Reactivar socio', message: baja ? `¿Dar de baja a ${nombreCompleto(s)}? Su historial se conserva.` : `¿Volver a marcar activo a ${nombreCompleto(s)}?`, confirmLabel: baja ? 'Sí, dar de baja' : 'Sí, reactivar' }))) return;
        try { await app.db.update('members', s.id, { situacion: baja ? 'baja' : 'activo', fecha_baja: baja ? hoy : null }); toast('Guardado ✔'); cerrar(); refrescar(); } catch (e) { toast(friendlyError(e), 'error'); }
      }),
      admin && accion('Borrar definitivamente', async () => {
        if (!(await confirmDialog({ title: 'Borrar socio', message: `¿Borrar a ${nombreCompleto(s)} y todas sus membresías y contactos? No se puede deshacer; queda registrado en el Historial de cambios. Si solo dejó de venir, mejor usa "Dar de baja".`, danger: true, confirmLabel: 'Sí, borrar definitivamente' }))) return;
        try { await app.db.remove('members', s.id); toast('Guardado ✔ · socio borrado (queda en el historial).'); cerrar(); refrescar(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'btn-danger'));
    const modal = openModal({
      title: nombreCompleto(s), size: 'lg',
      content: h('div', {},
        h('p', {}, estadoChip(f.est), ' ', f.est.pendienteSocio && badge('Socio pendiente de revisión', 'amarillo'), ' ', f.est.pendienteMembresia && badge('Membresía pendiente de revisión', 'amarillo'), ' ', f.est.fin && h('span', { class: 'muted' }, `Vence el ${fmtDate(f.est.fin)}`)),
        barra,
        h('div', { class: 'grid grid-2', style: { marginTop: '.75rem' } },
          h('div', {}, h('h3', {}, 'Datos'), dato('DNI', admin ? (dnis.get(s.id) || dniOculto(s.dni_ultimos4)) : dniOculto(s.dni_ultimos4)), dato('Nacimiento', s.fecha_nacimiento ? `${fmtDate(s.fecha_nacimiento)} (${edadEn(s.fecha_nacimiento, hoy)} años)` : '—'), dato('Celular', celularOSinNumero(s.celular)), dato('Correo', s.correo), dato('Distrito', s.distrito),
            dato('Contacto de emergencia', [s.contacto_emergencia_nombre, celularCorto(s.contacto_emergencia_celular)].filter(Boolean).join(' · ') || '—'), dato('Cómo llegó', s.como_llego), dato('Lo recomendó', rec ? nombreCompleto(rec) : '—'), dato('Notas', s.notas)),
          h('div', {}, h('h3', {}, 'Consentimiento y registro'), dato('Autoriza novedades y campañas', s.autoriza_novedades ? `Sí (${fmtDate(s.autoriza_fecha)}${s.autoriza_origen ? ' · ' + s.autoriza_origen : ''})` : 'No: solo avisos de su membresía'), dato('Situación', s.situacion === 'baja' ? `De baja${s.fecha_baja ? ' desde ' + fmtDate(s.fecha_baja) : ''}` : 'Activo'),
            dato('Registrado por', `${app.persona(s.creado_por) || '—'}, ${fmtDateTime(s.creado_en)}`), s.atribuido_a !== s.creado_por ? dato('Contado a', app.persona(s.atribuido_a)) : null)),
        h('div', { class: 'aviso-congelamiento', id: 'ficha-congelamiento', role: 'status' }, h('strong', {}, 'Congelamiento: '), textoDerecho(f.est.membresia), f.est.clave === 'congelado' ? h('span', {}, ` · Congelado hasta el ${fmtDate(addDiasISO(f.est.vuelve, -1))}; vuelve el ${fmtDate(f.est.vuelve)}.`) : null, !puede.ok && f.est.clave !== 'congelado' && ['usado', 'segunda_cuota'].includes(puede.codigo) ? h('div', { class: 'muted' }, puede.motivo) : null),
        h('h3', { style: { marginTop: '.75rem' } }, 'Historial de membresías'),
        dataTable({ rows: ms, pageSize: 8, dense: true, empty: { title: 'Sin membresías', text: 'Registra su inscripción con "Inscripción o pago".' }, columns: [
          { key: 'tipo', label: 'Tipo', render: (m) => TIPOS_MEMBRESIA[m.tipo] }, { key: 'plan', label: 'Plan', render: (m) => m.plan || planes.find((p) => p.id === m.plan_id)?.nombre || '—' }, { key: 'fecha_inicio', label: 'Inicio', render: (m) => fmtDate(m.fecha_inicio), nowrap: true }, { key: 'fecha_fin', label: 'Vence', render: (m) => fmtDate(m.fecha_fin), nowrap: true },
          ...(admin || owner ? [{ key: 'monto_cobrado', label: 'Cobrado', render: (m) => `${fmtSoles(m.monto_cobrado, 2)} · ${MEDIOS_PAGO[m.medio_pago] || ''}` }] : []),
          { key: 'cong', label: 'Congelamiento', sortable: false, render: (m) => (m.tipo === 'segunda_cuota' ? '—' : h('div', {}, textoDerecho(m), admin && m.estado === 'aprobado' && !m.congelamiento_usado ? h('div', {}, h('button', { type: 'button', class: 'btn btn-sm', 'data-corregir-dias': m.id, onclick: () => corregirDias(m, cerrar) }, 'Corregir días')) : null)) },
          { key: 'estado', label: 'Estado', render: (m) => (m.estado === 'aprobado' ? badge('Aprobada', 'verde') : badge(m.estado === 'pendiente' ? 'Pendiente de revisión' : 'Rechazada', m.estado === 'pendiente' ? 'amarillo' : 'rojo')) }] }),
        h('h3', { style: { marginTop: '.75rem' } }, 'Historial de congelamientos'),
        dataTable({ rows: fz, pageSize: 6, dense: true, empty: { title: 'Nunca se congeló', text: 'Cuando se congele una membresía, aparecerá aquí con desde cuándo, cuántos días, quién y por qué.' }, columns: [
          { key: 'fecha_inicio', label: 'Desde', render: (c) => fmtDate(c.fecha_inicio), nowrap: true },
          { key: 'dias', label: 'Días', render: (c) => (c.fecha_fin_real ? `${diasUsados(c)} de ${c.dias} (volvió antes)` : `${c.dias}`) },
          { key: 'vuelve', label: 'Vuelve', render: (c) => fmtDate(c.fecha_fin_real || c.fecha_fin_prevista), nowrap: true },
          { key: 'por', label: 'Lo registró', render: (c) => app.persona(c.creado_por) || '—' },
          { key: 'motivo', label: 'Por qué', render: (c) => c.motivo }] }),
        notasCola.length ? h('h3', { style: { marginTop: '.75rem' } }, 'Historial de la cola de contactos') : null,
        notasCola.length ? dataTable({ rows: notasCola, pageSize: 6, dense: true, columns: [
          { key: 'fecha', label: 'Día', render: (r) => fmtDate(r.fecha), nowrap: true }, { key: 'resultado', label: 'Cómo salió', render: (r) => etiquetasRes.get(r.resultado) || r.resultado },
          { key: 'proximo_contacto', label: 'Próximo', render: (r) => (r.proximo_contacto ? fmtDay(r.proximo_contacto) : '—'), nowrap: true }, { key: 'nota', label: 'Nota', render: (r) => r.nota || '—' }, { key: 'autor', label: 'Atendió', render: (r) => r.autor }] }) : null,
        h('h3', { style: { marginTop: '.75rem' } }, 'Contactos por WhatsApp'),
        dataTable({ rows: cs, pageSize: 6, dense: true, empty: { title: 'Todavía no hay contactos', text: 'Cuando le escribas desde las listas, quedará anotado aquí.' }, columns: [
          { key: 'fecha_hora', label: 'Cuándo', render: (c) => fmtDateTime(c.fecha_hora), nowrap: true }, { key: 'tipo', label: 'Tipo', render: (c) => TIPOS_CONTACTO[c.tipo] || c.tipo }, { key: 'origen', label: 'Origen', render: (c) => c.origen || '—' },
          { key: 'respuesta', label: 'Respuesta', render: (c) => ({ sin_respuesta: 'Sin respuesta', respondio: 'Respondió', no_interesa: 'No le interesa' }[c.respuesta]) }, { key: 'creado_por', label: 'Lo hizo', render: (c) => app.persona(c.creado_por) }] })),
      actions: [{ label: 'Cerrar', variant: 'primary' }],
    });
  }

  // ---------------------------------------------------------------- tabla
  const filaClase = (f) => 'socio-' + f.est.color;
  const columnas = [
    { key: 'socio', label: 'Socio', valor: (f) => f.socio.apellidos + ' ' + f.socio.nombres, render: (f) => h('div', {}, h('button', { type: 'button', class: 'btn btn-link socio-nombre', 'data-ficha': f.socio.id, onclick: () => abrirFicha(f) }, nombreCompleto(f.socio)),
      h('div', { class: 'muted' }, admin ? (dnis.get(f.socio.id) || dniOculto(f.socio.dni_ultimos4)) : dniOculto(f.socio.dni_ultimos4), ' · ', celularOSinNumero(f.socio.celular)),
      f.est.pendienteSocio && badge('Socio pendiente de revisión', 'amarillo'), f.est.pendienteMembresia && badge('Membresía pendiente de revisión', 'amarillo'), f.segunda.length > 0 && badge('Segunda cuota pendiente', 'info')) },
    { key: 'est', label: 'Estado', tipo: 'numero', valor: (f) => ORDEN[f.est.clave] * 100000 + urg(f), render: (f) => h('div', {}, h('span', { class: ['estado-socio', 'es-' + f.est.color] }, h('span', { 'aria-hidden': 'true' }, f.est.icono + ' '), h('strong', {}, f.est.etiqueta), f.est.etiqueta === f.est.texto ? '' : ' · ' + f.est.texto),
      f.est.detalle && h('div', { class: 'muted' }, f.est.detalle), f.est.fin && f.est.clave !== 'ex_socio' && h('div', { class: 'muted' }, 'Vence el ', fmtDate(f.est.fin))) },
    { key: 'plan', label: 'Plan actual', sortable: false, render: (f) => planDe(f) || h('span', { class: 'muted' }, '—') },
    { key: 'ult', label: 'Último contacto', sortable: false, render: (f) => (f.ultimoContacto ? `${fmtDate(tsToISO(f.ultimoContacto.fecha_hora))} · ${{ sin_respuesta: 'sin respuesta', respondio: 'respondió', no_interesa: 'no le interesa' }[f.ultimoContacto.respuesta]}` : h('span', { class: 'muted' }, 'Sin contacto')) },
    { key: 'acc', label: '', sortable: false, class: 'right', render: (f) => h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrirFicha(f) }, 'Ficha'), !owner && f.socio.celular && etiquetaNoContactar(f)) },
  ];
  const tabla = dataTable({ rows: filas, pageSize: 20, columns: columnas, rowClass: filaClase, filaId: (f) => f.socio.id, caption: 'Socios',
    empty: { title: todas.length ? 'No hay socios con este filtro' : 'Todavía no hay socios cargados', text: todas.length ? 'Cambia el filtro o la búsqueda.' : admin ? 'Pasa los socios del cuaderno con "Importar CSV" o agrégalos uno por uno.' : 'Agrega al primer socio con "+ Agregar socio nuevo". El administrador lo aprueba.', example: 'Ana Pérez · ****5678 · vence el 20/03' } });

  const cE = contarEstados(todas);   // los seis estados suman el total de filas
  const activos = cE.vigente + cE.por_vencer;
  const n = (c) => cE[c];
  const cont2 = contadoresPestanas(todas, hoy, { desde });   // cada contador = filas que aparecen al abrir la pestaña
  const pendSocios = todas.filter((f) => f.est.pendienteSocio).length;
  const tarjeta = (l, v, cls, f) => h('button', { type: 'button', class: ['kpi', 'sem-' + cls, 'kpi-btn'], onclick: () => go({ filtro: f }) }, h('div', { class: 'kpi-label' }, l), h('div', { class: 'kpi-value' }, v));
  // ronda 8: "#/socios?filtro=por_vencer&foco=1" baja hasta la lista y resalta las filas que el aviso señalaba (el foco queda en la primera)
  if (q.foco) app.alMontar = (main) => { const els = [...main.querySelectorAll('.table-wrap tr[data-fila-id]')]; if (!resaltarFoco(els, '◀ ' + ((FILTROS_SOCIOS.find(([k]) => k === filtro) || [, 'Aquí'])[1]))) main.scrollTo ? main.scrollTo(0, 0) : null; };
  const contadorNodo = () => h('div', { class: ['contador-contactos', topeHoy != null && contactadosHoy >= topeHoy ? 'pasado' : topeHoy != null && contactadosHoy >= topeHoy - 3 ? 'cerca' : ''], role: 'status', id: 'contador-contactos' }, topeHoy == null ? `Contactos de hoy (todo el equipo, sin tope para el administrador): ${contactadosHoy}` : `Tus contactos de hoy: ${contactadosHoy} de ${topeHoy}`, ' · ', h('a', { href: '#/cola' }, 'Trabajar en la cola de contactos'), topeHoy != null && contactadosHoy >= topeHoy ? ' · Llegaste a tu tope de hoy.' : topeHoy != null && contactadosHoy >= topeHoy - 3 ? ' · Ya casi llegas a tu tope.' : '', h('span', { class: 'muted' }, ` · Número del negocio: ${numeroVisible(app.params)}`));
  pContador.then(() => bContador.poner(owner ? null : contadorNodo()));
  return h('div', {},
    pageHeader('Socios', { subtitle: owner ? 'Se muestran solo los socios aprobados por el administrador' : undefined, actions: [!owner && h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-socio-nuevo', onclick: async () => abrirAltaSocio({ ref: { channels: await app.db.list('channels') }, onDone: refrescar }) }, '+ Agregar socio nuevo'),
        !owner && h('button', { type: 'button', class: 'btn', id: 'btn-grupo', onclick: () => abrirInscripcionGrupo({ onDone: refrescar }) }, 'Inscripción por grupo'),
        admin && h('button', { type: 'button', class: 'btn', id: 'btn-importar', onclick: async () => abrirImportacion(app, { socios: D.members, dnis, planes: await app.db.list('offer_plans'), onDone: refrescar }) }, 'Importar CSV'),
        admin && h('button', { type: 'button', class: 'btn', id: 'btn-exportar', onclick: () => exportarSocios(app, { socios: filas.map((f) => f.socio), dnis, filasPorId: porId }) }, 'Exportar CSV')],
      help: 'Verde (vigente): faltan más de los días de Ajustes (10 por defecto). Rojo (por vencer): faltan esos días o menos, incluido el día del vencimiento: hay que ofrecer la renovación. Violeta (vencido): venció hace un mes o menos. Gris plomo (ex socio): más de un mes vencido, o con baja. Ámbar: pendiente de revisión. "Pendiente de revisión" es lo que el administrador aún no aprobó. Los avisos de renovación y reactivación se mandan a socios y ex socios; las invitaciones a campañas, solo a quien autorizó recibir novedades.' }),
    h('div', { class: 'kpi-grid kpi-grid-4' }, tarjeta('Socios activos', activos, 'verde', 'activos'), tarjeta('Por vencer', n('por_vencer'), n('por_vencer') ? 'rojo' : 'none', 'por_vencer'), tarjeta('Vencidos', n('vencido'), n('vencido') ? 'violeta' : 'none', 'vencidos'), owner ? tarjeta('Ex socios', n('ex_socio'), 'none', 'ex_socios') : tarjeta('Pendientes de revisión', cont2.pendientes, 'amarillo', 'pendientes')),
    !owner && bContador.nodo,
    h('ul', { class: 'leyenda-estados', id: 'leyenda-estados', 'aria-label': 'Leyenda de estados' }, [['vigente', 'faltan más de ' + dpv + ' días'], ['por_vencer', 'faltan ' + dpv + ' días o menos, incluido el día del vencimiento'], ['vencido', 'venció hace un mes o menos'], ['ex_socio', 'más de un mes vencido, o con baja'], ['congelado', 'pausa su membresía: no cuenta como activo ni recibe avisos y vuelve solo al terminar sus días'], ['pendiente', 'espera la aprobación del administrador']].map(([k, d]) => h('li', { class: ['leyenda-item', 'est-' + ESTADOS[k].color] }, h('span', { 'aria-hidden': 'true' }, ESTADOS[k].icono + ' '), h('strong', {}, ESTADOS[k].etiqueta), ' · ' + d))),
    h('div', { class: 'tabs', role: 'tablist' }, FILTROS_SOCIOS.filter(([k]) => !(owner && k === 'pendientes')).map(([k, l]) => h('button', { type: 'button', role: 'tab', 'data-tab': k, 'aria-selected': k === filtro ? 'true' : 'false', class: ['tab', k === filtro && 'on'], onclick: () => go({ filtro: k }) }, l + ' (' + cont2[k] + ')'))),
    h('div', { class: 'filters' },
      filtro === 'ex_socios' && h('div', { class: 'field' }, h('label', { for: 'sd' }, 'Desde cuándo'), h('select', { id: 'sd', onchange: (e) => go({ desde: e.target.value }) }, DESDE_EX.map(([k, l]) => h('option', { value: k, selected: k === desde }, l)))),
      h('div', { class: 'field' }, h('label', { for: 'st' }, 'Buscar por nombre, DNI o celular'), h('input', { id: 'st', type: 'search', value: texto, placeholder: 'Ana, 987654321, 5678…', onchange: (e) => go({ texto: e.target.value }) }))),
    // ronda 8: cuando hay un filtro puesto se ve y se quita (también el que llega desde un aviso, por ejemplo "Por vencer" del dueño)
    filtro !== 'todos' ? h('div', { class: 'barra-filtro-socios', id: 'barra-filtro-socios', role: 'status' }, h('span', { 'aria-hidden': 'true' }, '⏷ '), h('strong', {}, `Mostrando: ${(FILTROS_SOCIOS.find(([k]) => k === filtro) || [, filtro])[1]} (${filas.length})`), ' ', h('button', { type: 'button', class: 'btn btn-sm', 'data-quitar-filtro': '', onclick: () => go({ filtro: 'todos' }) }, 'Quitar filtro')) : null,
    h('p', { class: 'muted', id: 'socios-total' }, `${filas.length} socio(s)`, !owner && pendSocios > 0 && h('span', { class: 'badge est-ambar', id: 'socios-pend-tag', style: { marginLeft: '.5rem' } }, '▲ ' + pendSocios + ' pendiente' + (pendSocios === 1 ? '' : 's') + ' de revisión')), tabla);
}
