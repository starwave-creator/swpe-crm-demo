// Bandeja del administrador: pendientes de revisión con lo enviado, lo que había antes, edición previa, aprobar, rechazar y aprobar en lote.
import { h } from '../ui/dom.js';
import { pageHeader, dataTable, card } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError, openModal } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { fmtDateTime, tsToISO, DOW, fmtTime, hhmm } from '../lib/dates.js';
import { nombrePerfil, trabajadores, byId } from './_common.js';
import { abrirRegistro, loadRef, REGISTROS, TABLAS_OPERATIVAS, TIPO_LABEL as TIPO_LABEL_BASE } from './formularios.js';
import { abrirDetalle } from './_detalle.js';
import { resumenPendiente } from './_nombre-registro.js';
import { celularBonito } from '../lib/celular.js';

// Ronda 5: los contactos fríos que esperan aprobación también se revisan aquí (con su detalle).
const TIPO_LABEL = { ...TIPO_LABEL_BASE, contact_leads: 'Contacto frío' };
// Ronda 6: la lista muestra el nombre y UN dato clave (ver _nombre-registro.js); todo lo demás está en "Ver detalle".

const META = new Set(['id', 'estado', 'creado_por', 'creado_en', 'atribuido_a', 'atribuido_por', 'revisado_por', 'revisado_en', 'comentario_revision', 'actualizado_en']);
const NOMBRE_CAMPO = { fecha: 'Fecha', hora: 'Hora', personas: 'Personas', consultas: 'Consultas', visitas: 'Visitas', inscripciones: 'Inscripciones', reactivaciones: 'Reactivaciones', referidos: 'Referidos', videos: 'Videos', monto: 'Monto', concepto: 'Concepto', nombre: 'Nombre', telefono: 'Teléfono', cliente_nombre: 'Cliente', cliente_celular: 'Celular', plan: 'Plan', nota: 'Nota', notas: 'Notas', nuevo_estado: 'Nuevo estado', evidencia_url: 'Evidencia', member_id: 'Socio', fecha_inicio: 'Inicio', fecha_fin: 'Vence', monto_cobrado: 'Monto cobrado', medio_pago: 'Medio de pago', celular: 'Celular', fecha_nacimiento: 'Nacimiento', contacto_emergencia_nombre: 'Contacto de emergencia', contacto_emergencia_celular: 'Celular de emergencia', nombres: 'Nombres', apellidos: 'Apellidos', correo: 'Correo', distrito: 'Distrito', dni: 'DNI', como_llego: 'Cómo llegó', dia: 'Día', hora_inicio: 'Inicio', hora_fin: 'Fin', instructor: 'Instructor', cupo: 'Cupo', class_type_id: 'Tipo de clase', medio: 'Medio', tipo: 'Tipo', canal_id: 'Canal', plan_id: 'Plan', visito: 'Visitó', se_inscribio: 'Se inscribió', firmada: 'Firmada', persona_nombre: 'Persona', consulta: 'Consulta', seguidores_red_social: 'Seguidores', gasto_anuncios: 'Gasto en anuncios', motivo: 'Motivo' };

function valTxt(k, v, ref) {
  if (v == null || v === '') return '—';
  if (k === 'dia') return DOW[v] || v;
  if (k === 'hora_inicio' || k === 'hora_fin' || k === 'hora') return fmtTime(hhmm(v));
  if (k === 'class_type_id') return ref.typeById.get(v)?.nombre || v;
  if (k === 'canal_id') return ref.channelById.get(v)?.nombre || v;
  if (k === 'plan_id') return ref.planById.get(v)?.nombre || v;
  if (k === 'member_id') return ref.memberById.get(v) ? `${ref.memberById.get(v).nombres} ${ref.memberById.get(v).apellidos}` : v;
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  return String(v);
}
/** Diferencias entre lo que había y lo que se envía. */
function diferencias(r, ref, audit, blocks) {
  const out = [];
  if (r._t === 'task_updates') {
    const t = ref.taskById.get(r.task_id);
    if (t) out.push([`Estado de la tarea ${t.codigo}`, t.estado.replace('_', ' '), r.nuevo_estado.replace('_', ' ')]);
  } else if (r._t === 'change_requests' && r.accion === 'actualizar') {
    const b = r.tabla === 'members' ? ref.memberById.get(r.registro_id) : blocks.get(r.registro_id);
    for (const [k, v] of Object.entries(r.datos || {})) if (b && String(b[k] ?? '') !== String(v ?? '')) out.push([NOMBRE_CAMPO[k] || k, k === 'dni' ? 'DNI actual (solo en la ficha)' : valTxt(k, b[k], ref), valTxt(k, v, ref)]);
  } else if (r._t === 'change_requests' && r.accion === 'eliminar') out.push(['Clase', 'existe', 'se quita']);
  else {
    // edición de un registro devuelto: se compara con lo que había cuando se rechazó
    const hist = audit.filter((a) => a.registro_id === r.id && a.despues?.estado === 'rechazado').sort((a, b) => (a.en < b.en ? 1 : -1))[0];
    if (hist) for (const [k, v] of Object.entries(r)) if (!META.has(k) && !k.startsWith('_') && JSON.stringify(hist.despues[k] ?? null) !== JSON.stringify(v ?? null)) out.push([NOMBRE_CAMPO[k] || k, valTxt(k, hist.despues[k], ref), valTxt(k, v, ref)]);
  }
  return out;
}

export default async function pendientes(app, q) {
  // Rendimiento 2: las tres lecturas salen a la vez (antes una esperaba a la otra). Primero las de referencia (nombres de clases, ofertas, socios...: una petición por lote); las pendientes de socios, prospectos y pases
  // salen de esas tablas completas sin pedirlas otra vez, y las demás pendientes van en otra petición por lote. Solo el historial (audit_log) depende de lo leído: necesita los ids de las filas.
  const pRef = loadRef();
  const pD = loadTables(app.db, Object.fromEntries(TABLAS_OPERATIVAS.map((t) => [t, { eq: { estado: 'pendiente' } }])));
  const pFrios = app.db.list('contact_leads').catch(() => []);
  const [D, ref, leads] = await Promise.all([pD, pRef, pFrios]);
  const frios = leads.filter((l) => l.tipo === 'frio' && l.aprobacion === 'pendiente').map((l) => ({ ...l, estado: 'pendiente', atribuido_a: l.creado_por, _t: 'contact_leads' }));
  const all = [...TABLAS_OPERATIVAS.flatMap((t) => D[t].map((r) => ({ ...r, _t: t }))), ...frios];
  const ids = all.map((r) => r.id);
  const audit = ids.length ? await app.db.list('audit_log', { in: { registro_id: ids }, order: [['en', 'desc']] }).catch(() => []) : [];
  const blocks = byId(ref.class_blocks);
  const f = { tipo: q.tipo || '', persona: q.persona || '', desde: q.desde || '', hasta: q.hasta || '' };
  let rows = all.filter((r) => (!f.tipo || r._t === f.tipo) && (!f.persona || r.creado_por === f.persona) && (!f.desde || tsToISO(r.creado_en) >= f.desde) && (!f.hasta || tsToISO(r.creado_en) <= f.hasta));
  rows.sort((a, b) => (a.creado_en < b.creado_en ? -1 : 1));
  const selected = new Set();
  const go = (patch) => { const p = new URLSearchParams({ ...f, ...patch }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); location.hash = '#/pendientes' + (p.toString() ? '?' + p : ''); };
  const refresh = () => app.route();

  const revisar = async (r, accion, comentario) => (r._t === 'contact_leads' ? app.db.rpc('aprobar_frio', { p_lead: r.id, p_aprobar: accion === 'aprobar' }) : app.db.rpc('revisar_registro', { p_tabla: r._t, p_id: r.id, p_accion: accion, p_comentario: comentario || null }));
  const aprobar = async (r) => { try { await revisar(r, 'aprobar'); toast('Aprobado: ya cuenta en los gráficos.'); refresh(); } catch (e) { toast(friendlyError(e), 'error'); } };
  /** Pide el motivo (obligatorio) y rechaza. Devuelve una promesa: true si se rechazó (el detalle la usa para pasar al siguiente). */
  const rechazarP = (r) => new Promise((resolve) => { let hecho = false; openForm({
    title: 'Rechazar registro', intro: 'Escribe qué hay que corregir. La persona lo verá en "Mis registros" y en su Resumen del día.',
    fields: [{ name: 'comentario', label: 'Motivo', type: 'textarea', required: true, rows: 3, full: true, minlength: 3 }], submitLabel: 'Rechazar',
    onSubmit: async (v) => { await revisar(r, 'rechazar', v.comentario); hecho = true; toast('Rechazado con comentario.'); }, onClose: () => resolve(hecho),
  }); });
  const rechazar = async (r) => { if (await rechazarP(r)) refresh(); };
  const verDetalle = (r) => abrirDetalle({ app, ref, lista: rows.slice(), indice: rows.findIndex((x) => x.id === r.id), audit, onClose: refresh,
    acciones: { aprobar: async (x) => { await revisar(x, 'aprobar'); toast('Aprobado: ya cuenta en los gráficos.'); }, rechazar: rechazarP, editar: (x) => (x._t === 'contact_leads' ? null : abrirRegistro(x._t, { existing: x, ref, keepEstado: true, onDone: refresh })) },
    puedeEditar: (x) => x._t !== 'contact_leads' && (x._t === 'members' || (REGISTROS[x._t].fields(ref).length && !(x._t === 'change_requests' && x.tabla === 'members'))) });
  const loteAprobar = async () => {
    const lista = rows.filter((r) => selected.has(r.id));
    if (!lista.length) return toast('Marca primero los registros que ya revisaste.', 'error');
    if (!(await confirmDialog({ title: 'Aprobar en lote', message: `Vas a aprobar ${lista.length} registro(s). Pasarán a producción y contarán en los gráficos. ¿Continuar?`, confirmLabel: 'Aprobar ' + lista.length })) ) return;
    let ok = 0; const fallos = [];
    for (const r of lista) { try { await revisar(r, 'aprobar'); ok++; } catch (e) { fallos.push(`${TIPO_LABEL[r._t]}: ${friendlyError(e)}`); } }
    if (fallos.length) openModal({ title: `Aprobados ${ok} de ${lista.length}`, content: h('div', {}, h('p', {}, 'Estos no se pudieron aprobar:'), h('ul', {}, fallos.map((x) => h('li', {}, x)))), actions: [{ label: 'Entendido', variant: 'primary', onClick: (c) => { c(); refresh(); } }], onClose: refresh });
    else { toast(`Aprobados ${ok} registro(s).`); refresh(); }
  };

  const checks = [];
  const tabla = dataTable({
    rows, pageSize: 20, claseTabla: 'tabla-pendientes',
    empty: { title: 'No hay nada pendiente de revisión', text: 'Cuando el equipo guarde registros, aparecerán aquí para que los apruebes, edites o rechaces. Solo lo aprobado llega a los gráficos y al dueño.', example: 'Conteo de la hora pico guardado por Recepción 1.' },
    columns: [
      { key: 'sel', label: '✓', sortable: false, render: (r) => { const c = h('input', { type: 'checkbox', 'aria-label': 'Marcar para aprobar en lote', onchange: (e) => (e.target.checked ? selected.add(r.id) : selected.delete(r.id)) }); checks.push([r, c]); return c; } },
      { key: '_t', label: 'Tipo', render: (r) => TIPO_LABEL[r._t] },
      { key: 'x', label: 'Lo que se envió', sortable: false, class: 'col-detalle', render: (r) => {
        const dif = diferencias(r, ref, audit, blocks);
        return h('div', {}, h('div', {}, h('button', { type: 'button', class: 'btn-link-detalle', 'data-detalle-abrir': r.id, title: 'Ver todo lo que se envió', onclick: () => verDetalle(r) }, (() => { const x = resumenPendiente(r, ref); return h('span', {}, h('strong', { 'data-nombre-registro': '' }, x.nombre), x.dato ? h('span', { class: 'muted', 'data-dato-clave': '' }, ' · ' + x.dato) : null); })())),
          r.motivo && h('div', { class: 'muted' }, 'Motivo: ' + r.motivo), r.nota && h('div', { class: 'muted' }, 'Nota: ' + r.nota),
          dif.length ? h('div', { class: 'diff' }, h('strong', {}, 'Lo que había antes → ahora:'), h('ul', { style: { margin: '.2rem 0 0', paddingLeft: '1.1rem' } }, dif.map(([k, a, b]) => h('li', {}, `${k}: `, h('s', {}, a), ' → ', h('strong', {}, b))))) : null);
      } },
      { key: 'creado_por', label: 'Registrado por', render: (r) => h('div', {}, app.persona(r.creado_por) || '—', h('div', { class: 'muted' }, fmtDateTime(r.creado_en)), r.atribuido_a !== r.creado_por && h('div', { class: 'muted' }, 'Contado a: ' + app.persona(r.atribuido_a))) },
      { key: 'a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (r) => h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-accion': 'aprobar', onclick: () => aprobar(r) }, 'Aprobar'),
        h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-detalle': r.id, onclick: () => verDetalle(r) }, 'Ver detalle'),
        r._t !== 'contact_leads' && (r._t === 'members' || (REGISTROS[r._t].fields(ref).length && !(r._t === 'change_requests' && r.tabla === 'members'))) && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => abrirRegistro(r._t, { existing: r, ref, keepEstado: true, onDone: refresh }) }, 'Editar'),
        h('button', { type: 'button', class: 'btn btn-sm btn-danger', 'data-accion': 'rechazar', onclick: () => rechazar(r) }, 'Rechazar')) },
    ],
  });
  const sel = (id, label, opts, val, key) => h('div', { class: 'field' }, h('label', { for: id }, label), h('select', { id, onchange: (e) => go({ [key]: e.target.value }) }, opts.map(([v, l]) => h('option', { value: v, selected: v === val }, l))));
  return h('div', {},
    pageHeader('Pendientes de revisión', { help: 'Todo lo que el equipo guarda llega aquí. Revisa, corrige si hace falta ("Editar"), y aprueba o rechaza con un comentario. Solo lo aprobado cuenta en los gráficos, las alertas y lo que ve el dueño. Puedes marcar varios ya revisados y aprobarlos juntos.',
      actions: [h('button', { type: 'button', class: 'btn', onclick: () => { const all = checks.every(([, c]) => c.checked); checks.forEach(([r, c]) => { c.checked = !all; all ? selected.delete(r.id) : selected.add(r.id); }); } }, 'Marcar / desmarcar todo lo visible'),
        h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-lote', onclick: loteAprobar }, 'Aprobar marcados')] }),
    h('div', { class: 'filters' },
      sel('f-tipo', 'Tipo', [['', 'Todos'], ...[...TABLAS_OPERATIVAS, 'contact_leads'].map((t) => [t, TIPO_LABEL[t]])], f.tipo, 'tipo'),
      sel('f-persona', 'Persona', [['', 'Todas'], ...app.perfiles.filter((p) => p.role !== 'owner').map((p) => [p.id, app.persona(p.id)])], f.persona, 'persona'),
      h('div', { class: 'field' }, h('label', { for: 'f-desde' }, 'Desde'), h('input', { id: 'f-desde', type: 'date', value: f.desde, onchange: (e) => go({ desde: e.target.value }) })),
      h('div', { class: 'field' }, h('label', { for: 'f-hasta' }, 'Hasta'), h('input', { id: 'f-hasta', type: 'date', value: f.hasta, onchange: (e) => go({ hasta: e.target.value }) }))),
    tabla);
}
