// Cómo se ve un registro en las LISTAS (ronda 6, punto 7). En la tabla ya hay un botón "Ver detalle": el cuadro no necesita más texto.
//  - Mis registros (equipo): la columna "Detalle" muestra SOLO el nombre (nombreRegistro). Todo lo demás va en "Ver detalle".
//  - Pendientes de revisión (admin): "Lo que se envió" muestra el nombre y UN dato clave (resumenPendiente).
//    Si Administrador prefiere solo el nombre en Pendientes, el cambio es esta línea: `export const PENDIENTES_CON_DATO_CLAVE = false;`
import { fmtDate, fmtTime, hhmm } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { celularBonito } from '../lib/celular.js';
import { TIPOS_MEMBRESIA } from '../lib/socios.js';

export const PENDIENTES_CON_DATO_CLAVE = true;

const nombreSocio = (ref, id) => { const m = ref.memberById?.get(id); return m ? `${m.nombres} ${m.apellidos}`.trim() : 'Socio'; };
const entregable = (ref, id) => (ref.deliverables || []).find((d) => d.id === id);

/** El nombre de la persona (o, si el registro no tiene nombre, una etiqueta corta: "Registro del día 20/03", "Cierre de caja 20/03", "Avance de tarea", el entregable). */
export function nombreRegistro(r, ref) {
  const dm = (iso) => (iso ? fmtDate(iso).slice(0, 5) : '');
  switch (r._t) {
    case 'prospects': return r.sin_consultas || !String(r.nombre || '').trim() ? `Registro del día ${dm(r.fecha)}` : r.nombre;
    case 'day_passes': return r.nombre || `Pase de día ${dm(r.fecha)}`;
    case 'memberships': case 'member_contacts': return nombreSocio(ref, r.member_id);
    case 'members': return `${r.nombres || ''} ${r.apellidos || ''}`.trim() || 'Socio nuevo';
    case 'contact_leads': return r.nombre || 'Contacto frío';
    case 'kpi_entries': return `Registro del día ${dm(r.fecha)}`;
    case 'cash_closings': return `Cierre de caja ${dm(r.fecha)}`;
    case 'task_updates': return 'Avance de tarea';
    case 'deliverable_updates': case 'evidence_files': return entregable(ref, r.deliverable_id)?.nombre || 'Avance de entregable';
    case 'headcount_counts': return `Conteo del ${dm(r.fecha)}`;
    case 'change_requests': return String(r.descripcion || 'Cambio solicitado').slice(0, 60);
    default: return r._t;
  }
}

/** Un solo dato clave para la bandeja del administrador: monto en pagos y pases; plan en inscripciones; fecha en cierres de caja y registros del día. */
export function datoClave(r, ref) {
  switch (r._t) {
    case 'day_passes': return fmtSoles(r.monto, 2);
    case 'memberships': return r.tipo === 'inscripcion_nueva' ? (ref.planById?.get(r.plan_id)?.nombre || TIPOS_MEMBRESIA[r.tipo]) : fmtSoles(r.monto_cobrado, 2);
    case 'cash_closings': return fmtDate(r.fecha);
    case 'kpi_entries': return fmtDate(r.fecha);
    case 'prospects': return r.sin_consultas ? 'Hoy no hubo consultas' : r.vino_a_probar ? 'Vino al negocio' : `Consulta del ${fmtDate(r.fecha)}`;
    case 'members': return celularBonito(r.celular) || 'Sin número';
    case 'contact_leads': return celularBonito(r.telefono) || 'sin celular';
    case 'member_contacts': return ({ sin_respuesta: 'Sin respuesta', respondio: 'Respondió', no_interesa: 'No le interesa' })[r.respuesta] || '';
    case 'task_updates': return ({ en_curso: 'En curso', hecho: 'Hecho', bloqueado: 'Bloqueado', pendiente: 'Pendiente' })[r.nuevo_estado] || '';
    case 'deliverable_updates': return ({ en_curso: 'En curso', hecho: 'Hecho', pendiente: 'Pendiente' })[r.nuevo_estado] || 'Avance';
    case 'evidence_files': return 'Foto de evidencia';
    case 'headcount_counts': return `${fmtTime(hhmm(r.hora))} · ${r.personas} personas`;
    default: return '';
  }
}
/** Nombre y un dato clave (o solo el nombre si PENDIENTES_CON_DATO_CLAVE es false). */
export function resumenPendiente(r, ref) {
  const n = nombreRegistro(r, ref), d = PENDIENTES_CON_DATO_CLAVE ? datoClave(r, ref) : '';
  return { nombre: n, dato: d };
}
