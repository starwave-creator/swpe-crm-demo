// Detalle en SOLO LECTURA de un registro (ronda 5, puntos 4 y 5): todos los campos como en el formulario de edición pero sin poder tocar nada,
// quién lo registró (nombre y cargo), cuándo, estado, comentarios previos y adjuntos (foto o enlace de evidencia, con vista ampliada).
// Lo usan "Pendientes de revisión" (admin: Aprobar, Rechazar con comentario, Editar y anterior/siguiente para revisar en cadena) y "Mis registros" (equipo:
// solo sus propios registros; "Editar" aparece únicamente mientras el registro está "Recibido").
// Al cerrarse, el detalle devuelve el foco al botón que lo abrió y NO vuelve a pintar la lista (la lista conserva su scroll); si hubo cambios, la lista se refresca con conservarVista.
import { h } from '../ui/dom.js';
import { openModal, toast, friendlyError } from '../ui/modal.js';
import { fmtDate, fmtDateTimeFull, fmtTime, hhmm } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { celularBonito } from '../lib/celular.js';
import { estadoBadge } from '../ui/table.js';
import { fotoVisor } from '../ui/foto.js';
import { verFoto } from './_foto.js';
import { REGISTROS, TIPO_LABEL, textoDesglose } from './formularios.js';

const META = new Set(['id', 'estado', 'creado_por', 'creado_en', 'atribuido_a', 'atribuido_por', 'revisado_por', 'revisado_en', 'comentario_revision', 'actualizado_en', 'importado', 'import_batch_id', 'sin_consultas', 'paper_batch_id', 'desde_papel']);
const NOMBRES = { fecha: 'Fecha', hora: 'Hora', personas: 'Personas presentes', instructor: 'Instructor que contó', consultas_anonimas: 'Consultas sin registro individual', visitas_anonimas: 'Visitas sin registro individual', periodo: 'El registro es de',
  nombre: 'Nombre', telefono: 'Celular', consulta: 'Qué preguntó', monto: 'Monto', monto_cobrado: 'Monto cobrado', medio_pago: 'Medio de pago', notas: 'Notas', nota: 'Nota', nuevo_estado: 'Nuevo estado', evidencia_url: 'Enlace de evidencia',
  tipo: 'Tipo', fecha_inicio: 'Fecha de inicio', fecha_fin: 'Vence el', descripcion: 'Descripción', motivo: 'Motivo', mime: 'Tipo de archivo', bytes: 'Peso (bytes)', path: 'Archivo', como_conocio: 'Cómo lo conoció', consentimiento: 'Consentimiento', aprobacion: 'Aprobación' };
const humano = (k) => NOMBRES[k] || (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));
const SI_NO = (v) => (v ? 'Sí' : 'No');

/** Valor legible de un campo según su definición (opciones de listas, fechas dd/mm/aaaa, dinero S/ 1,234.50...). */
export function valorLegible(f, v, ref) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean' || f?.type === 'checkbox') return SI_NO(v);
  const op = f?.options && (typeof f.options === 'function' ? f.options() : f.options).find((o) => String(o.value) === String(v));
  if (op) return op.label;
  const k = f?.name;
  if (k === 'member_id') { const m = ref.memberById.get(v); return m ? `${m.nombres} ${m.apellidos}` : '—'; }
  if (k === 'task_id') { const t = ref.taskById.get(v); return t ? `${t.codigo} · ${t.titulo}` : '—'; }
  if (k === 'plan_id') return ref.planById.get(v)?.nombre || '—';
  if (k === 'canal_id') return ref.channelById.get(v)?.nombre || '—';
  if (k === 'class_type_id') return ref.typeById.get(v)?.nombre || '—';
  if (f?.type === 'date' || /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(v);
  if (f?.type === 'time' || k === 'hora') return fmtTime(hhmm(v));
  if (f?.type === 'money' || k === 'monto' || k === 'monto_cobrado' || k === 'precio_plan') return fmtSoles(v, 2);
  if (k === 'telefono' || k === 'celular') return celularBonito(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * Filas del detalle: primero los campos del formulario (con su etiqueta), después cualquier otro dato del registro que no sea interno.
 * Devuelve [[etiqueta, valor]].
 */
/** Campos que NO se muestran según el estado del flujo (ronda 6): un prospecto que ya vino no muestra "Visita agendada"; sin visita no hay tipo, fecha ni clase; sin inscripción no hay plan. */
const ocultoPorEstado = (tipo, f, r) => {
  if (tipo === 'prospects' && !r.sin_consultas) {
    if (f.name === 'visita_agendada') return !!r.vino_a_probar;
    if (['tipo_visita', 'fecha_prueba', 'clase_probada'].includes(f.name)) return !r.vino_a_probar;
    if (f.name === 'plan') return !r.se_inscribio;
  }
  return false;
};
export function filasDetalle(r, ref, tipo = r._t) {
  const def = REGISTROS[tipo];
  let campos = [];
  try { campos = def ? def.fields(ref, { existing: r, prefill: {} }).filter((f) => f.type !== 'section' && f.type !== 'note' && !f.noSave && f.name) : []; } catch { campos = []; }
  const filas = [], vistos = new Set();
  for (const f of campos) {
    if (!(f.name in r) && !['sin_consultas'].includes(f.name)) { if (['atribuido_a'].includes(f.name)) continue; }
    vistos.add(f.name);
    if (ocultoPorEstado(tipo, f, r)) continue;
    if (tipo === 'memberships' && f.name === 'desglose_matricula') { filas.push(['Desglose', textoDesglose(r.monto_cobrado, r.matricula_cobrada)]); continue; }
    if (r.sin_consultas && !['fecha', 'sin_consultas', 'notas'].includes(f.name)) continue;
    filas.push([f.label.replace(/\s*\(opcional\)\s*/i, '').replace(/ \*$/, ''), valorLegible(f, r[f.name], ref)]);
  }
  for (const [k, v] of Object.entries(r)) {
    if (vistos.has(k) || META.has(k) || k.startsWith('_') || v == null || v === '' || v === false) continue;
    if (/_id$/.test(k) && !['member_id', 'task_id', 'plan_id', 'canal_id', 'class_type_id', 'deliverable_id'].includes(k)) continue;
    if (['datos', 'cambios', 'historial'].includes(k)) { filas.push([humano(k), valorLegible(null, JSON.stringify(v), ref)]); continue; }
    if (k === 'deliverable_id') { const d = (ref.deliverables || []).find((x) => x.id === v); filas.push(['Entregable', d ? d.nombre : '—']); continue; }
    filas.push([humano(k), valorLegible({ name: k }, v, ref)]);
  }
  if (r.desde_papel) filas.push(['Origen', 'Desde hoja en papel']);
  return filas;
}

/**
 * Abre el detalle. lista: registros con _t (tipo); indice: el que se abre. acciones (opcionales): aprobar(r) → Promise, rechazar(r) → Promise<boolean>, editar(r) → void.
 * puedeEditar(r): ¿se muestra "Editar"? (equipo: solo "Recibido"). equipo: usa los textos del equipo ("Recibido", "Por corregir").
 * Devuelve el modal.
 */
export function abrirDetalle({ app, ref, lista, indice = 0, audit = [], acciones = {}, puedeEditar = () => true, equipo = false, onClose }) {
  let i = Math.max(0, Math.min(indice, lista.length - 1)), cambios = false, modal = null;
  const cuerpo = h('div', { class: 'detalle', 'data-detalle': '' });
  const cerrar = () => modal && modal.close();
  async function adjuntos(r) {
    const out = [];
    if (r.evidencia_url) out.push(/^https?:\/\//.test(r.evidencia_url) ? h('a', { href: r.evidencia_url, target: '_blank', rel: 'noopener noreferrer', 'data-adjunto': 'enlace' }, 'Abrir el enlace de evidencia') : h('span', {}, r.evidencia_url));
    if (r.path && app.db.storage) {
      try {
        const url = await app.db.storage.url(r.path);
        if (url) {
          const v = fotoVisor(url, { alt: 'Foto de evidencia', clase: 'detalle-foto', atributo: 'data-detalle-foto', alClic: () => verFoto(app, r, {}) });
          out.push(h('div', { 'data-adjunto': 'foto', class: 'detalle-foto-caja' }, v.el, h('button', { type: 'button', class: 'btn btn-sm', 'data-ampliar-foto': '', onclick: () => verFoto(app, r, {}) }, 'Ampliar y descargar')));
        }
      } catch (e) { out.push(h('span', { class: 'muted' }, 'No se pudo cargar la foto: ' + friendlyError(e))); }
    }
    return out;
  }
  async function pintar() {
    const r = lista[i];
    const meta = h('dl', { class: 'detalle-meta' },
      h('div', {}, h('dt', {}, 'Tipo de registro'), h('dd', { 'data-d': 'tipo' }, TIPO_LABEL[r._t] || r._t)),
      h('div', {}, h('dt', {}, 'Lo registró'), h('dd', { 'data-d': 'quien' }, app.persona(r.creado_por) || '—')),
      h('div', {}, h('dt', {}, 'Cuándo'), h('dd', { 'data-d': 'cuando' }, fmtDateTimeFull(r.creado_en) || '—')),
      h('div', {}, h('dt', {}, 'Estado'), h('dd', { 'data-d': 'estado' }, r.estado ? estadoBadge(r.estado, equipo) : '—')),
      r.atribuido_a && r.atribuido_a !== r.creado_por ? h('div', {}, h('dt', {}, 'Se cuenta a favor de'), h('dd', {}, app.persona(r.atribuido_a))) : null);
    const filas = filasDetalle(r, ref);
    const previos = audit.filter((a) => a.registro_id === r.id && a.despues?.comentario_revision && a.despues?.estado === 'rechazado').map((a) => a.despues.comentario_revision);
    const comentarios = [...new Set([...(r.comentario_revision ? [r.comentario_revision] : []), ...previos])];
    const adj = await adjuntos(r);
    const pos = lista.length > 1 ? h('span', { class: 'muted', 'data-d': 'posicion' }, `${i + 1} de ${lista.length}`) : null;
    const btn = (txt, attrs, fn, cls = '') => h('button', { type: 'button', class: ['btn', cls], ...attrs, onclick: fn }, txt);
    const ejecutar = (fn) => async () => { try { const hecho = await fn(lista[i]); if (hecho === false) return; cambios = true; lista.splice(i, 1); if (!lista.length) return cerrar(); i = Math.min(i, lista.length - 1); await pintar(); } catch (e) { toast(friendlyError(e), 'error'); } };
    cuerpo.replaceChildren(
      meta,
      h('h3', {}, 'Lo que se envió'),
      h('dl', { class: 'detalle-campos', 'data-detalle-campos': '' }, filas.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      adj.length ? h('div', { class: 'detalle-adjuntos' }, h('h3', {}, 'Adjuntos'), adj) : null,
      comentarios.length ? h('div', { class: 'detalle-comentarios' }, h('h3', {}, equipo ? 'Comentario del administrador' : 'Comentarios previos'), h('ul', {}, comentarios.map((c) => h('li', {}, c)))) : null,
      h('p', { class: 'muted' }, 'Esto es solo para leer: para cambiar algo usa "Editar".'),
      h('div', { class: 'detalle-pie btn-row' },
        lista.length > 1 ? btn('← Anterior', { 'data-detalle-anterior': '', disabled: i === 0 }, () => { i--; pintar(); }) : null, pos,
        lista.length > 1 ? btn('Siguiente →', { 'data-detalle-siguiente': '', disabled: i === lista.length - 1 }, () => { i++; pintar(); }) : null,
        acciones.editar && puedeEditar(r) ? btn('Editar', { 'data-detalle-editar': '' }, () => { cambios = true; cerrar(); acciones.editar(r); }) : null,
        acciones.rechazar ? btn('Rechazar', { 'data-detalle-rechazar': '' }, ejecutar(acciones.rechazar), 'btn-danger') : null,
        acciones.aprobar ? btn('Aprobar', { 'data-detalle-aprobar': '' }, ejecutar(acciones.aprobar), 'btn-primary') : null,
        btn('Cerrar', { 'data-detalle-cerrar': '' }, cerrar, 'btn-ghost')));
  }
  modal = openModal({ title: 'Detalle del registro', size: 'lg', content: cuerpo, onClose: () => { if (cambios) onClose && onClose(); } });
  pintar();
  return modal;
}
