import { celular9 } from '../lib/celular.js';
// Metadatos de las tablas. El modo demo usa esto para imitar las políticas RLS de supabase/schema.sql.
// (En Supabase real la seguridad la hace la base de datos; esto solo permite probar la interfaz sin Supabase.)
export const OPERATIVAS = ['kpi_entries', 'headcount_counts', 'prospects', 'members', 'memberships', 'member_contacts', 'task_updates', 'change_requests', 'day_passes', 'evidence_files', 'deliverable_updates'];
/** Ronda 5: cierres de caja por persona (cada una lee el suyo; el admin todos) y hojas de cierre de semana (el dueño lee las cerradas). Se escriben con funciones. */
export const R5_ESPECIALES = ['cash_closings', 'week_closings'];
/** Contenido que el EQUIPO lee (solo filas con staff_visible). */
export const STAFF_CONTENIDO = ['settings', 'class_types', 'class_blocks', 'opening_hours', 'messages', 'channels'];
/** Catálogos editables (cómo conoció, clases probadas, resultados de contacto): los leen todos; solo el admin los edita. */
export const CATALOGOS = ['catalogs'];
/** Solo admin y dueño (el equipo no lee nada de esto). */
export const ADMIN_Y_DUENO = ['waves', 'phases', 'fronts', 'deliverables', 'suppliers', 'risks', 'member_cycle', 'customer_profiles', 'partners',
  'gates', 'gate_items', 'decisions', 'decision_rules', 'alert_defs', 'indicators', 'offer_finance', 'criteria', 'candidates', 'scores', 'cash_entries', 'social_metrics', 'manual_adjustments'];
export const SOLO_ADMIN = ['staff_goals', 'staff_goal_logros', 'member_dni', 'contact_leads', 'no_contact', 'contact_results', 'schedule_shifts', 'import_batches', 'team_weekly_goals', 'cola_cierres', 'paper_batches', 'backup_runs', 'contact_cap_overrides'];
/** Ronda 7: avisos del equipo (cada persona lee los suyos; el administrador todos). Se escriben con funciones. */
export const AVISOS = ['team_notices'];
/** Reservas de la cola de contactos: el admin y el equipo las leen ("Reservado por X"); el dueño no. Se escriben solo con funciones. */
export const COLA = ['contact_reservations', 'contact_locks'];   // ronda 16B: contact_locks = quién tiene tomado cada contacto (solo se escribe con funciones)
/** Ronda 10: registro de congelamientos de membresías. Se escribe SOLO con las funciones congelar_membresia y reactivar_congelamiento; nadie lo edita ni lo borra. */
export const CONGELAMIENTOS = ['membership_freezes'];
export const HIJAS = { offer_plans: ['offers', 'offer_id'], checklist_items: ['checklists', 'checklist_id'] };
export const CAMBIOS_PERMITIDOS = ['class_blocks', 'class_types', 'suppliers', 'messages', 'opening_hours', 'members'];
export const CAMPOS_SOCIO_CORREGIBLES = ['nombres', 'apellidos', 'fecha_nacimiento', 'celular', 'correo', 'distrito', 'contacto_emergencia_nombre', 'contacto_emergencia_celular', 'como_llego', 'notas'];
export const TODAS = ['profiles', ...R5_ESPECIALES, ...AVISOS, ...STAFF_CONTENIDO, ...CATALOGOS, ...COLA, 'offers', 'tasks', 'checklists', 'image_authorizations', 'report_sections', ...Object.keys(HIJAS), ...ADMIN_Y_DUENO, ...SOLO_ADMIN, 'audit_log', ...OPERATIVAS, ...CONGELAMIENTOS];
export const TABLAS_RESPALDO = TODAS.filter((t) => t !== 'member_dni');
/** Lista CERRADA de tablas que leer_lote (supabase/schema.sql) acepta: la misma que c_permitidas de la función (una prueba de base las compara). Quedan fuera audit_log (grande, se pide con su propio límite), profiles, la cola en vivo (contact_reservations, contact_locks) y backup_runs. */
export const LOTE_TABLAS = [...new Set(TODAS)].filter((t) => !['audit_log', 'profiles', 'contact_reservations', 'contact_locks', 'backup_runs'].includes(t));

const OP_COMUN = { estado: 'pendiente', revisado_por: null, revisado_en: null, comentario_revision: null, actualizado_en: null };
export const DEFAULTS = {
  tasks: { estado: 'pendiente', responsable_id: null, completada_en: null, orden: 0, ancla: 'arranque', compromiso_plan: false, informe_ref: null, calculo: null },
  deliverables: { estado: 'pendiente', responsable_id: null, orden: 0, ancla: 'arranque', informe_ref: null, asignacion_sugerida: null },
  risks: { estado: 'abierto', del_dueno: false, orden: 0 },
  suppliers: { estado: 'por_pedir', orden: 0, ancla: 'arranque', ancla_necesita: 'arranque' },
  class_blocks: { activa: true, staff_visible: true, fecha_unica: null, piloto: false },
  class_types: { color: '#2a7f9e', staff_visible: true, orden: 0 },
  messages: { etapa: 'general', staff_visible: true, orden: 0 },
  offers: { activa: true, orden: 0, permanente: false, estandar: false, sobre_estandar: false, exigir_inicio_en_vigencia: false }, offer_plans: { matricula: 0, controla_cupo: false, orden: 0, dias_regalo: 0, dias_congelamiento: 0, archivado: false, excepcion_piso: false, es_grupo: false, precios_grupo: null, disponible_desde: null, fecha_fin_fija: null, solo_nuevos: false, edad_minima: null },
  channels: { activo: true, staff_visible: true, orden: 0, vigente_desde: null, vigente_hasta: null },
  decisions: { estado: 'pendiente', orden: 0, ancla: 'arranque' }, gates: { ancla: 'arranque' }, catalogs: { efecto: null, orden: 0, activo: true }, decision_rules: { activa: true, orden: 0 },
  partners: { estado: 'candidato', orden: 0 }, checklists: { dueno_visible: true, orden: 0 }, checklist_items: { hecho: false, orden: 0 },
  waves: { supuesto: true, orden: 0 }, fronts: { orden: 0 },
  criteria: { peso: 1, sugerido: false, orden: 0 }, member_cycle: { orden: 0 }, customer_profiles: { segmento_prioritario: false, orden: 0 },
  opening_hours: { staff_visible: true },
  staff_goals: { periodo: 'semana', vigente_hasta: null, origen: 'manual' },
  kpi_entries: { ...OP_COMUN, periodo: 'dia', consultas_anonimas: 0, visitas_anonimas: 0 },
  day_passes: { ...OP_COMUN, desde_papel: false, paper_batch_id: null, monto: 0, medio_pago: 'efectivo', autoriza_novedades: false, convertido_member_id: null, importado: false, import_batch_id: null },
  deliverable_updates: { ...OP_COMUN, evidencia_url: null, nota: null },
  headcount_counts: { ...OP_COMUN, desde_papel: false, paper_batch_id: null, instructor: null }, evidence_files: { ...OP_COMUN, nombre: null, fecha: null, deliverable_id: null }, prospects: { ...OP_COMUN, trae_volante: null, volante_amigo: false, volante_de: null, origen: null, origen_ref: null, desde_papel: false, paper_batch_id: null, se_inscribio: false, sin_consultas: false, vino_a_probar: false, tipo_visita: null, fecha_prueba: null, clase_probada: null, consentimiento_seguimiento: false, member_id: null, importado: false, import_batch_id: null },
  members: { ...OP_COMUN, permiso_apoderado: false, consentimiento_estado: null, origen: null, origen_ref: null, paper_batch_id: null, situacion: 'activo', autoriza_novedades: false, fecha_baja: null, ultima_asistencia: null, importado: false, import_batch_id: null },
  memberships: { ...OP_COMUN, grupo_id: null, dias_regalo_puntualidad: 0, campana_id: null, origen: null, origen_ref: null, tipo_inscripcion: null, desde_papel: false, paper_batch_id: null, medio_pago: 'efectivo', matricula_cobrada: 0, pago_en_cuotas: false, importado: false, import_batch_id: null, dias_congelamiento_derecho: 0, congelamiento_usado: false, congelado_desde: null, congelado_hasta: null },
  member_contacts: { ...OP_COMUN, tipo: 'renovacion', respuesta: 'sin_respuesta' },
  task_updates: { ...OP_COMUN }, change_requests: { ...OP_COMUN },
  cash_entries: { medio: 'efectivo' }, social_metrics: { videos: 0 }, manual_adjustments: { inscripciones: 0, reactivaciones: 0, referidos: 0 },
  image_authorizations: { firmada: false, menor: false },
};

const REQ = {
  day_passes: ['fecha', 'nombre', 'telefono'], catalogs: ['tipo', 'clave', 'etiqueta'], kpi_entries: ['fecha'], headcount_counts: ['fecha', 'hora', 'personas'], prospects: ['fecha', 'nombre'],
  members: ['nombres', 'apellidos'], memberships: ['member_id', 'tipo', 'fecha_inicio', 'monto_cobrado'], member_contacts: ['member_id'],
  cash_entries: ['fecha', 'tipo', 'concepto', 'monto'], social_metrics: ['fecha'], manual_adjustments: ['fecha'],
  task_updates: ['task_id', 'nuevo_estado'], deliverable_updates: ['deliverable_id', 'nuevo_estado'], evidence_files: ['tipo', 'path', 'mime', 'bytes'], change_requests: ['tabla', 'accion', 'descripcion'], image_authorizations: ['persona_nombre', 'fecha'],
  tasks: ['codigo', 'titulo'], suppliers: ['necesidad'], class_blocks: ['class_type_id'], class_types: ['nombre'], messages: ['categoria', 'titulo', 'cuerpo'],
  offers: ['numero', 'nombre', 'fecha_inicio', 'fecha_fin'], offer_plans: ['offer_id', 'nombre', 'precio', 'meses'], risks: ['nombre', 'probabilidad', 'impacto'],
  waves: ['codigo', 'nombre', 'fecha_inicio', 'fecha_fin'], deliverables: ['nombre'], staff_goals: ['trabajador_id', 'metrica', 'valor', 'vigente_desde'],
};
const noNeg = (r, cols) => cols.find((c) => r[c] != null && Number(r[c]) < 0);
/** Validaciones equivalentes a los CHECK de la base. Devuelven un mensaje o null. */
export function checkRow(table, r) {
  for (const c of REQ[table] || []) if (r[c] == null || r[c] === '') return `Falta un dato obligatorio (${c}).`;
  if (table === 'kpi_entries' && noNeg(r, ['consultas_anonimas', 'visitas_anonimas'])) return 'Los números no pueden ser negativos.';
  if (table === 'day_passes') {
    if (!celular9(r.telefono)) return 'El celular debe tener 9 dígitos.';
    if (String(r.nombre || '').trim() === '') return 'Falta el nombre.';
    if (Number(r.monto) < 0) return 'El monto no puede ser negativo.';
  }
  if (table === 'prospects' && r.se_inscribio && !r.vino_a_probar && !r.importado && !r.member_id) return 'Para marcar "Se inscribió" primero marca "Vino al negocio".';
  if (table === 'prospects' && r.vino_a_probar) {
    if (!r.tipo_visita) return 'Elige el tipo de visita.';
    if (!r.fecha_prueba) return 'Pon la fecha de la prueba.';
    if (!r.importado && !celular9(r.telefono)) return 'Quien vino a probar necesita un celular de 9 dígitos.';
  }
  if (table === 'evidence_files') {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(r.mime)) return 'La foto debe ser JPEG, PNG o WebP.';
    if (Number(r.bytes) > 5242880 || Number(r.bytes) <= 0) return 'La foto pesa más de 5 MB.';
    if (r.tipo === 'conteo' && !r.fecha) return 'Falta la fecha de la hoja del conteo.';
    if (r.tipo === 'entregable' && !r.deliverable_id) return 'Falta el entregable.';
  }
  if (table === 'cash_entries' && !(Number(r.monto) > 0)) return 'El monto debe ser mayor que cero.';
  if (table === 'cash_entries' && !['ingreso', 'egreso'].includes(r.tipo)) return 'El tipo debe ser ingreso o egreso.';
  if (table === 'headcount_counts' && (Number(r.personas) < 0 || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(r.hora))) return 'Revisa la hora y el número de personas.';
  if (table === 'memberships' && (Number(r.monto_cobrado) < 0 || !['inscripcion_nueva', 'renovacion', 'segunda_cuota'].includes(r.tipo))) return 'Revisa el tipo y el monto cobrado.';
  if (table === 'memberships' && (Number(r.matricula_cobrada || 0) < 0 || Number(r.matricula_cobrada || 0) > Number(r.monto_cobrado))) return 'La matrícula no puede ser negativa ni mayor que el monto cobrado.';
  if (table === 'memberships' && r.fecha_fin && r.fecha_fin < r.fecha_inicio) return 'La fecha de fin debe ser después de la de inicio.';
  if (table === 'class_blocks') {
    if (r.activa && (r.dia == null || !r.hora_inicio || !r.hora_fin)) return 'Para activar una clase hay que definir día, hora de inicio y hora de fin.';
    if (r.hora_inicio && r.hora_fin && r.hora_fin <= r.hora_inicio) return 'La hora de fin debe ser después de la de inicio.';
  }
  if (table === 'change_requests' && !CAMBIOS_PERMITIDOS.includes(r.tabla)) return 'Ese tipo de cambio no se puede proponer.';
  if (table === 'offer_plans' && (Number(r.meses) <= 0 || Number(r.precio) < 0)) return 'Revisa el precio y los meses.';
  if (table === 'offer_plans' && (!Number.isInteger(Number(r.dias_congelamiento ?? 0)) || Number(r.dias_congelamiento ?? 0) < 0)) return 'Los días de congelamiento son un número entero de 0 o más (0 = sin congelamiento).';
  if (table === 'memberships' && (!Number.isInteger(Number(r.dias_congelamiento_derecho ?? 0)) || Number(r.dias_congelamiento_derecho ?? 0) < 0)) return 'Los días de congelamiento son un número entero de 0 o más.';
  return null;
}
