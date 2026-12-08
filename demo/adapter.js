// Adaptador "demo": guarda en memoria y localStorage, carga el seed del informe y simula los roles
// aplicando las MISMAS reglas que supabase/schema.sql (autoría, estados, visibilidad, DNI oculto). Solo para probar la interfaz.
// Vive en demo/, FUERA de web/: en Cloudflare solo se sube web/, así que ningún dato del seed ni socio ficticio viaja como archivo.
import seed from './seed.js';
import { OPERATIVAS, STAFF_CONTENIDO, ADMIN_Y_DUENO, SOLO_ADMIN, HIJAS, DEFAULTS, checkRow, CAMBIOS_PERMITIDOS, CAMPOS_SOCIO_CORREGIBLES, TODAS, LOTE_TABLAS } from '../js/data/meta.js';
import { aplicarConsulta } from '../js/data/consulta.js';
import { todayISO, tsToISO, addDays, diffDays, dow } from '../js/lib/dates.js';
import { normalizarCelular } from '../js/lib/socios.js';
import { celular9 } from '../js/lib/celular.js';
import { reglaFecha, validarAtencion } from '../js/lib/atender.js';
import { pausaHasta, topeDiarioDe, ultimoResultado, bloqueoPorResultado, construirCola, resumenTopes, etiquetasConTope, topePorPersona, divisorReparto } from '../js/lib/cola.js';
import { armarFilasSocios } from '../js/lib/socios.js';
import { puedeCongelar, ajusteReactivacion, validarDiasCongelamiento, estaCongelada } from '../js/lib/congelamiento.js';
import { congelamientoPermitido } from '../js/lib/parametros-negocio.js';
import { agruparVisitantes, configVisitantes } from '../js/lib/visitantes.js';
import { settingsMap } from '../js/lib/calc.js';
import { cajaDelDia, personaDeCaja, diferenciaCaja, otrosMedios, validarCierre, cierreAutomaticoEn, cierresAutoPendientes, puedeAgregarCobro } from '../js/lib/caja-personal.js';
import { cambiosTareasAuto } from '../js/lib/conteo.js';
import { esCierre } from '../js/lib/cierres.js';
import { ultimaMembresia } from '../js/lib/socios.js';
import { resultadosDeContactos } from '../js/lib/estado-cola.js';
import { configHoja } from '../js/lib/hoja.js';
import { guardarFoto, leerFoto, borrarFoto } from './fotos.js';
import { reglasDeVenta, validarGrupo, validarPiso, validarProspecto, validarMenor } from '../js/lib/reglas-venta.js';

const KEY = 'crm-demo-demo-v3';
const VERSION = 23;   // ronda 16B: candado duradero de Tomar (tabla contact_locks), Soltar, reasignación, seguimientos que no gastan los 20, divisor del reparto y datos de ejemplo con candados; ronda 16A: un solo flujo "Atender ahora" con fecha, nota y "Vino", notas visibles y nuevos contadores (Seguimientos); ronda 15: el texto A15 dice "desde el 1 de enero" y el deshacer de una carga cubre también los contactos fríos; ronda 14: tres contactos fríos del volanteo (importados, aprobados) y los tres textos de enero ligados a Campaña de grupo; ronda 13: dos socios sin celular ni DNI en los datos de ejemplo; ronda 12: interruptor de vigencia por oferta (exigir_inicio_en_vigencia) y orden de ofertas; ronda 11: precios y campañas nuevos, planes archivados, regalo por renovar a tiempo, conteo real del 19 y 20/11 (un estado guardado de la versión anterior se reinicia)
const VERSION_ANTERIOR_NOTA = 16;   // ronda 10: membresías con días de congelamiento, registro de congelamientos y parámetro nuevo; un estado guardado de la versión anterior se reinicia
/** Fecha con la que se ARMAN los datos de ejemplo (socios, cola, conteo): el primer día del plan (viernes 20/11/2026). */
export const DEMO_HOY = '2026-01-01';
const CODIGO_2FA_DEMO = '123456';
const U = {
  admin: 'd0000000-0000-4000-8000-00000000000a', owner: 'd0000000-0000-4000-8000-00000000000b',
  staff1: 'd0000000-0000-4000-8000-000000000001', staff2: 'd0000000-0000-4000-8000-000000000002', staff3: 'd0000000-0000-4000-8000-000000000003',
};
export const DEMO_USERS = [
  { id: U.admin, email: 'admin@demo.test', full_name: 'Administrador (demo)', role: 'admin', cargo: 'Administrador', active: true },
  { id: U.owner, email: 'dueno@demo.test', full_name: 'Dueño (demo)', role: 'owner', cargo: 'Dueño', active: true },
  { id: U.staff1, email: 'recepcion1@demo.test', full_name: 'Camila (demo)', role: 'staff', cargo: 'Recepción 1', active: true },
  { id: U.staff2, email: 'recepcion2@demo.test', full_name: 'Mateo (demo)', role: 'staff', cargo: 'Recepción 2', active: true },
  { id: U.staff3, email: 'comercial1@demo.test', full_name: 'Comercial 1 (demo)', role: 'staff', cargo: 'Comercial', active: true },
];
const err = (m) => { const e = new Error(m); e.userMessage = m; return e; };
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(16).slice(2) + Date.now().toString(16));
const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const nowIso = () => new Date().toISOString();
const NO_AUDIT = new Set(['audit_log', 'report_sections']);

function fresh() {
  const t = {};
  for (const name of TODAS) t[name] = clone(seed[name] || []);
  t.profiles = DEMO_USERS.map((u) => ({ id: u.id, full_name: u.full_name, role: u.role, cargo: u.cargo, active: u.active, created_at: nowIso() }));
  // CRM sin datos: solo los usuarios de prueba y la configuración neutra del seed. Todo lo demás arranca vacío y se carga desde la herramienta.
  for (const k of ['members', 'member_dni', 'memberships', 'member_contacts', 'day_passes', 'prospects', 'contact_leads', 'contact_reservations', 'contact_results', 'no_contact',
    'import_batches', 'contact_locks', 'schedule_shifts', 'contact_cap_overrides', 'staff_goals', 'headcount_counts', 'cash_closings', 'paper_batches', 'membership_freezes']) t[k] = [];
  return { v: VERSION, t, userId: null, hoy: null, auditSeq: 1, aal2: false, mfa: {} };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === VERSION) return s; } catch { /* sin almacenamiento */ }
  return null;
}

export function createDemoAdapter(cfg = {}) {
  // Doble candado (el principal está en web/js/data/modo.js): la demo (usuarios de prueba y código 123456) no arranca si la configuración trae datos de Supabase.
  if (String(cfg.supabaseUrl || '').trim() || String(cfg.supabaseAnonKey || '').trim() || cfg.modo === 'supabase') throw Object.assign(new Error('La demo no se abre con datos de Supabase en web/config.js.'), { userMessage: 'La demo no se abre con datos de Supabase en web/config.js.' });
  let state = load() || fresh();
  const listeners = new Set();
  const watchers = new Set();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* sin almacenamiento: sigue en memoria */ } };
  const emit = (table) => watchers.forEach((w) => { if (!w.tables || w.tables.includes(table)) setTimeout(() => w.cb({ table }), 0); });
  const me = () => (state.userId ? state.t.profiles.find((p) => p.id === state.userId && p.active) || null : null);
  const roleOf = () => me()?.role || null;
  const uid = () => me()?.id || null;
  const must = () => { if (!me()) throw err('No hay sesión iniciada. Vuelve a entrar.'); return me(); };
  // Ronda 12: "hoy" del demo arranca con la FECHA REAL del día en Lima y solo cambia si el administrador la cambia con "Simular hoy" (antes arrancaba siempre en el 20/11).
  const hoyDemo = () => state.hoy || todayISO();
  // Lo que se guarda en el demo lleva la fecha del "hoy" simulado (a mediodía de Lima), para que "Lo que guardé hoy", la caja de hoy y la cola coincidan con la pantalla.
  let tick = Math.floor(Date.now() / 1000) % 40000;
  const nowIso = () => new Date(Date.parse(hoyDemo() + 'T17:00:00.000Z') + (tick++ % 40000) * 1000).toISOString();
  const setting = (clave) => state.t.settings.find((s) => s.clave === clave)?.valor;
  const settingDemo = (clave, def) => { const v = setting(clave); return v == null ? def : v; };
  const paramsDemo = () => settingsMap(state.t.settings);
  // Verificación en dos pasos (simulada): admin y dueño necesitan haber confirmado el código si Ajustes lo exige (como la política aal2 de la base).
  const requiere2fa = () => { const r = roleOf(); return r === 'admin' ? settingDemo('exigir_2fa_admin', true) === true : r === 'owner' ? settingDemo('exigir_2fa_dueno', true) === true : false; };
  const aalOk = () => !requiere2fa() || state.aal2;

  // ------------------------------------------------ lectura (RLS)
  function canRead(table, row) {
    const role = roleOf(), id = uid();
    if (!role) return false;
    if (table === 'profiles') return row.id === id || aalOk();
    if (!aalOk()) return false;
    if (table === 'membership_freezes') return role === 'admin' || ((role === 'owner' || role === 'staff') && state.t.members.some((m) => m.id === row.member_id && canRead('members', m)));   // igual que las políticas membership_freezes_*
    if (table === 'catalogs') return true;
    if (table === 'contact_reservations' || table === 'contact_locks') return role === 'admin' || role === 'staff';   // ronda 16B: igual que la política contact_locks_sel (el dueño no lee nada de esto)
    if (table === 'paper_batches') return role === 'admin' || role === 'owner';
    if (table === 'team_notices') return role === 'admin' || (role === 'staff' && row.usuario_id === id);
    if (table === 'contact_results' && role === 'staff') return row.usuario_id === id;
    if (role === 'admin') return true;
    if (table === 'cash_closings') return role === 'staff' && row.persona_id === id;
    if (table === 'staff_goals') return role === 'staff' && row.trabajador_id === id && setting('equipo_ve_su_meta') !== false && !/comercial/i.test(String(me()?.cargo || ''));   // ronda 5: solo su propia meta
    if (table === 'week_closings') return role === 'owner' && row.estado === 'cerrada';
    if (table === 'headcount_counts' && role === 'staff') return false;      // ronda 5: el equipo no ve conteos
    if (SOLO_ADMIN.includes(table) || table === 'audit_log') return false;
    if (role === 'owner') {
      if (OPERATIVAS.includes(table)) return row.estado === 'aprobado';
      if (table === 'checklists') return setting('dueno_ve_listas') === true && row.dueno_visible !== false;
      if (table === 'checklist_items') { const c = state.t.checklists.find((x) => x.id === row.checklist_id); return setting('dueno_ve_listas') === true && !!c && c.dueno_visible !== false; }
      if (table === 'image_authorizations') return setting('dueno_ve_listas') === true;
      if (table === 'report_sections') return setting('dueno_ve_informe') === true;
      return true;
    }
    // equipo (staff)
    if (['prospects', 'day_passes', 'memberships'].includes(table) && row.desde_papel && row.atribuido_a === id) return true;   // ronda 7: lo cargado desde papel es de quien lo anotó
    if (OPERATIVAS.includes(table)) return table === 'members' ? (['aprobado', 'pendiente'].includes(row.estado) || row.creado_por === id) : row.creado_por === id;
    if (table === 'tasks') return row.responsable_id === id;
    if (table === 'deliverables') return row.responsable_id === id;      // ronda 5: solo los entregables que tiene asignados
    if (table === 'offers') return !!row.activa;
    if (HIJAS[table]) { const [pt, fk] = HIJAS[table]; if (pt !== 'offers') return false; const p = state.t.offers.find((x) => x.id === row[fk]); return !!(p && p.activa); }
    if (STAFF_CONTENIDO.includes(table)) return !!row.staff_visible;
    return false;
  }
  // ------------------------------------------------ escritura
  const miembroVisible = (mid) => state.t.members.some((m) => m.id === mid && canRead('members', m));
  function canInsert(table, row) {
    const role = roleOf();
    if (table === 'contact_locks') return false;   // ronda 16B: el candado solo lo escriben las funciones (ni siquiera el administrador escribe directo)
    if (role === 'admin') return true;
    if (role !== 'staff' || !OPERATIVAS.includes(table) || table === 'members') return false;
    if (row.estado !== 'pendiente' && !(row.estado == null)) return false;
    if (table === 'headcount_counts') return false;                           // ronda 5: los conteos los carga el admin
    if (table === 'deliverable_updates') return state.t.deliverables.some((d) => d.id === row.deliverable_id && d.responsable_id === uid());
    if (table === 'evidence_files') return row.tipo === 'entregable' && String(row.path || '').startsWith('entregables/' + uid() + '/') && state.t.deliverables.some((d) => d.id === row.deliverable_id && d.responsable_id === uid());
    if (table === 'task_updates') return state.t.tasks.some((t) => t.id === row.task_id && t.responsable_id === uid());
    if (table === 'memberships' || table === 'member_contacts') return miembroVisible(row.member_id);
    return true;
  }
  function canUpdate(table, old) {
    const role = roleOf();
    if (table === 'contact_locks') return false;
    if (role === 'admin') return true;
    return role === 'staff' && OPERATIVAS.includes(table) && table !== 'members' && old.creado_por === uid() && ['pendiente', 'rechazado'].includes(old.estado);
  }
  const canDelete = (table) => roleOf() === 'admin' && table !== 'contact_locks';
  let enCorrimiento = false;
  /** Lo mismo que datos_cola() de schema.sql (lo que el equipo puede ver de la cola). */
  function datosColaDemo(hoy) {
        const T = state.t, nombreDe = (id) => T.profiles.find((p) => p.id === id)?.full_name || '';
      return {
        hoy,
        personas_activas: T.profiles.filter((p) => p.role === 'staff' && p.active).length,
        cierres: (T.cola_cierres || []).filter((c) => cierreActivo(c.celular9, hoy)?.id === c.id).map((c) => ({ id: c.id, celular9: c.celular9, nombre: c.nombre, fecha: c.fecha, tipo: c.tipo, por: nombreDe(c.registrado_por), reservado_por: roleOf() === 'admin' && c.reservado_por ? nombreDe(c.reservado_por) : undefined })),
        topes_hoy: (T.contact_cap_overrides || []).filter((o) => o.fecha === hoy && (roleOf() !== 'staff' || o.persona_id === uid())).map((o) => ({ persona_id: o.persona_id, tope: o.tope })),
        prospectos: T.prospects.filter((p) => p.estado !== 'rechazado' && !p.sin_consultas && celular9(p.telefono)).map((p) => ({ id: p.id, fecha: p.fecha, nombre: p.nombre, telefono: celular9(p.telefono), se_inscribio: p.se_inscribio, vino_a_probar: p.vino_a_probar, tipo_visita: p.tipo_visita, fecha_prueba: p.fecha_prueba, consentimiento: p.consentimiento_seguimiento, estado: p.estado, importado: p.importado })),
        pases: T.day_passes.filter((d) => d.estado !== 'rechazado').map((d) => ({ celular9: d.telefono, nombre: d.nombre, fecha: d.fecha, autoriza: d.autoriza_novedades, convertido: !!d.convertido_member_id })),
        leads: clone(T.contact_leads),
        // ronda 16A: el último resultado de cada celular trae su nota y su próximo contacto (igual que public.datos_cola)
        resultados: (() => { const ult = new Map(); for (const r of T.contact_results.filter((x) => diffDays(x.fecha, hoy) <= 90)) { const p = ult.get(r.celular9); if (!p || r.fecha > p.fecha || (r.fecha === p.fecha && String(r.creado_en) > String(p.creado_en))) ult.set(r.celular9, r); }
          return T.contact_results.filter((r) => diffDays(r.fecha, hoy) <= 90).map((r) => ({ celular9: r.celular9, fecha: r.fecha, resultado: r.resultado, posponer_hasta: r.posponer_hasta, usuario_id: r.usuario_id, etiqueta: r.etiqueta, creado_en: r.creado_en, nota: ult.get(r.celular9) === r ? (r.notas ?? null) : null, proximo_contacto: ult.get(r.celular9) === r ? (r.proximo_contacto ?? null) : null })); })(),
        reservas: T.contact_reservations.filter((r) => r.fecha === hoy).map((r) => ({ id: r.id, celular9: r.celular9, fecha: r.fecha, usuario_id: r.usuario_id, usuario: nombreDe(r.usuario_id), etiqueta: r.etiqueta, estado: r.estado, nombre: r.nombre, fuente: r.fuente, fuente_id: r.fuente_id, modo: r.modo || 'normal', atendido_por: r.atendido_por || null, atendido_en: r.atendido_en || null, atribuido_a: r.atribuido_a || null, nota_cambio: r.nota_cambio || null, es_seguimiento: !!r.es_seguimiento })),
        // ronda 16B: los candados (igual que public.datos_cola): quién, desde cuándo, última actividad, lo último registrado (próximo contacto, "posponer hasta", nota) y si la persona sigue activa
        candados: (T.contact_locks || []).map((k) => { const ult = ultimoResultado(T.contact_results, k.celular9); const p = T.profiles.find((x) => x.id === k.usuario_id);
          return { celular9: k.celular9, usuario_id: k.usuario_id, usuario: p?.full_name || null, usuario_activo: !!p?.active, tomado_en: k.tomado_en, ultima_actividad: k.ultima_actividad, etiqueta: k.etiqueta, nombre: k.nombre, pausa_hasta: pausaHasta(T.contact_results, k.celular9, hoy, paramsDemo()),
            ultimo_en: ult?.creado_en || null, ultimo_resultado: ult?.resultado || null, proximo_contacto: ult?.proximo_contacto ?? null, posponer_hasta: ult?.posponer_hasta ?? null, nota: ult?.notas ?? null }; }),
        divisor_reparto: divisorReparto({ params: paramsDemo(), personas: T.profiles.filter((p) => p.role === 'staff' && p.active).length }),
        no_contactar: T.no_contact.map((n) => n.celular9),
        contactados_hoy: T.contact_reservations.filter((r) => r.fecha === hoy && ['activa', 'trabajada'].includes(r.estado) && (r.modo || 'normal') === 'normal' && !r.es_seguimiento).length,
      };
  }

  // ---- Ronda 5: tareas que se marcan hechas solas, y caja personal con cierre (mismas reglas que completar_tareas_auto y tg_caja_cerrada en schema.sql)
  const AUTO = new Set(['headcount_counts', 'evidence_files', 'week_closings']);
  function completarAuto() {
    const T = state.t;
    const cambios = cambiosTareasAuto(T.tasks, { cfg: configHoja(paramsDemo()), conteos: T.headcount_counts.filter((c) => c.estado === 'aprobado'),
      fotos: T.evidence_files.filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado'), cierres: T.week_closings, hoy: hoyDemo() });
    for (const c of cambios) {
      const t = T.tasks.find((x) => x.id === c.id); t.estado = c.estado; t.completada_en = c.estado === 'hecho' ? nowIso() : null;
      if (t.calculo === 'cierre_semana') T.deliverables.forEach((d) => { if (d.task_id === t.id) d.estado = c.estado === 'hecho' ? 'hecho' : 'pendiente'; });   // la hoja de la semana (entregable) sigue a su tarea
    }
  }
  const cierreDe = (persona, fecha) => state.t.cash_closings.find((c) => c.persona_id === persona && c.fecha === fecha);
  function cajaCerradaCheck(table, row, old) {
    if (!['memberships', 'day_passes'].includes(table) || row.importado) return;
    const cf = table === 'memberships' ? 'fecha_pago' : 'fecha', cm = table === 'memberships' ? 'monto_cobrado' : 'monto';
    if (old && row[cm] === old[cm] && row.medio_pago === old.medio_pago && row[cf] === old[cf]) return;     // solo cambió algo que no es caja (estado, comentario...)
    const persona = row.desde_papel ? row.atribuido_a : (row.creado_por || uid());
    if (row.desde_papel && !old) {   // carga desde papel: una caja cerrada A MANO no se toca; la que se cerró sola se recalcula después
      const c = cierreDe(persona, row[cf]);
      if (c && c.estado === 'cerrada' && c.tipo === 'manual') throw err('Esa caja está cerrada: reábrela primero (Caja del equipo).');
      return;
    }
    for (const f of [row[cf], old && old[cf]].filter(Boolean)) {
      const r = puedeAgregarCobro({ fecha: f, hoy: hoyDemo(), cierre: cierreDe(persona, f), esEquipo: false });
      if (!r.ok) throw err(r.motivo);
    }
    const r2 = puedeAgregarCobro({ fecha: row[cf], hoy: hoyDemo(), cierre: cierreDe(persona, row[cf]), esEquipo: roleOf() === 'staff' });
    if (!r2.ok) throw err(r2.motivo);
  }
  /** Crea el cierre AUTOMÁTICO de las cajas de días pasados con movimiento que nadie cerró (sin tarea programada: se crea al consultar). */
  function asegurarCierresAuto() {
    const T = state.t, hora = settingDemo('cierre_caja_automatico_hora', '00:00');
    const actividad = [...T.memberships.filter((m) => !m.importado && m.estado !== 'rechazado').map((m) => ({ persona: personaDeCaja(m), fecha: m.fecha_pago })),
      ...T.day_passes.filter((d) => !d.importado && d.estado !== 'rechazado').map((d) => ({ persona: personaDeCaja(d), fecha: d.fecha }))];
    const nuevos = cierresAutoPendientes(actividad, T.cash_closings, hoyDemo());
    for (const n of nuevos) {
      const c = cajaDelDia(T.memberships, T.day_passes, { fecha: n.fecha, persona: n.persona });
      T.cash_closings.push({ id: uuid(), persona_id: n.persona, fecha: n.fecha, efectivo_registrado: c.efectivo_registrado, efectivo_contado: null, diferencia: null, otros_medios: otrosMedios(c), nota: null,
        tipo: 'automatico', estado: 'cerrada', cerrada_en: new Date(cierreAutomaticoEn(n.fecha, hora)).toISOString(), historial: [], creado_por: n.persona });
    }
    if (nuevos.length) save();
  }
  // ------------------------------------------------ ronda 7: carga desde la hoja en papel (igual que tg_papel_*, _papel_recalcular_caja y anular_lote_papel)
  const TABLAS_PAPEL = ['prospects', 'day_passes', 'memberships', 'headcount_counts'];
  const fechaHecho = (table, r) => (table === 'memberships' ? r.fecha_pago : r.fecha);
  function papelAntes(table, row) {
    if (!TABLAS_PAPEL.includes(table)) return;
    if (!row.desde_papel) { if (row.paper_batch_id && roleOf() !== 'admin') throw err('Solo el administrador carga desde la hoja en papel.'); return; }
    if (roleOf() !== 'admin') throw err('Solo el administrador carga registros desde la hoja en papel.');
    const T = state.t, desde = String(settingDemo('papel_desde', '2026-01-01')), f = fechaHecho(table, row), hoy = hoyDemo();
    if (!f || f < desde || f > hoy) throw err(`La fecha del hecho debe estar entre el ${desde.split('-').reverse().join('/')} y hoy (las hojas en papel empiezan el ${desde.split('-').reverse().join('/')}).`);
    const vivo = (x) => x.estado !== 'rechazado';
    if (table === 'prospects' && T.prospects.some((p) => vivo(p) && p.fecha === f && ((row.sin_consultas && p.sin_consultas) || (!row.sin_consultas && !p.sin_consultas && celular9(row.telefono) && celular9(p.telefono) === celular9(row.telefono))))) throw err('Ya hay un registro igual para esa fecha (mismo celular o ya se anotó "Hoy no hubo consultas").');
    if (table === 'day_passes' && T.day_passes.some((d) => vivo(d) && d.fecha === f && d.telefono === row.telefono)) throw err('Ya hay un pase de día de ese celular en esa fecha.');
    if (table === 'memberships' && T.memberships.some((m) => vivo(m) && m.member_id === row.member_id && m.fecha_inicio === row.fecha_inicio && m.tipo === row.tipo)) throw err('Ya hay una inscripción de esa persona con la misma fecha de inicio.');
    if (table === 'headcount_counts' && T.headcount_counts.some((c) => vivo(c) && c.fecha === f && c.hora === row.hora)) throw err('Ya hay un conteo de esa fecha y esa toma.');
    row.estado = 'aprobado'; if (row.importado !== undefined) row.importado = false;
  }
  function recalcularCajaAuto(persona, fecha, motivo) {
    const c = cierreDe(persona, fecha);
    if (!c || c.tipo !== 'automatico' || c.estado !== 'cerrada') return;
    const caja = cajaDelDia(state.t.memberships, state.t.day_passes, { fecha, persona });
    (c.historial = c.historial || []).push({ en: nowIso(), por: uid(), motivo, antes: c.efectivo_registrado, despues: caja.efectivo_registrado });
    c.efectivo_registrado = caja.efectivo_registrado; c.otros_medios = otrosMedios(caja);
  }
  function papelDespues(table, row) { if (row.desde_papel && ['memberships', 'day_passes'].includes(table)) recalcularCajaAuto(row.atribuido_a, fechaHecho(table, row), 'Se cargó un cobro desde la hoja en papel'); }
  function anularLotePapel(args) {
    const T = state.t, b = (T.paper_batches || []).find((x) => x.id === args.p_batch);
    if (roleOf() !== 'admin') throw err('Solo el administrador anula una carga desde papel.');
    if (!b) throw err('No se encontró esa carga.');
    if (b.anulado_en) throw err('Esa carga ya se anuló.');
    const motivo = String(args.p_motivo || '').trim(), nota = `Anulado: carga desde hoja en papel del ${b.creado_en.slice(0, 10).split('-').reverse().join('/')}${motivo ? ` (${motivo})` : ''}`;
    let n = 0;
    for (const t of TABLAS_PAPEL) for (const r of T[t].filter((x) => x.paper_batch_id === b.id && x.estado !== 'rechazado')) { r.estado = 'rechazado'; r.comentario_revision = nota; n++; }
    for (const m of T.members.filter((x) => x.paper_batch_id === b.id && x.estado !== 'rechazado' && !T.memberships.some((s) => s.member_id === x.id && s.estado !== 'rechazado'))) { m.estado = 'rechazado'; m.comentario_revision = nota; }
    b.anulado_en = nowIso(); b.anulado_por = uid(); b.motivo_anulacion = motivo || null;
    for (const r of [...T.memberships.filter((x) => x.paper_batch_id === b.id).map((x) => [x.atribuido_a, x.fecha_pago]), ...T.day_passes.filter((x) => x.paper_batch_id === b.id).map((x) => [x.atribuido_a, x.fecha])]) recalcularCajaAuto(r[0], r[1], 'Se anuló una carga desde la hoja en papel');
    save(); emit('paper_batches'); return { anuladas: n };
  }
  const cajaCompleta = (persona, fecha) => {
    const T = state.t, c = cajaDelDia(T.memberships, T.day_passes, { fecha, persona }), cierre = cierreDe(persona, fecha);
    return { ...c, cierre: clone(cierre) || null, cerrada: !!cierre && cierre.estado === 'cerrada', hoy: hoyDemo() };
  };

  // Reserva de un contacto (equivale a public._reservar_contacto): una persona por número y día, tope compartido, No contactar, recontacto y fríos.
  function reservarContacto(usuario, celular, etiqueta, fuente, fuenteId, nombre, asignador) {
    const T = state.t, c9 = celular9(celular), hoy = hoyDemo();
    if (!c9) throw err('El celular no es válido (deben ser 9 dígitos).');
    if (T.no_contact.some((n) => n.celular9 === c9)) throw err('Esta persona pidió no ser contactada (lista "No contactar").');
    const conocido = T.members.some((m) => m.estado !== 'rechazado' && celular9(m.celular) === c9) || T.prospects.some((p) => p.estado !== 'rechazado' && celular9(p.telefono) === c9)
      || T.day_passes.some((d) => d.estado !== 'rechazado' && d.telefono === c9) || T.contact_leads.some((l) => celular9(l.telefono) === c9);
    if (!conocido) throw err('Ese número no está en la cola. Agrégalo primero con "Agregar contacto".');
    // ronda 16B: el candado (de otra persona o tuyo) se avisa antes que cualquier otra regla (igual que public._reservar_contacto)
    const kLock = lockDe(c9);
    if (kLock) { if (kLock.usuario_id === usuario) throw err('Ya es tuyo: está en "Los míos".'); throw err(`Lo tiene ${nombreDe(kLock.usuario_id) || 'otra persona'} desde el ${diaMes(kLock.tomado_en)}.`); }
    const res = ultimoResultado(T.contact_results, c9), dias = Number(settingDemo('dias_sin_recontacto', 1));
    const b = bloqueoPorResultado(res, hoy, { diasSinRecontacto: dias, catalogo: T.catalogs });
    if (b) throw err(b.permanente ? 'Ese número se marcó como equivocado.' : b.hasta ? `Esta persona está pospuesta hasta el ${b.hasta.split('-').reverse().join('/')}.` : `Ya se le escribió: no se recontacta antes de ${dias} día(s) después de un resultado.`);
    const ci = cierreActivo(c9, hoy);
    if (ci) throw err(`Esta persona ya se inscribió el ${ci.fecha.split('-').reverse().join('/')} (registrado por ${nombreDe(ci.registrado_por) || 'otra persona'}). Nadie del equipo puede tomarla; solo el administrador puede reabrirla en la cola.`);
    const pausa = pausaHasta(T.contact_results, c9, hoy, paramsDemo());
    if (pausa) throw err(`Esta persona está en pausa hasta el ${pausa.split('-').reverse().join('/')}: no contestó ${settingDemo('intentos_sin_respuesta', 3)} veces en ${settingDemo('ventana_intentos_dias', 7)} días.`);
    const vivas = T.contact_reservations.filter((r) => r.fecha === hoy && ['activa', 'trabajada'].includes(r.estado) && (r.modo || 'normal') === 'normal' && !r.es_seguimiento);   // ronda 16B: los seguimientos no cuentan
    // ronda 6: tope diario POR PERSONA (Recepción 1, 2 y Comercial; el admin y el dueño no tienen); quien reparte (admin) puede pasar por encima
    const rolUsuario = T.profiles.find((p) => p.id === usuario)?.role;
    if (rolUsuario === 'staff' && !asignador) {
      const tope = topeDiarioDe({ params: paramsDemo(), topesHoy: (T.contact_cap_overrides || []).filter((o) => o.fecha === hoy), uid: usuario });
      if (vivas.filter((r) => r.usuario_id === usuario).length >= tope) throw err(`Llegaste a tu tope de hoy (${tope} contactos). Lo que no alcances hoy vuelve a la cola mañana, empezando por lo más urgente.`);
    }
    // ronda 16B: máximo de contactos pendientes por persona (apagado con 0)
    const maxPend = Math.max(0, Number(settingDemo('max_seguimientos_persona', 0)) || 0);
    if (maxPend > 0 && !asignador && rolUsuario === 'staff') { const nPend = locksT().filter((k) => k.usuario_id === usuario).length; if (nPend >= maxPend) throw err(`Tienes ${nPend} contactos pendientes: atiende o suelta alguno antes de tomar nuevos.`); }
    // Ronda 5: tope por persona y por etiqueta (solo para quien toma por sí misma; el admin que reparte puede pasar por encima)
    if (!asignador && roleOf() === 'staff' && etiquetasConTope(paramsDemo()).includes(etiqueta)) {
      const d = datosColaDemo(hoy), filas = armarFilasSocios(T.members, T.memberships, [], hoy, Number(settingDemo('dias_por_vencer', 10)));
      const items = construirCola({ hoy, params: paramsDemo(), catalogo: T.catalogs, filasSocios: filas, prospectos: d.prospectos, pases: d.pases, leads: d.leads, resultados: d.resultados, reservas: d.reservas, noContactar: d.no_contactar, cierres: d.cierres || [], candados: d.candados, uid: null });
      const r = resumenTopes({ reservas: d.reservas, items, params: paramsDemo(), personas: d.personas_activas })[etiqueta];
      const mios = r ? (r.personas[usuario] || 0) : 0;
      if (r && mios >= r.tope) throw err(`Ya tienes ${mios} de ${r.tope} contactos "${{ por_vencer: 'Por vencer', vencido: 'Vencido' }[etiqueta] || etiqueta}" de hoy; deja algunos para la otra persona.`);
    }
    if (etiqueta === 'frio') {
      const fm = settingDemo('frios_modo', 'aprobar_antes');
      if (fm === 'apagado') throw err('Los contactos fríos están apagados en Ajustes.');
      const l = T.contact_leads.find((x) => x.id === fuenteId && x.tipo === 'frio');
      if (!l) throw err('No se encontró el contacto frío.');
      if (l.no_insistir) throw err('Ya no se insiste con este contacto frío (un solo intento).');
      if (fm === 'aprobar_antes' && l.aprobacion !== 'aprobado') throw err('Este contacto frío espera la aprobación del administrador.');
      if (T.contact_results.some((r) => r.celular9 === c9 && r.etiqueta === 'frio')) throw err('Con un contacto frío hay un solo intento.');
      const topeFrios = Number(settingDemo('tope_frios_dia', 5));
      if (vivas.filter((r) => r.etiqueta === 'frio').length >= topeFrios) throw err(`Se alcanzó el tope de contactos fríos de hoy (${topeFrios}).`);
    }
    const otra = T.contact_reservations.find((r) => r.fecha === hoy && ['activa', 'trabajada'].includes(r.estado) && r.celular9 === c9);
    if (otra) throw err('Reservado por ' + (T.profiles.find((p) => p.id === otra.usuario_id)?.full_name || 'otra persona'));
    const row = { id: uuid(), celular9: c9, fecha: hoy, usuario_id: usuario, etiqueta, fuente: fuente || 'otro', fuente_id: fuenteId || null, nombre: nombre || null, estado: 'activa', asignado_por: asignador || null, creado_en: nowIso(), modo: 'normal', atendido_por: null, atendido_en: null, atribuido_a: null, reemplaza_a: null, nota_cambio: null };
    T.contact_reservations.push(row);
    if (rolUsuario === 'staff') crearCandado(usuario, c9, etiqueta, nombre, row.id);   // ronda 16B: el candado a nombre de quien toma (o de a quien el administrador reparte)
    return row;
  }

  // ------------------------------------------------ Ronda 16B: el candado duradero (igual que public.contact_locks y sus funciones de schema.sql)
  const locksT = () => (state.t.contact_locks = state.t.contact_locks || []);
  const lockDe = (c9) => locksT().find((k) => k.celular9 === c9) || null;
  const diaMes = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }).split('-').reverse().slice(0, 2).join('/');
  const auditarCandado = (accion, antes, despues) => { const id = uid(); if (!id) return; state.t.audit_log.push({ id: state.auditSeq++, tabla: 'contact_locks', registro_id: (despues || antes).celular9, accion, antes: clone(antes) || null, despues: clone(despues) || null, usuario: id, en: nowIso() }); };
  function crearCandado(usuario, c9, etiqueta, nombre, reservationId) {
    if (lockDe(c9)) return null;
    const ahora = nowIso(), k = { celular9: c9, usuario_id: usuario, tomado_en: ahora, etiqueta: etiqueta || null, nombre: nombre || null, reservation_id: reservationId || null, ultima_actividad: ahora };
    locksT().push(k); auditarCandado('TOMAR', null, k); return k;
  }
  /** Quita el candado de un celular (motivo 'cierre' o 'soltar' para el historial) y devuelve quién lo tenía. */
  function quitarCandado(c9, motivo) { const i = locksT().findIndex((k) => k.celular9 === c9); if (i < 0) return null; const [k] = locksT().splice(i, 1); auditarCandado(motivo === 'cierre' ? 'CIERRE' : 'SOLTAR', k, null); return k.usuario_id; }
  const cambiarDueno = (k, usuario) => { const antes = clone(k); k.usuario_id = usuario; k.ultima_actividad = nowIso(); auditarCandado('REASIGNAR', antes, k); };
  const equipoActivo = (id) => state.t.profiles.some((p) => p.id === id && p.active && p.role === 'staff');

  // ------------------------------------------------ ronda 7: inscripciones que cierran la cola (igual que tg_cola_cierre, _cola_cierre_activo y reabrir_cola_cierre)
  const nombreDe = (id) => state.t.profiles.find((p) => p.id === id)?.full_name || '';
  const crearAviso = (usuario, texto, tipo, paraAdmin = false) => { (state.t.team_notices = state.t.team_notices || []).push({ id: uuid(), usuario_id: usuario || null, para_admin: paraAdmin, tipo, texto, creado_en: nowIso(), leido_en: null }); };
  function colaCierre(m) {
    if (!esCierre(m) || m.estado === 'rechazado') return;
    const socio = state.t.members.find((x) => x.id === m.member_id); const c9 = socio && celular9(socio.celular); if (!c9) return;
    state.t.cola_cierres = state.t.cola_cierres || [];
    if (state.t.cola_cierres.some((c) => c.membership_id === m.id)) return;
    const hoy = hoyDemo(), quien = nombreDe(m.atribuido_a) || 'Alguien del equipo', palabra = m.tipo === 'renovacion' ? 'la renovación' : 'la inscripción', nom = `${socio.nombres} ${socio.apellidos}`.trim();
    const cierre = { id: uuid(), celular9: c9, member_id: m.member_id, membership_id: m.id, nombre: nom, tipo: m.tipo, fecha: m.fecha_pago || hoy, registrado_por: m.atribuido_a, reservado_por: null, estado: 'activo', historial: [], creado_en: nowIso() };
    state.t.cola_cierres.push(cierre);
    let holder = null;
    for (const r of state.t.contact_reservations.filter((x) => x.celular9 === c9 && x.fecha === hoy && x.estado === 'activa')) {
      r.estado = 'liberada'; r.nota_cambio = `Se registró ${palabra} de ${nom}`;
      if (r.usuario_id !== m.atribuido_a) { crearAviso(r.usuario_id, `${quien} registró ${palabra} de ${nom}; tu reserva se cerró.`, 'reserva_cerrada'); holder = r.usuario_id; }
    }
    // ronda 16B: el candado se cierra y se avisa a su responsable si no fue quien inscribió (igual que public.tg_cola_cierre)
    const duenoCandado = quitarCandado(c9, 'cierre');
    if (duenoCandado && duenoCandado !== m.atribuido_a && duenoCandado !== holder) { crearAviso(duenoCandado, `${quien} registró ${palabra} de ${nom}; el contacto se cerró.`, 'reserva_cerrada'); holder = holder || duenoCandado; }
    if (holder) { cierre.reservado_por = holder; crearAviso(null, `Inscrita por ${quien}; estaba reservada por ${nombreDe(holder) || 'otra persona'} (${nom}).`, 'conflicto_cola', true); }
  }
  const cierreActivo = (c9, hoy) => (state.t.cola_cierres || []).filter((c) => c.celular9 === c9 && c.estado === 'activo').map((c) => ({ c, m: state.t.memberships.find((x) => x.id === c.membership_id) }))
    .find(({ m }) => m && m.estado !== 'rechazado' && (!m.fecha_fin || hoy < addDays(m.fecha_fin, -Number(settingDemo('dias_por_vencer', 10)))))?.c || null;

  // ---- Ronda 16A: un solo flujo "Atender ahora". Mismas reglas que public._preparar_resultado, _guardar_resultado, _lead_a_consulta y _atencion_directa (schema.sql).
  /** Valida resultado, fecha y nota (mensajes en español simple, los de lib/atender.js que también usa la pantalla) y dice dónde va la fecha: posponer_hasta (solo "Posponer") o proximo_contacto. Una fecha de un resultado que cierra se ignora. */
  function prepararResultado(resultado, fecha, nota, hoy) {
    const cat = state.t.catalogs.find((c) => c.tipo === 'resultado_contacto' && c.clave === resultado && c.activo);
    if (!cat) throw err('Resultado no válido: ' + resultado);
    const n = String(nota ?? '').trim() || null, f = fecha || null;
    const msg = validarAtencion({ clave: resultado, efecto: cat.efecto, fecha: f, nota: n, hoy }); if (msg) throw err(msg);
    const regla = reglaFecha(resultado, cat.efecto), out = { efecto: cat.efecto || null, posponer: null, proximo: null, nota: n };
    if (cat.efecto === 'posponer') out.posponer = f; else if (regla !== 'ninguna') out.proximo = f;
    return out;
  }
  /** Contacto (frío, tibio o externo) -> consulta: prospecto aprobado si lo hace el administrador, pendiente si lo hace el equipo. */
  function leadAConsulta(leadId, hoy) {
    const l = state.t.contact_leads.find((x) => x.id === leadId);
    if (!l || l.prospect_id) return null;
    const row = { ...clone(DEFAULTS.prospects), id: uuid(), fecha: hoy, nombre: l.nombre, telefono: l.telefono, consulta: 'Respondió a un mensaje de la cola de contactos', notas: l.notas, estado: roleOf() === 'admin' ? 'aprobado' : 'pendiente', consentimiento_seguimiento: l.consentimiento === 'si', canal_id: null, visita_agendada: null, plan: null, proximo_contacto: null };
    triggerOperativa('INSERT', null, row); state.t.prospects.push(row); l.prospect_id = row.id;
    return row;
  }
  /** Guarda UN resultado (una fila nueva, con su fecha y su nota) y sus efectos: "No contactar", frío sin respuesta ("No insistir") y frío con interés (pasa a consulta). */
  function guardarResultado(r, usuario, resultado, fecha, nota, plantilla, hoy) {
    const T = state.t, p = prepararResultado(resultado, fecha, nota, hoy);
    const out = { id: uuid(), celular9: r.celular9, fecha: r.fecha, reservation_id: r.id, etiqueta: r.etiqueta, fuente: r.fuente, fuente_id: r.fuente_id, resultado, posponer_hasta: p.posponer, proximo_contacto: p.proximo, plantilla: plantilla || null, notas: p.nota, usuario_id: usuario, creado_en: nowIso() };
    T.contact_results.push(out);
    let cierra = ['cierra', 'invalido', 'no_contactar'].includes(p.efecto), conv = null;   // ronda 16B: ¿este resultado cierra el contacto? (igual que public._resultado_cierra)
    if (p.efecto === 'no_contactar' && !T.no_contact.some((n) => n.celular9 === r.celular9)) T.no_contact.push({ celular9: r.celular9, nombre: r.nombre, motivo: 'Pidió no ser contactado', agregado_por: uid(), agregado_en: nowIso() });
    if (r.etiqueta === 'frio' && r.fuente_id) {
      if (['no_contesto', 'no_interesa'].includes(resultado) || ['posponer', 'no_contactar', 'invalido'].includes(p.efecto)) { const l = T.contact_leads.find((x) => x.id === r.fuente_id); if (l) l.no_insistir = true; cierra = true; }
      else if (['contesto_interesa', 'agendo_visita', 'vino'].includes(resultado)) conv = leadAConsulta(r.fuente_id, hoy);
    }
    // ronda 16B: tope de intentos "No contestó" (apagado con 0): al llegar a N intentos seguidos se cierra y se libera
    const maxIntentos = Math.max(0, Number(settingDemo('max_intentos_no_contesto', 0)) || 0);
    if (maxIntentos > 0 && resultado === 'no_contesto' && !cierra) {
      let nSeguidos = 0;
      for (const x of T.contact_results.filter((y) => y.celular9 === r.celular9).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.creado_en) < String(a.creado_en) ? -1 : 1))) { if (x.resultado !== 'no_contesto') break; nSeguidos++; }
      if (nSeguidos >= maxIntentos) { cierra = true; out.notas = out.notas ? `${out.notas} · Sin respuesta tras ${maxIntentos} intentos` : `Sin respuesta tras ${maxIntentos} intentos`; }
    }
    // ronda 16B: el candado: un resultado que cierra lo quita (y avisa a su responsable); cualquier otro solo mueve su "última actividad"; un frío convertido queda con candado a nombre de quien lo convirtió
    const k = lockDe(r.celular9);
    if (k) {
      if (cierra) { const dueno = quitarCandado(r.celular9, 'cierre'); if (dueno && dueno !== usuario) crearAviso(dueno, `${nombreDe(usuario) || 'Alguien del equipo'} cerró el contacto de ${r.nombre || k.nombre || 'la persona'}: ya no está en "Los míos".`, 'candado_cerrado'); }
      else k.ultima_actividad = nowIso();
    } else if (conv && T.profiles.find((x) => x.id === usuario)?.role === 'staff') crearCandado(usuario, r.celular9, 'tibio_consulto', conv.nombre || r.nombre, r.id);
    return out;
  }

  /** Atender ahora (un solo flujo). Tres caminos: (1) reserva ACTIVA tuya: se registra sobre ella (pasa a "trabajada"), sin crear otra ni gastar otro cupo; (2) contacto libre: reserva de atención directa; (3) lo tenía otra persona:
   *  su reserva pasa a "atendida por otra" y se le avisa. "Atendido por" queda fijo en quien llama (solo el administrador elige a otra persona). Igual que public._atencion_directa. */
  function atencionDirecta(usuario, celular, etiqueta, fuente, fuenteId, nombre, datos) {
    const T = state.t, c9 = celular9(celular), hoy = hoyDemo(), d = { ...(datos || {}) };
    if (!c9) throw err('El celular no es válido (deben ser 9 dígitos).');
    let por = String(d.atendido_por || '').trim();
    if (roleOf() !== 'admin') {
      if (d.atendido_por_id && d.atendido_por_id !== usuario) throw err('Solo el administrador puede poner a otra persona en "Atendido por".');
      d.atendido_por_id = usuario; por = String(T.profiles.find((p) => p.id === usuario)?.full_name || '').trim() || por || 'Equipo';
    }
    if (!por) throw err('Elige quién atendió a la persona.');
    if (d.atribuido_a && roleOf() !== 'admin') throw err('Solo el administrador atribuye una atención directa a una persona de Recepción.');
    const resultado = String(d.resultado || '').trim() || 'vino', nota = String(d.nota ?? d.que_buscaba ?? '').trim() || null, fecha = d.fecha || null;
    prepararResultado(resultado, fecha, nota, hoy);   // valida resultado, fecha y nota antes de tocar nada
    const otra = T.contact_reservations.find((r) => r.fecha === hoy && ['activa', 'trabajada'].includes(r.estado) && r.celular9 === c9);
    const kl = lockDe(c9);
    if (otra && otra.usuario_id === usuario) {   // camino 1: reserva propia
      if (otra.estado === 'trabajada') throw err('Ya registraste un resultado de hoy para esta persona.');
      otra.estado = 'trabajada'; guardarResultado(otra, usuario, resultado, fecha, nota, null, hoy); return otra;
    }
    if (kl && kl.usuario_id === usuario && !otra) {   // ronda 16B, camino 1b: contacto con tu candado de un día anterior: seguimiento (reserva es_seguimiento: no gasta los 20 ni el tope por etiqueta)
      const seg = { id: uuid(), celular9: c9, fecha: hoy, usuario_id: usuario, etiqueta: etiqueta || kl.etiqueta, fuente: fuente || 'otro', fuente_id: fuenteId || null, nombre: String(nombre || d.nombre || '').trim() || kl.nombre || null, estado: 'trabajada', asignado_por: null, creado_en: nowIso(),
        modo: 'normal', es_seguimiento: true, atendido_por: null, atendido_en: null, atribuido_a: null, reemplaza_a: null, nota_cambio: null };
      T.contact_reservations.push(seg); guardarResultado(seg, usuario, resultado, fecha, nota, null, hoy); return seg;
    }
    const conocido = T.members.some((m) => m.estado !== 'rechazado' && celular9(m.celular) === c9) || T.prospects.some((p) => p.estado !== 'rechazado' && celular9(p.telefono) === c9)
      || T.day_passes.some((x) => x.estado !== 'rechazado' && x.telefono === c9) || T.contact_leads.some((l) => celular9(l.telefono) === c9);
    let fid = fuenteId || null, fte = fuente || 'otro', etq = etiqueta, nom = String(nombre || d.nombre || '').trim();
    if (!conocido) {
      if (!nom) throw err('Escribe el nombre de la persona.');
      const tipo = d.tipo || 'consulta'; if (!['consulta', 'vino_a_probar'].includes(tipo)) throw err('Elige si es una consulta o si vino a probar.');
      const p = { ...clone(DEFAULTS.prospects), id: uuid(), fecha: hoy, nombre: nom, telefono: c9, consulta: nota, vino_a_probar: tipo === 'vino_a_probar',
        tipo_visita: tipo === 'vino_a_probar' ? (d.tipo_visita || 'visita_sin_clase') : null, fecha_prueba: tipo === 'vino_a_probar' ? hoy : null, trae_volante: d.trae_volante === undefined || d.trae_volante === null || d.trae_volante === '' ? null : !!d.trae_volante, volante_amigo: !!d.volante_amigo, volante_de: String(d.volante_de || '').trim() || null,
        estado: roleOf() === 'admin' ? 'aprobado' : 'pendiente', atribuido_a: d.atribuido_a || usuario };
      prospectoR11(p, null); triggerOperativa('INSERT', null, p); p.atribuido_a = d.atribuido_a || usuario; T.prospects.push(p);
      fid = p.id; fte = 'prospect'; etq = tipo === 'vino_a_probar' ? 'tibio_probo' : 'tibio_consulto';
    }
    let aviso = null;
    const hora = new Date(nowIso()).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false });
    if (otra) {
      const dueno = T.profiles.find((p) => p.id === otra.usuario_id)?.full_name || 'Otra persona';
      if (otra.estado === 'trabajada') throw err(`Ya tiene un resultado de hoy (lo registró ${dueno}).`);
      otra.estado = 'atendida_por_otra'; otra.nota_cambio = `Atendido por otra persona: ${por} a las ${hora}`; aviso = `${dueno} lo tenía reservado`;
      if (otra.usuario_id !== usuario) crearAviso(otra.usuario_id, `${nombreDe(usuario) || por} atendió a ${nom || otra.nombre || 'la persona'} a las ${hora}.`, 'atendida_por_otra');
    }
    // ronda 16B: presencial sobre un contacto con candado ajeno: el candado no cambia (salvo que el resultado cierre), pero el responsable se entera si no se le avisó ya por su reserva de hoy
    if (kl && kl.usuario_id !== usuario && kl.usuario_id !== otra?.usuario_id) crearAviso(kl.usuario_id, `${nombreDe(usuario) || por} atendió a ${nom || kl.nombre || 'la persona'} a las ${hora}.`, 'atendida_por_otra');
    const row = { id: uuid(), celular9: c9, fecha: hoy, usuario_id: usuario, etiqueta: etq, fuente: fte, fuente_id: fid, nombre: nom || nombre || null, estado: 'trabajada', asignado_por: null, creado_en: nowIso(),
      modo: 'atencion_directa', atendido_por: (() => { const pf = d.atendido_por_id && state.t.profiles.find((x) => x.id === d.atendido_por_id); return pf ? String(pf.full_name || '').replace(/\s*\(demo\)\s*/i, '').trim() || por : por; })(), atendido_por_id: d.atendido_por_id || null, atendido_en: nowIso(), atribuido_a: d.atribuido_a || null, reemplaza_a: otra?.id || null, nota_cambio: aviso };
    T.contact_reservations.push(row);
    guardarResultado(row, usuario, resultado, fecha, nota, null, hoy);
    return row;
  }

  function audit(tabla, accion, antes, despues) {
    const id = uid();
    if (!id || NO_AUDIT.has(tabla)) return;
    state.t.audit_log.push({ id: state.auditSeq++, tabla, registro_id: (despues || antes).id || (despues || antes).member_id, accion, antes: clone(antes) || null, despues: clone(despues) || null, usuario: id, en: nowIso() });
  }

  // Trigger de las tablas operativas (autoría y estados), igual que tg_operativa en schema.sql
  function triggerOperativa(op, old, row) {
    const id = uid(), esAdmin = roleOf() === 'admin';
    if (op === 'INSERT') {
      row.creado_por = id; row.creado_en = nowIso(); row.atribuido_por = id;
      if (!(esAdmin && row.atribuido_a)) row.atribuido_a = id;
      if (!esAdmin) {
        if (row.estado !== 'pendiente') throw err('El equipo solo puede guardar registros pendientes de revisión.');
        row.revisado_por = null; row.revisado_en = null; row.comentario_revision = null;
      }
      if (['aprobado', 'rechazado'].includes(row.estado)) { row.revisado_por = id; row.revisado_en = nowIso(); }
    } else {
      if (row.creado_por !== old.creado_por || row.creado_en !== old.creado_en) throw err('La etiqueta de autoría (creado_por, creado_en) no se puede cambiar.');
      if (!esAdmin) {
        if (!['pendiente', 'rechazado'].includes(old.estado)) throw err('Este registro ya fue aprobado y no se puede editar.');
        if (row.estado !== old.estado && row.estado !== 'pendiente') throw err('El equipo no puede aprobar ni rechazar registros.');
        if (row.atribuido_a !== old.atribuido_a || row.atribuido_por !== old.atribuido_por) throw err('Solo el administrador puede reasignar a quién se le cuenta un registro.');
        if (row.revisado_por !== old.revisado_por || row.revisado_en !== old.revisado_en || row.comentario_revision !== old.comentario_revision) throw err('El equipo no puede tocar las columnas de revisión.');
        row.estado = 'pendiente';
      } else {
        if (row.atribuido_a !== old.atribuido_a) row.atribuido_por = id;
        if (row.estado !== old.estado && ['aprobado', 'rechazado'].includes(row.estado)) { row.revisado_por = id; row.revisado_en = nowIso(); }
      }
      row.actualizado_en = nowIso();
    }
  }
  // Igual que tg_dos_cuotas_permitidas (schema.sql): con "Permitir el pago en dos cuotas" apagado no se crea un cobro nuevo en dos cuotas; los que ya lo estaban no se tocan.
  const MSG_DOS_CUOTAS = 'El pago en dos cuotas está desactivado. Cobra el plan completo o pídele al administrador que lo permita en Ajustes.';
  const dosCuotasOk = (row, old) => {
    if (row.pago_en_cuotas !== true || row.tipo === 'segunda_cuota' || (old && old.pago_en_cuotas === true)) return;
    if (setting('permitir_dos_cuotas') !== true) throw err(MSG_DOS_CUOTAS);
  };
  // Igual que tg_channels_reglas (schema.sql): solo se borra un canal que nunca se usó; tres canales los busca la herramienta por su nombre.
  const canalEspecial = (n) => n === 'No sabe / no dijo' || n === 'red social' || /^anuncios/i.test(n || '');
  const canalUsado = (c) => state.t.prospects.some((p) => p.canal_id === c.id) || state.t.members.some((m) => m.como_llego === c.nombre);
  const canalOk = (row, old) => {
    if (row.vigente_desde && row.vigente_hasta && row.vigente_hasta < row.vigente_desde) throw err('La fecha "hasta" no puede ser anterior a la fecha "desde".');
    if (!String(row.nombre || '').trim()) throw err('Escribe el nombre del canal.');
    if (old && canalEspecial(old.nombre) && row.nombre !== old.nombre) throw err('Este canal lo usa la herramienta por su nombre: no se le cambia el nombre.');
  };
  // Igual que tg_profiles_protegidos (schema.sql): no se crean ni se borran perfiles; nadie asigna el rol de administrador; el administrador no cambia de rol ni se desactiva.
  const perfilOk = (row, old) => {
    if (row.id !== old.id || row.created_at !== old.created_at) throw err('El identificador y la fecha de alta de un perfil no se cambian.');
    if (old.role === 'admin' && row.role !== old.role) throw err('El rol del administrador no se cambia desde la herramienta.');
    if (old.role === 'admin' && old.active && !row.active) throw err('El administrador no se desactiva desde la herramienta.');
    if (row.role === 'admin' && old.role !== 'admin') throw err('El rol de administrador no se asigna desde la herramienta.');
  };
  // Igual que tg_congelamiento (schema.sql): al vender, la membresía copia los días de su plan; nadie toca a mano el estado del congelamiento; solo el administrador corrige los días y solo si no se usaron.
  const congelamientoAlInsertar = (row) => {
    row.dias_congelamiento_derecho = row.tipo === 'segunda_cuota' ? 0 : Number(state.t.offer_plans.find((p) => p.id === row.plan_id)?.dias_congelamiento || 0);
    row.congelamiento_usado = false; row.congelado_desde = null; row.congelado_hasta = null;
  };
  const congelamientoAlActualizar = (row, old) => {
    if (row.congelamiento_usado !== old.congelamiento_usado || row.congelado_desde !== old.congelado_desde || row.congelado_hasta !== old.congelado_hasta) throw err('El congelamiento solo se registra con "Congelar" y se termina con "Reactivar ahora".');
    if (row.dias_congelamiento_derecho !== old.dias_congelamiento_derecho) {
      if (roleOf() !== 'admin') throw err('Solo el administrador corrige los días de congelamiento de una membresía.');
      if (old.congelamiento_usado) throw err('Esta membresía ya usó su congelamiento: sus días no se corrigen.');
    } else if (row.plan_id !== old.plan_id && !old.congelamiento_usado && row.tipo !== 'segunda_cuota') row.dias_congelamiento_derecho = Number(state.t.offer_plans.find((p) => p.id === row.plan_id)?.dias_congelamiento || 0);
  };
  const MSG_REGISTRO_CONGELAMIENTO = 'El registro de congelamientos solo lo escriben "Congelar" y "Reactivar ahora".';
  // Ronda 11 (igual que tg_r11_*, schema.sql): piso de precio de los planes, reglas de cada venta, precio por grupo, permiso del apoderado y volante del pase de prueba.
  const ventaR11 = (row, old) => {
    if (old) { row.dias_regalo_puntualidad = old.dias_regalo_puntualidad ?? 0; row.campana_id = old.campana_id ?? null; row.grupo_id = old.grupo_id ?? null; row.origen = old.origen ?? null; row.origen_ref = old.origen_ref ?? null; row.tipo_inscripcion = old.tipo_inscripcion ?? null; return; }
    row.origen = row.importado ? row.origen ?? null : null; row.origen_ref = row.importado ? row.origen_ref ?? null : null;
    const plan = state.t.offer_plans.find((p) => p.id === row.plan_id), oferta = plan && state.t.offers.find((o) => o.id === plan.offer_id);
    const r = reglasDeVenta({ m: row, plan, oferta, ofertas: state.t.offers, delSocio: state.t.memberships.filter((x) => x.member_id === row.member_id), params: paramsDemo(), hoy: hoyDemo() });
    if (r.error) throw err(r.error);
    if (row.importado && row.tipo_inscripcion) delete r.cambios.tipo_inscripcion;
    Object.assign(row, r.cambios);
  };
  const grupoR11 = (filas) => {
    const porGrupo = new Map();
    for (const r of filas) if (r.grupo_id && !r.importado) porGrupo.set(r.grupo_id + '|' + r.plan_id, r.plan_id);
    for (const [k, planId] of porGrupo) {
      const plan = state.t.offer_plans.find((p) => p.id === planId), grupo = k.split('|')[0];
      const m = validarGrupo({ plan, filas: state.t.memberships.filter((x) => x.grupo_id === grupo && x.plan_id === planId) }); if (m) throw err(m);
    }
  };
  // Ronda 12 (igual que tg_r12_oferta_orden): una oferta nueva va al final; una desactivada que se reactiva vuelve al final de la lista.
  const ofertaOrdenR12 = (row, old) => {
    const finDeLista = () => Math.max(0, ...state.t.offers.filter((o) => o.activa !== false && o.id !== row.id).map((o) => Number(o.orden) || 0)) + 1;
    if (!old) row.orden = finDeLista(); else if (row.activa !== false && old.activa === false) row.orden = finDeLista();
  };
  const planR11 = (row, old) => {
    if (!old || row.excepcion_piso !== old.excepcion_piso || row.archivado !== old.archivado) { if ((row.excepcion_piso || row.archivado) && roleOf() !== 'admin') throw err('Solo el administrador cambia la marca de excepción al piso o archiva un plan.'); }
    const m = validarPiso(row, paramsDemo()); if (m) throw err(m);
  };
  const socioR11 = (row, old) => {
    if (row.importado) return;
    if (old && row.fecha_nacimiento === old.fecha_nacimiento && row.permiso_apoderado === old.permiso_apoderado) return;
    const m = validarMenor(row, hoyDemo(), paramsDemo()); if (m) throw err(m);
  };
  const prospectoR11 = (row, old) => {
    if (old && ['telefono', 'tipo_visita', 'trae_volante', 'volante_amigo', 'volante_de'].every((k) => row[k] === old[k])) return;
    const m = validarProspecto(row, celular9); if (m) throw err(m);
    if (!row.volante_amigo) row.volante_de = null;
  };
  // Igual que congelar_membresia y reactivar_congelamiento (schema.sql): mismas reglas, mismos mensajes, mismo efecto.
  function congelarRpc(name, args, role) {
    if (!['admin', 'staff'].includes(role)) throw err(name === 'congelar_membresia' ? 'Solo Recepción y el administrador congelan membresías.' : 'Solo Recepción y el administrador reactivan una membresía congelada.');
    if (!aalOk()) throw err('Se necesita la verificación en dos pasos para esta acción.');
    const T = state.t, hoy = args.p_hoy || hoyDemo(), m = T.memberships.find((x) => x.id === args.p_membership_id);
    if (name === 'reactivar_congelamiento') {
      const f = T.membership_freezes.find((x) => x.membership_id === args.p_membership_id);
      if (!f || !m || f.fecha_fin_real || hoy < f.fecha_inicio || hoy >= f.fecha_fin_prevista) throw err('Esta membresía no está congelada ahora.');
      const aj = ajusteReactivacion({ fin: m.fecha_fin, dias: f.dias, desde: f.fecha_inicio, hoy }), antes = clone(m);
      m.fecha_fin = aj.nuevaFin; m.congelado_hasta = hoy; Object.assign(f, { fecha_fin_real: hoy, reactivado_por: uid(), reactivado_en: nowIso() });
      audit('memberships', 'UPDATE', antes, m); save(); emit('memberships'); emit('membership_freezes');
      return { membership_id: m.id, dias_usados: aj.diasUsados, dias_perdidos: aj.diasPerdidos, nueva_fin: aj.nuevaFin, vuelve: hoy };
    }
    if (!congelamientoPermitido(paramsDemo())) throw err('El congelamiento está desactivado. Pídele al administrador que lo permita en Ajustes.');
    if (!m || m.estado !== 'aprobado' || m.tipo === 'segunda_cuota') throw err('No se encontró una membresía aprobada para congelar.');
    const socio = T.members.find((x) => x.id === m.member_id), propias = T.memberships.filter((x) => x.member_id === m.member_id);
    const p = puedeCongelar({ socio, membresias: propias, hoy, params: paramsDemo() });
    if (!p.ok && ['baja', 'socio_pendiente'].includes(p.codigo)) throw err(p.motivo);
    if (p.membresia && p.membresia.id !== m.id) throw err('Solo se congela la última membresía del socio.');
    if (!p.ok) throw err(p.motivo);
    const dias = args.p_dias, msg = validarDiasCongelamiento(dias, p.maximo); if (msg) throw err(msg);
    if (!String(args.p_motivo || '').trim()) throw err('Escribe el motivo del congelamiento.');
    const antes = clone(m), vuelve = addDays(hoy, Number(dias));
    m.fecha_fin = addDays(m.fecha_fin, Number(dias)); m.congelamiento_usado = true; m.congelado_desde = hoy; m.congelado_hasta = vuelve;
    const f = { id: uuid(), membership_id: m.id, member_id: m.member_id, fecha_inicio: hoy, dias: Number(dias), fecha_fin_prevista: vuelve, fecha_fin_real: null, motivo: String(args.p_motivo).trim(), creado_por: uid(), creado_en: nowIso(), reactivado_por: null, reactivado_en: null };
    T.membership_freezes.push(f);
    audit('memberships', 'UPDATE', antes, m); audit('membership_freezes', 'INSERT', null, f); save(); emit('memberships'); emit('membership_freezes');
    return { membership_id: m.id, desde: hoy, dias: Number(dias), vuelve, nueva_fin: m.fecha_fin };
  }
  const dupMembresia = (row, ignoreId) => {
    if (row.estado === 'rechazado') return;
    if (state.t.memberships.some((r) => r.id !== ignoreId && r.estado !== 'rechazado' && r.member_id === row.member_id && (r.plan_id || null) === (row.plan_id || null) && r.fecha_inicio === row.fecha_inicio && r.tipo === row.tipo)) {
      throw err('Este cobro ya fue registrado (mismo socio, plan, fecha de inicio y tipo). Avisa al administrador; si es otro cobro distinto, cambia la fecha de inicio.');
    }
  };

  // Efectos al aprobar (equivalentes a los triggers tg_apply_*)
  function efectos(table, old, row) {
    const aprobado = row.estado === 'aprobado' && (!old || old.estado !== 'aprobado');
    if (!aprobado) return;
    if (table === 'task_updates') {
      const t = state.t.tasks.find((x) => x.id === row.task_id);
      if (t) {
        t.estado = row.nuevo_estado; if (row.evidencia_url) t.evidencia_url = row.evidencia_url;
        t.completada_en = t.estado === 'hecho' ? (t.completada_en || nowIso()) : null;
        if (row.nuevo_estado === 'hecho') state.t.deliverables.filter((d) => d.task_id === t.id).forEach((d) => { d.estado = 'hecho'; if (row.evidencia_url) d.evidencia = row.evidencia_url; });
      }
    }
    if (table === 'deliverable_updates') {
      const d = state.t.deliverables.find((x) => x.id === row.deliverable_id);
      if (d) { d.estado = row.nuevo_estado; if (row.evidencia_url) d.evidencia = row.evidencia_url; }
      state.t.evidence_files.forEach((f) => { if (f.deliverable_id === row.deliverable_id && f.creado_por === row.creado_por && f.estado === 'pendiente') { f.estado = 'aprobado'; f.revisado_por = uid(); f.revisado_en = nowIso(); } });
    }
    if (table === 'change_requests') {
      if (!CAMBIOS_PERMITIDOS.includes(row.tabla)) throw err('Tabla no permitida en propuestas de cambio.');
      const lista = state.t[row.tabla];
      if (row.tabla === 'members') {
        if (row.accion !== 'actualizar') throw err('Solo se pueden pedir correcciones de datos de un socio.');
        const m = lista.find((x) => x.id === row.registro_id); if (!m) return;
        const datos = row.datos || {};
        if (datos.dni) { const dni = String(datos.dni).trim(), d = state.t.member_dni.find((x) => x.member_id === m.id); if (d) d.dni = dni; else state.t.member_dni.push({ member_id: m.id, dni }); m.dni_ultimos4 = dni.slice(-4); }   // ronda 13: un socio sin DNI recibe su fila
        for (const k of CAMPOS_SOCIO_CORREGIBLES) if (k in datos) m[k] = k.includes('celular') ? normalizarCelular(datos[k]) : datos[k];
        return;
      }
      const datos = { ...(row.datos || {}) }; ['id', 'staff_visible', 'creado_en'].forEach((k) => delete datos[k]);
      if (row.accion === 'eliminar') { const i = lista.findIndex((x) => x.id === row.registro_id); if (i >= 0) lista.splice(i, 1); }
      else if (row.accion === 'actualizar') { const x = lista.find((y) => y.id === row.registro_id); if (x) Object.assign(x, datos); }
      else lista.push({ ...clone(DEFAULTS[row.tabla] || {}), ...datos, id: uuid() });
    }
  }

  // Las consultas se aplican con el MISMO motor que usa la caché del navegador (web/js/data/consulta.js, semántica 'demo': idéntica a la que tenía este adaptador), así que leer directo y leer derivado dan lo mismo.
  const applyQuery = (rows, q = {}) => aplicarConsulta(rows, q, { semantica: 'demo' });

  function normalizar(table, row, old) {
    if (['day_passes', 'contact_leads', 'prospects'].includes(table) && row.telefono && celular9(row.telefono)) row.telefono = celular9(row.telefono);
    if (table === 'prospects' && !row.se_inscribio) row.plan = null;   // el plan solo se guarda si se inscribió
    if (table === 'members') {
      row.celular = normalizarCelular(row.celular); row.contacto_emergencia_celular = normalizarCelular(row.contacto_emergencia_celular);
      // igual que el trigger de la base: la fecha de baja se llena sola al dar de baja y se limpia al reactivar
      if (row.situacion === 'baja' && !row.fecha_baja) row.fecha_baja = hoyDemo();
      if (old && row.situacion === 'activo' && old.situacion === 'baja' && row.fecha_baja === old.fecha_baja) row.fecha_baja = null;
    }
  }
  // igual que tg_prospects_sin_consultas: "Hoy no hubo consultas" no se puede marcar si ese día ya hay consultas (se revisan TODAS las filas)
  function sinConsultasOk(row, ignoreId) {
    if (row.sin_consultas && row.estado !== 'rechazado' && state.t.prospects.some((p) => p.id !== ignoreId && p.fecha === row.fecha && !p.sin_consultas && p.estado !== 'rechazado')) throw err('Ese día ya tiene consultas anotadas: no se puede marcar "Hoy no hubo consultas".');
  }
  const cascada = (table, id) => {
    const T = state.t;
    if (table === 'gates') T.gate_items = T.gate_items.filter((x) => x.gate_id !== id);
    if (table === 'offers') { T.offer_plans = T.offer_plans.filter((x) => x.offer_id !== id); T.offer_finance = T.offer_finance.filter((x) => x.offer_id !== id); }
    if (table === 'checklists') T.checklist_items = T.checklist_items.filter((x) => x.checklist_id !== id);
    if (table === 'candidates') T.scores = T.scores.filter((x) => x.candidate_id !== id);
    if (table === 'criteria') T.scores = T.scores.filter((x) => x.criterion_id !== id);
    if (table === 'staff_goals') T.staff_goal_logros = T.staff_goal_logros.filter((x) => x.goal_id !== id);
    if (table === 'tasks') { T.task_updates = T.task_updates.filter((x) => x.task_id !== id); T.deliverables.forEach((d) => { if (d.task_id === id) d.task_id = null; }); }
    if (table === 'members') {
      T.memberships.filter((x) => x.member_id === id).forEach((x) => audit('memberships', 'DELETE', x, null));
      T.memberships = T.memberships.filter((x) => x.member_id !== id); T.member_contacts = T.member_contacts.filter((x) => x.member_id !== id); T.member_dni = T.member_dni.filter((x) => x.member_id !== id);
      T.members.forEach((m) => { if (m.recomendado_por === id) m.recomendado_por = null; });
    }
  };

  const api = {
    mode: 'demo',
    auth: {
      async init() { return me() ? { user: { id: me().id, email: DEMO_USERS.find((u) => u.id === me().id)?.email }, profile: clone(me()) } : null; },
      async signIn(email) {
        const u = DEMO_USERS.find((x) => x.email === String(email).trim().toLowerCase());
        if (!u) throw err('Correo o contraseña incorrectos. En el modo demo usa los botones de abajo.');
        return api.auth.signInAs(u.id);
      },
      async signInAs(id) { state.userId = id; state.aal2 = false; save(); const p = me(); const r = { user: { id, email: DEMO_USERS.find((u) => u.id === id)?.email }, profile: clone(p) }; listeners.forEach((f) => f('SIGNED_IN', r)); return r; },
      async signOut() { state.userId = null; state.aal2 = false; save(); listeners.forEach((f) => f('SIGNED_OUT', null)); },
      async resetPassword() { return true; },
      async updatePassword() { return true; },
      onChange(f) { listeners.add(f); return () => listeners.delete(f); },
      // Verificación en dos pasos del modo demo: código fijo 123456 (nota visible "demo" en la pantalla).
      mfa: {
        async estado() { must(); const req = requiere2fa(); return { requerido: req, nivel: state.aal2 ? 'aal2' : 'aal1', tieneFactor: !!state.mfa[uid()], demo: true, codigoDemo: CODIGO_2FA_DEMO }; },
        async inscribir() { must(); return { factorId: 'demo-factor', qr: null, secreto: 'DEMO-' + CODIGO_2FA_DEMO, demo: true }; },
        async verificar(codigo) { must(); if (String(codigo).trim() !== CODIGO_2FA_DEMO) throw err('Código incorrecto. En el modo demo el código es ' + CODIGO_2FA_DEMO + '.'); state.mfa[uid()] = true; state.aal2 = true; save(); return true; },
      },
    },
    async list(table, q) {
      must();
      if (!state.t[table]) throw err('Tabla desconocida: ' + table);
      return clone(applyQuery(state.t[table].filter((r) => canRead(table, r)), q));
    },
    /** Imita a leer_lote de la base (supabase/schema.sql): varias tablas de una lista CERRADA en una sola respuesta, con lo que RLS deja leer a este perfil (canRead, igual que list), exige el segundo paso
     *  como exigir_aal2 (admin y dueño) y acepta estados { tabla: estado } (de esas tablas solo las filas con ese estado). Devuelve { tabla: filas }; sin páginas, porque en la demo no hay máximo de filas por respuesta. */
    async leerLote(tablas, { estados = {} } = {}) {
      must();
      if (!Array.isArray(tablas) || !tablas.length) throw err('Indica las tablas que quieres leer.');
      const mala = tablas.find((t) => !LOTE_TABLAS.includes(t));
      if (mala !== undefined) throw err('Tabla no permitida: ' + mala);
      if (!aalOk()) throw err('Se necesita la verificación en dos pasos para esta acción.');
      if (Object.keys(estados || {}).some((t) => !tablas.includes(t))) throw err('Acción no válida');
      const out = {};
      for (const t of new Set(tablas)) {
        const todas = state.t[t] || [];
        const estado = (estados || {})[t];
        if (estado != null && !(OPERATIVAS.includes(t) || todas.some((r) => 'estado' in r))) throw err('La tabla ' + t + ' no tiene estado.');
        out[t] = clone(applyQuery(todas.filter((r) => canRead(t, r)), estado != null ? { eq: { estado } } : {}));
      }
      return out;
    },
    async insert(table, rows) {
      must();
      if (table === 'backup_runs') throw err('El registro de respaldos lo escribe solo el script de respaldo.');
      if (table === 'waves') throw err('No se pueden crear olas desde la herramienta.');   // igual que tg_waves_solo_metas
      if (table === 'profiles') throw err('Las cuentas se crean en el panel de Supabase, no desde la herramienta.');
      if (table === 'membership_freezes') throw err(MSG_REGISTRO_CONGELAMIENTO);
      const lista = Array.isArray(rows) ? rows : [rows];
      const out = [];
      const snapshot = clone(state.t);
      try {
        for (const input of lista) {
          const row = { ...clone(DEFAULTS[table] || {}), ...clone(input), id: input.id || uuid() };
          if (OPERATIVAS.includes(table) && !row.estado) row.estado = 'pendiente';
          if (table === 'member_contacts' && !row.fecha_hora) row.fecha_hora = hoyDemo() + 'T17:00:00.000Z';   // como el default now() de la base (a mediodía de Lima del día simulado)
          if (!canInsert(table, row)) throw err('No tienes permiso para hacer esto.');
          papelAntes(table, row);
          if (OPERATIVAS.includes(table)) triggerOperativa('INSERT', null, row);
          cajaCerradaCheck(table, row, null);
          if (table === 'tasks' && row.estado === 'hecho') row.completada_en = nowIso();
          normalizar(table, row);
          const m = checkRow(table, row); if (m) throw err(m);
          if (table === 'prospects') { sinConsultasOk(row); prospectoR11(row, null); }
          if (table === 'memberships') { dupMembresia(row); dosCuotasOk(row, null); congelamientoAlInsertar(row); ventaR11(row, null); }
          if (table === 'offer_plans') planR11(row, null);
          if (table === 'offers') ofertaOrdenR12(row, null);
          if (table === 'members') socioR11(row, null);
          if (table === 'channels') canalOk(row, null);
          if (table === 'social_metrics' && state.t.social_metrics.some((s) => s.fecha === row.fecha)) throw err('Ese dato ya existe (está repetido).');
          if (table === 'tasks' && state.t.tasks.some((t) => t.codigo === row.codigo)) throw err('Ya existe una tarea con ese código.');
          state.t[table].push(row);
          if (table === 'memberships') colaCierre(row);   // ronda 7: igual que tg_cola_cierre
          papelDespues(table, row);
          audit(table, 'INSERT', null, row);
          efectos(table, null, row);
          if (AUTO.has(table)) completarAuto();
          out.push(clone(row));
        }
        if (table === 'memberships') grupoR11(out);
      } catch (e) { state.t = snapshot; throw e; }
      save(); emit(table); return out;
    },
    async update(table, id, patch) {
      must();
      if (table === 'membership_freezes') throw err(MSG_REGISTRO_CONGELAMIENTO);
      const lista = state.t[table];
      const old = lista.find((r) => r.id === id);
      if (!old || !canRead(table, old)) throw err('No se pudo guardar: el registro no existe o no tienes permiso.');
      const row = { ...clone(old), ...clone(patch), id };
      if (!canUpdate(table, old, row)) throw err('No se pudo guardar: no tienes permiso, o el registro ya fue aprobado.');
      if (table === 'channels') canalOk(row, old);
      if (table === 'memberships') congelamientoAlActualizar(row, old);
      if (table === 'profiles') perfilOk(row, old);
      if (table === 'waves' && ['codigo', 'nombre', 'fecha_inicio', 'fecha_fin', 'orden', 'supuesto'].some((k) => row[k] !== old[k])) throw err('De una ola solo se cambian sus cuatro metas: consultas, visitas, inscripciones y consultas por semana.');
      const snapshot = clone(state.t);
      try {
        if (OPERATIVAS.includes(table)) triggerOperativa('UPDATE', old, row);
        cajaCerradaCheck(table, row, old);
        if (table === 'tasks' && old.compromiso_plan) {
          if (row.compromiso_plan !== old.compromiso_plan) throw err('El candado de un compromiso del plan no se quita desde la pantalla.');
          if (row.titulo !== old.titulo || row.descripcion !== old.descripcion || row.codigo !== old.codigo) throw err('Es un compromiso del plan: no se edita el título ni la descripción.');
          if ((row.fecha_inicio !== old.fecha_inicio || row.fecha_limite !== old.fecha_limite) && !enCorrimiento) throw err('Es un compromiso del plan: la fecha solo se mueve con "Correr cronograma".');
          if (row.responsable_id !== old.responsable_id && !(old.responsable_id == null && state.t.profiles.some((p) => p.id === row.responsable_id && p.role === 'admin'))) throw err('Es un compromiso del plan: el responsable no se cambia.');
        }
        if (table === 'tasks') { row.completada_en = row.estado === 'hecho' ? (old.estado === 'hecho' ? old.completada_en : row.completada_en || nowIso()) : null; }
        if (table === 'profiles' && id === uid() && (row.role !== old.role || row.active !== old.active)) throw err('No puedes cambiar tu propio rol ni desactivarte. Pídelo desde otra cuenta de administrador.');
        normalizar(table, row, old);
        const m = checkRow(table, row); if (m) throw err(m);
        if (table === 'prospects') { sinConsultasOk(row, id); prospectoR11(row, old); }
        if (table === 'memberships') { dupMembresia(row, id); dosCuotasOk(row, old); ventaR11(row, old); }
        if (table === 'offer_plans') planR11(row, old);
        if (table === 'offers') ofertaOrdenR12(row, old);
        if (table === 'members') socioR11(row, old);
        const i = lista.findIndex((r) => r.id === id); lista[i] = row;
        if (JSON.stringify(old) !== JSON.stringify(row)) audit(table, 'UPDATE', old, row);
        efectos(table, old, row);
        if (AUTO.has(table)) completarAuto();
      } catch (e) { state.t = snapshot; throw e; }
      save(); emit(table); return clone(row);
    },
    async upsert(table, row, keys) {
      const ex = state.t[table].find((r) => keys.every((k) => r[k] === row[k]));
      if (table === 'member_dni') { if (roleOf() !== 'admin') throw err('No tienes permiso para hacer esto.'); if (ex) { Object.assign(ex, row); save(); return clone(ex); } state.t.member_dni.push(clone(row)); save(); return clone(row); }
      return ex ? api.update(table, ex.id, row) : (await api.insert(table, row))[0];
    },
    async remove(table, id) {
      must();
      if (table === 'membership_freezes') throw err(MSG_REGISTRO_CONGELAMIENTO);
      const lista = state.t[table];
      const old = lista.find((r) => (table === 'member_dni' ? r.member_id : r.id) === id);
      if (!old || !canRead(table, old) || !canDelete(table)) throw err('No se pudo borrar: no tienes permiso o el registro ya fue aprobado.');
      if (table === 'tasks' && old.compromiso_plan) throw err('Es un compromiso del plan: no se borra.');
      if (table === 'waves') throw err('No se pueden borrar olas.');
      if (table === 'profiles') throw err('Los perfiles no se borran: se desactivan, para conservar el historial.');
      if (table === 'channels') { if (canalEspecial(old.nombre)) throw err('Este canal lo usa la herramienta por su nombre: no se borra.'); if (canalUsado(old)) throw err('Este canal ya se usó: no se borra, se archiva (así sigue en las consultas y los reportes antiguos).'); }
      lista.splice(lista.indexOf(old), 1);
      cascada(table, id);
      audit(table, 'DELETE', old, null);
      if (AUTO.has(table)) completarAuto();
      save(); emit(table);
    },
    async rpc(name, args = {}) {
      must();
      const role = roleOf(), hoy = args.p_hoy || hoyDemo();
      if (name === 'ping') return new Date().toISOString();
      if (name === 'revisar_registro') {
        if (role !== 'admin') throw err('Solo el administrador puede revisar.');
        const { p_tabla, p_id, p_accion, p_comentario } = args;
        if (!OPERATIVAS.includes(p_tabla)) throw err('Tabla no permitida: ' + p_tabla);
        if (!['aprobar', 'rechazar'].includes(p_accion)) throw err('Acción no válida');
        if (p_accion === 'rechazar' && !String(p_comentario || '').trim()) throw err('Al rechazar hay que explicar el motivo.');
        return api.update(p_tabla, p_id, { estado: p_accion === 'aprobar' ? 'aprobado' : 'rechazado', comentario_revision: p_comentario || null });
      }
      if (name === 'agregar_socio') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso para agregar socios.');
        const p = args.p || {}, dni = String(p.dni || '').trim();   // ronda 13: el DNI y el celular son opcionales (igual que agregar_socio en la base)
        if (dni && (dni.length < 6 || dni.length > 15)) throw err('El DNI no tiene un largo válido.');
        const prev = dni ? state.t.member_dni.find((d) => d.dni === dni) : null;
        if (prev) {
          const m = state.t.members.find((x) => x.id === prev.member_id);
          if (m && m.estado === 'rechazado') { state.t.members = state.t.members.filter((x) => x.id !== m.id); state.t.member_dni = state.t.member_dni.filter((d) => d.member_id !== m.id); }
          else throw err('Ya existe un socio con ese DNI.');
        }
        const row = {
          ...clone(DEFAULTS.members), id: uuid(), nombres: p.nombres, apellidos: p.apellidos, dni_ultimos4: dni ? dni.slice(-4) : null, fecha_nacimiento: p.fecha_nacimiento || null, celular: String(p.celular || '').trim() || null, correo: p.correo || null,
          distrito: p.distrito || null, contacto_emergencia_nombre: p.contacto_emergencia_nombre || null, contacto_emergencia_celular: p.contacto_emergencia_celular || null, como_llego: p.como_llego || null,
          recomendado_por: p.recomendado_por || null, autoriza_novedades: !!p.autoriza_novedades, autoriza_fecha: p.autoriza_fecha || null, autoriza_origen: p.autoriza_origen || null,
          situacion: p.situacion || 'activo', fecha_baja: p.situacion === 'baja' ? (p.fecha_baja || hoyDemo()) : null, ultima_asistencia: p.ultima_asistencia || null, importado: role === 'admin' && !!p.importado, import_batch_id: role === 'admin' ? (p.import_batch_id || null) : null, notas: p.notas || null, estado: role === 'admin' ? (p.estado || 'aprobado') : 'pendiente', atribuido_a: p.atribuido_a || null,
        };
        const snapshot = clone(state.t);
        try {
          row.permiso_apoderado = !!p.permiso_apoderado;
          triggerOperativa('INSERT', null, row); normalizar('members', row); socioR11(row, null);
          const m = checkRow('members', row); if (m) throw err(m);
          state.t.members.push(row); if (dni) state.t.member_dni.push({ member_id: row.id, dni });
          audit('members', 'INSERT', null, row); if (dni) audit('member_dni', 'INSERT', null, { member_id: row.id, dni });
        } catch (e) { state.t = snapshot; throw e; }
        save(); emit('members'); return clone(row);
      }
      if (name === 'socio_existe') {
        if (!['admin', 'staff'].includes(role)) return [];
        const dni = String(args.p_dni || '').trim(), cel = normalizarCelular(args.p_celular);   // ronda 13: un DNI o un celular vacío nunca es un duplicado
        for (const m of state.t.members) {
          if (m.estado === 'rechazado') continue;
          const porDni = dni && state.t.member_dni.some((d) => d.member_id === m.id && d.dni === dni);
          if (porDni || (cel && m.celular && m.celular === cel)) return [{ existe: true, por: porDni ? 'dni' : 'celular', socio_id: m.id, nombre: `${m.nombres} ${m.apellidos}` }];
        }
        return [];
      }
      if (name === 'congelar_membresia' || name === 'reactivar_congelamiento') return clone(congelarRpc(name, args, role));
      if (name === 'membresias_publicas') {
        return state.t.memberships.filter((m) => m.estado === 'aprobado' || (m.estado === 'pendiente' && ['admin', 'staff'].includes(role)))
          .map((m) => ({ id: m.id, member_id: m.member_id, tipo: m.tipo, parent_membership_id: m.parent_membership_id, fecha_inicio: m.fecha_inicio, fecha_fin: m.fecha_fin, estado: m.estado,
            offer_id: m.offer_id, plan_id: m.plan_id, plan: state.t.offer_plans.find((p) => p.id === m.plan_id)?.nombre || null, segunda_cuota_fecha: m.segunda_cuota_fecha, pago_en_cuotas: m.pago_en_cuotas,
            dias_congelamiento_derecho: m.dias_congelamiento_derecho ?? 0, congelamiento_usado: !!m.congelamiento_usado, congelado_desde: m.congelado_desde || null, congelado_hasta: m.congelado_hasta || null }));
      }
      if (name === 'cupos_por_plan') {
        const rows = [];
        for (const o of state.t.offers.slice().sort((a, b) => a.orden - b.orden)) {
          if (!(role === 'admin' || role === 'owner' || o.activa)) continue;
          for (const p of state.t.offer_plans.filter((x) => x.offer_id === o.id && x.controla_cupo).sort((a, b) => a.orden - b.orden)) {
            const vendidos = state.t.memberships.filter((s) => s.plan_id === p.id && s.estado === 'aprobado' && s.tipo !== 'segunda_cuota' && !s.importado).length;
            rows.push({ plan_id: p.id, offer_id: o.id, oferta: o.nombre, plan: p.nombre, cupo: p.cupo, vendidos, quedan: p.cupo == null ? null : Math.max(p.cupo - vendidos, 0), cierra_el: p.cierra_el });
          }
        }
        return rows;
      }
      if (name === 'resumen_dia') {
        asegurarCierresAuto();
        const T = state.t, vivo = (r) => r.estado !== 'rechazado', soloMio = role === 'staff';   // el equipo ve SOLO lo propio
        const mio = (r) => !soloMio || r.creado_por === uid();
        const porMedio = new Map();
        for (const m of T.memberships.filter((x) => x.fecha_pago === hoy && vivo(x) && !x.importado && mio(x))) {
          const a = porMedio.get(m.medio_pago) || { medio: m.medio_pago, total: 0, cobros: 0, por_revisar: 0, aprobado: 0, matricula: 0 };
          a.matricula += Number(m.matricula_cobrada || 0); a.total += Number(m.monto_cobrado); a.cobros++; if (m.estado === 'pendiente') a.por_revisar += Number(m.monto_cobrado); else a.aprobado += Number(m.monto_cobrado);
          porMedio.set(m.medio_pago, a);
        }
        const pases = T.day_passes.filter((d) => d.fecha === hoy && vivo(d) && !d.importado && mio(d));
        return { hoy, registro_dia: T.kpi_entries.some((k) => k.fecha === hoy && vivo(k)),
          seguimiento_hoy: T.prospects.some((p) => p.fecha === hoy && vivo(p)),
          caja: [...porMedio.values()].sort((a, b) => (a.medio < b.medio ? -1 : 1)), caja_cerrada: cierreDe(uid(), hoy)?.estado === 'cerrada',
          contactos_hoy: T.member_contacts.filter((c) => tsToISO(c.fecha_hora) === hoy && vivo(c) && mio(c)).length,
          pases_hoy: { n: pases.length, total: pases.reduce((a, d) => a + Number(d.monto || 0), 0) }, actualizado: nowIso() };
      }
      // ------------------------------------------------ ronda 5: cierre de semana (mismas reglas que cerrar_semana y reabrir_semana)
      if (name === 'cerrar_semana') {
        if (role !== 'admin') throw err('Solo el administrador cierra la semana.');
        const T = state.t, sem = args.p_semana, hoyX = args.p_hoy || hoyDemo(), d = args.p_datos || {};
        if (!sem || dow(sem) !== 1) throw err('La semana se identifica por su lunes.');
        if (hoyX < addDays(sem, 6)) throw err(`Todavía no es domingo: la semana se puede cerrar desde el domingo ${addDays(sem, 6).split('-').reverse().join('/')}.`);
        const prev = T.week_closings.find((w) => w.semana_inicio === sem);
        if (prev && prev.estado === 'cerrada') throw err('Esa semana ya está cerrada. Reábrela si hay que volver a cerrarla.');
        const falt = Array.isArray(d.faltantes) ? d.faltantes : [];
        const fila = { id: prev?.id || uuid(), semana_inicio: sem, semana_fin: addDays(sem, 6), estado: 'cerrada', indicadores: clone(d.indicadores || []), videos: d.videos === '' || d.videos == null ? null : Number(d.videos),
          incompleta: falt.length > 0, faltantes: clone(falt), notas: String(d.notas || '').trim() || null, cerrada_por: uid(), cerrada_en: nowIso(), historial: prev?.historial || [] };
        if (prev) T.week_closings[T.week_closings.indexOf(prev)] = fila; else T.week_closings.push(fila);
        completarAuto(); save(); emit('week_closings'); emit('tasks'); return clone(fila);
      }
      if (name === 'reabrir_semana') {
        if (role !== 'admin') throw err('Solo el administrador reabre una semana.');
        const w = state.t.week_closings.find((x) => x.semana_inicio === args.p_semana);
        if (!w || w.estado !== 'cerrada') throw err('Esa semana no está cerrada.');
        w.historial = [...(w.historial || []), { accion: 'reabierta', por: uid(), en: nowIso(), motivo: String(args.p_motivo || '').trim() || null, hoja_anterior: { indicadores: clone(w.indicadores), videos: w.videos, incompleta: w.incompleta, faltantes: clone(w.faltantes), cerrada_por: w.cerrada_por, cerrada_en: w.cerrada_en } }];
        w.estado = 'reabierta';
        completarAuto(); save(); emit('week_closings'); emit('tasks'); return clone(w);
      }
      // ------------------------------------------------ ronda 5: caja personal y cierre de caja (mismas reglas que caja_dia, cerrar_caja, reabrir_caja y caja_equipo)
      if (name === 'caja_dia') {
        if (!['admin', 'staff'].includes(role)) throw err('La caja personal es solo del equipo y del administrador.');
        asegurarCierresAuto();
        const persona = role === 'admin' ? (args.p_persona || uid()) : uid();
        return cajaCompleta(persona, args.p_fecha || hoyDemo());
      }
      if (name === 'cerrar_caja') {
        if (!['admin', 'staff'].includes(role)) throw err('Solo el equipo y el administrador cierran caja.');
        const msg = validarCierre({ fecha: args.p_fecha, hoy: hoyDemo(), contado: args.p_contado }); if (msg) throw err(msg);
        asegurarCierresAuto();
        const T = state.t, previo = cierreDe(uid(), args.p_fecha);
        if (previo && previo.estado === 'cerrada') throw err('Esa caja ya está cerrada. Si hay un error, pídele al administrador que la reabra.');
        const c = cajaDelDia(T.memberships, T.day_passes, { fecha: args.p_fecha, persona: uid() });
        const fila = { id: previo?.id || uuid(), persona_id: uid(), fecha: args.p_fecha, efectivo_registrado: c.efectivo_registrado, efectivo_contado: Math.round(Number(args.p_contado) * 100) / 100,
          diferencia: diferenciaCaja(c.efectivo_registrado, args.p_contado), otros_medios: otrosMedios(c), nota: String(args.p_nota || '').trim() || null, tipo: 'manual', estado: 'cerrada',
          cerrada_en: nowIso(), historial: previo?.historial || [], creado_por: uid() };
        if (previo) T.cash_closings[T.cash_closings.indexOf(previo)] = fila; else T.cash_closings.push(fila);
        save(); emit('cash_closings'); return clone(fila);
      }
      if (name === 'reabrir_caja') {
        if (role !== 'admin') throw err('Solo el administrador reabre una caja.');
        asegurarCierresAuto();
        const c = cierreDe(args.p_persona, args.p_fecha);
        if (!c) throw err('Esa caja no está cerrada.');
        if (c.estado !== 'cerrada') throw err('Esa caja ya está reabierta.');
        c.historial = [...(c.historial || []), { accion: 'reabierta', por: uid(), en: nowIso(), motivo: String(args.p_motivo || '').trim() || null, tipo_anterior: c.tipo, efectivo_registrado: c.efectivo_registrado, efectivo_contado: c.efectivo_contado, diferencia: c.diferencia }];
        c.estado = 'reabierta';
        save(); emit('cash_closings'); return clone(c);
      }
      if (name === 'caja_equipo') {
        if (role !== 'admin') throw err('Solo el administrador ve las cajas de cada persona.');
        asegurarCierresAuto();
        const T = state.t, f = args.p_fecha || hoyDemo();
        const personas = T.profiles.filter((p) => p.active && ['staff', 'admin'].includes(p.role)).filter((p) => {
          const c = cajaDelDia(T.memberships, T.day_passes, { fecha: f, persona: p.id });
          return c.cobros > 0 || !!cierreDe(p.id, f);
        }).sort((a, b) => (a.full_name < b.full_name ? -1 : 1)).map((p) => ({ ...cajaCompleta(p.id, f), nombre: p.full_name, cargo: p.cargo }));
        const suma = (k) => Math.round(personas.reduce((a, x) => a + Number(x[k] || 0), 0) * 100) / 100;
        return { fecha: f, personas, total: suma('total'), efectivo_registrado: suma('efectivo_registrado'),
          diferencia_total: Math.round(personas.filter((x) => x.cierre?.tipo === 'manual').reduce((a, x) => a + Number(x.cierre.diferencia || 0), 0) * 100) / 100, automaticos: personas.filter((x) => x.cierre?.tipo === 'automatico').length };
      }
      if (name === 'resumen_equipo_dueno') {
        const on = setting('dueno_ve_cumplimiento') === true;
        if (!(role === 'admin' || (role === 'owner' && on))) return [];
        const { p_desde, p_hasta } = args;
        return state.t.profiles.filter((p) => p.role === 'staff' && p.active).map((p) => {
          const ts = state.t.tasks.filter((t) => t.responsable_id === p.id && t.fecha_limite >= p_desde && t.fecha_limite <= p_hasta);
          return { trabajador_id: p.id, nombre: p.full_name, cargo: p.cargo,
            cierres: state.t.memberships.filter((s) => s.estado === 'aprobado' && s.tipo !== 'segunda_cuota' && !s.importado && s.atribuido_a === p.id && s.fecha_inicio >= p_desde && s.fecha_inicio <= p_hasta).length,
            tareas_asignadas: ts.length, tareas_hechas: ts.filter((t) => t.estado === 'hecho').length,
            tareas_a_tiempo: ts.filter((t) => t.estado === 'hecho' && t.completada_en && todayISO(new Date(t.completada_en)) <= t.fecha_limite).length };
        });
      }
      // ------------------------------------------------ ronda 4: cola de contactos, pases de día, cronograma, metas e importaciones (mismas reglas que schema.sql)
      if (name === 'requiere_2fa') return requiere2fa();
      if (name === 'leer_lote') {   // igual que leer_lote de la base: { tabla: { filas, siguiente } }, por páginas de p_limite filas (1.000 por defecto) desde p_desde[tabla]; la lista cerrada, el segundo paso y los estados los resuelve leerLote
        const lim = Math.min(Math.max(Math.floor(Number(args.p_limite ?? 1000)) || 1000, 1), 5000), desde = args.p_desde || {};
        const todo = await api.leerLote(args.p_tablas, { estados: args.p_estados || {} });
        return Object.fromEntries(Object.entries(todo).map(([t, filas]) => { const d = Math.max(Math.floor(Number(desde[t])) || 0, 0); return [t, { filas: filas.slice(d, d + lim), siguiente: filas.length > d + lim ? d + lim : null }]; }));
      }
      if (name === 'visitantes') {
        if (!['admin', 'staff'].includes(role)) throw err('Solo el administrador y el equipo ven los visitantes.');
        const cfg = configVisitantes(paramsDemo());
        return agruparVisitantes(state.t.day_passes.filter((d) => d.estado !== 'rechazado'), hoy, cfg).map((v) => ({ celular9: v.celular, nombre: v.nombre, pases: v.pases, ultimo: v.ultimo, viene_seguido: v.vieneSeguido, autoriza_novedades: v.autoriza, convertido: v.convertido }));
      }
      if (name === 'datos_cola') {
        if (!['admin', 'staff'].includes(role)) throw err('Solo el administrador y el equipo ven la cola.');   // ronda 8: el dueño no ve la cola
        return datosColaDemo(hoy);
      }
      // ------------------------------------------------ ronda 6: excepción del día del tope y resultados reales de los contactos (igual que fijar_tope_hoy y resultados_contactos)
      if (name === 'anular_lote_papel') return anularLotePapel(args);
      if (name === 'reabrir_cola_cierre') {
        if (role !== 'admin') throw err('Solo el administrador reabre una inscripción en la cola.');
        if (String(args.p_motivo || '').trim().length < 3) throw err('Escribe el motivo de la reapertura (por ejemplo "inscripción mal hecha").');
        const c = (state.t.cola_cierres || []).find((x) => x.id === args.p_cierre && x.estado === 'activo'); if (!c) throw err('No se encontró una inscripción bloqueada con ese número.');
        c.estado = 'reabierto'; c.historial.push({ por: uid(), en: nowIso(), motivo: String(args.p_motivo).trim() }); save(); emit('contact_reservations'); return clone(c);
      }
      if (name === 'marcar_aviso_leido') {
        const a = (state.t.team_notices || []).find((x) => x.id === args.p_aviso && !x.leido_en && (x.usuario_id === uid() || (x.para_admin && role === 'admin'))); if (a) { a.leido_en = nowIso(); save(); emit('team_notices'); } return null;
      }
      if (name === 'fijar_tope_hoy') {
        if (role !== 'admin') throw err('Solo el administrador cambia el tope de hoy.');
        if (!state.t.profiles.some((p) => p.id === args.p_persona && p.active && p.role === 'staff')) throw err('Elige a una persona del equipo.');
        const tope = Number(args.p_tope); if (!Number.isInteger(tope) || tope < 0 || tope > 1000) throw err('El tope debe ser un número entero entre 0 y 1000.');
        const dia = args.p_fecha || hoy; state.t.contact_cap_overrides = state.t.contact_cap_overrides || [];
        const previo = state.t.contact_cap_overrides.find((o) => o.persona_id === args.p_persona && o.fecha === dia);
        const anterior = previo ? previo.tope : Number(settingDemo('tope_diario_persona', 20));
        const cambio = { anterior, nuevo: tope, por: uid(), en: nowIso() };
        if (previo) { previo.tope = tope; previo.historial.push(cambio); previo.actualizado_en = nowIso(); }
        else state.t.contact_cap_overrides.push({ id: uuid(), persona_id: args.p_persona, fecha: dia, tope, historial: [cambio], creado_por: uid(), creado_en: nowIso(), actualizado_en: null });
        save(); emit('contact_reservations'); return clone(previo || state.t.contact_cap_overrides.at(-1));
      }
      // ------------------------------------------------ ronda 8: resumen de ventas (ventas_registradas), carga de pendientes en bloque y su anulación (mismas reglas que schema.sql)
      if (name === 'ventas_registradas') {
        if (!['admin', 'owner'].includes(role)) throw err('Solo el administrador y el dueño ven el resumen de ventas.');
        const { p_desde, p_hasta } = args; if (!p_desde || !p_hasta || p_desde > p_hasta) throw err('El rango de fechas no es válido.');
        const T = state.t, socio = (id) => T.members.find((m) => m.id === id), plan = (id) => T.offer_plans.find((p) => p.id === id), nom = (m) => `${m.nombres} ${m.apellidos}`.trim();
        const ventas = T.memberships.filter((m) => ['aprobado', 'pendiente'].includes(m.estado) && !m.importado && m.fecha_pago >= p_desde && m.fecha_pago <= p_hasta && socio(m.member_id))
          .sort((a, b) => (a.fecha_pago < b.fecha_pago ? -1 : a.fecha_pago > b.fecha_pago ? 1 : String(a.creado_en).localeCompare(String(b.creado_en))))
          .map((m) => ({ id: m.id, fecha: m.fecha_pago, tipo: m.tipo, monto: Number(m.monto_cobrado), matricula: Number(m.matricula_cobrada || 0), estado: m.estado, member_id: m.member_id,
            nombre: m.estado === 'aprobado' && socio(m.member_id).estado === 'aprobado' ? nom(socio(m.member_id)) : null, plan: plan(m.plan_id)?.nombre || null }));
        const segundas = T.memberships.filter((m) => m.pago_en_cuotas && m.segunda_cuota_fecha && m.tipo !== 'segunda_cuota' && m.estado !== 'rechazado' && !T.memberships.some((x) => x.tipo === 'segunda_cuota' && x.parent_membership_id === m.id && x.estado !== 'rechazado'))
          .map((m) => ({ member_id: m.member_id, monto: Math.round((Number(plan(m.plan_id)?.precio || 0) / 2) * 100) / 100, fecha: m.segunda_cuota_fecha }));
        const vencen = T.members.filter((s) => s.estado === 'aprobado' && s.situacion !== 'baja' && !T.memberships.some((m) => m.member_id === s.id && estaCongelada(m, hoy))).map((s) => ({ s, u: ultimaMembresia(T.memberships.filter((m) => m.member_id === s.id)) }))
          .filter(({ u }) => u && u.fecha_fin >= hoy && u.fecha_fin <= addDays(hoy, 7)).map(({ s, u }) => ({ member_id: s.id, fin: u.fecha_fin, monto: Number(plan(u.plan_id)?.precio || 0), nombre: nom(s) }));
        const metas_cierres = (T.team_weekly_goals || []).filter((g) => g.metrica === 'cierres').map((g) => ({ semana_inicio: g.semana_inicio, valor: Number(g.valor) })).sort((a, b) => (a.semana_inicio < b.semana_inicio ? -1 : 1));
        return clone({ ventas, segundas, vencen, metas_cierres });
      }
      if (name === 'resultados_contactos') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso para ver los resultados de los contactos.');   // ronda 8: el dueño ya no los ve
        const persona = role === 'staff' ? uid() : args.p_persona || null;   // cada persona ve SOLO los suyos
        return resultadosDeContactos({ resultados: state.t.contact_results, prospectos: state.t.prospects, membresias: state.t.memberships, socios: state.t.members, catalogo: state.t.catalogs, desde: args.p_desde, hasta: args.p_hasta, persona });
      }
      if (['tomar_contacto', 'repartir_contacto'].includes(name)) {
        if (name === 'tomar_contacto' && !['admin', 'staff'].includes(role)) throw err('Solo el administrador y el equipo trabajan la cola de contactos.');
        if (name === 'repartir_contacto') { if (role !== 'admin') throw err('Solo el administrador reparte contactos.'); if (!state.t.profiles.some((p) => p.id === args.p_usuario && p.active && p.role === 'staff')) throw err('Elige a una persona del equipo.'); }
        if (name === 'tomar_contacto' && args.p_modo === 'atencion_directa') { const rr = atencionDirecta(uid(), args.p_celular, args.p_etiqueta, args.p_fuente || 'otro', args.p_fuente_id || null, args.p_nombre || null, args.p_datos); save(); emit('contact_reservations'); emit('prospects'); return clone(rr); }
        if (name === 'tomar_contacto' && args.p_modo && args.p_modo !== 'normal') throw err('Modo no válido: ' + args.p_modo);
        const r = reservarContacto(name === 'tomar_contacto' ? uid() : args.p_usuario, args.p_celular, args.p_etiqueta, args.p_fuente || 'otro', args.p_fuente_id || null, args.p_nombre || null, name === 'repartir_contacto' ? uid() : null);
        save(); emit('contact_reservations'); return clone(r);
      }
      if (['soltar_contacto', 'liberar_contacto', 'reasignar_contacto'].includes(name)) {
        const r = state.t.contact_reservations.find((x) => x.id === args.p_reserva);
        if (!r) throw err('No se encontró la reserva.');
        if (name === 'soltar_contacto') {
          if (!(role === 'admin' || (role === 'staff' && r.usuario_id === uid()))) throw err('Solo puedes soltar lo tuyo.');
          if (r.estado !== 'activa') throw err('Este contacto ya tiene un resultado: no se puede soltar.');
          r.estado = 'liberada';
          if (lockDe(r.celular9)?.usuario_id === r.usuario_id) quitarCandado(r.celular9, 'soltar');   // ronda 16B: también suelta el candado de ese contacto
        } else {
          if (role !== 'admin') throw err(name === 'liberar_contacto' ? 'Solo el administrador libera contactos ajenos.' : 'Solo el administrador reasigna contactos.');
          if (r.estado !== 'activa') throw err('No se encontró una reserva activa.');
          if (name === 'liberar_contacto') {
            r.estado = 'liberada';
            if (lockDe(r.celular9)?.usuario_id === r.usuario_id) { quitarCandado(r.celular9, 'soltar'); if (r.usuario_id !== uid()) crearAviso(r.usuario_id, `El administrador soltó a ${r.nombre || 'un contacto tuyo'}: volvió a la cola general.`, 'candado_soltado'); }
          } else {
            if (!equipoActivo(args.p_usuario)) throw err('Elige a una persona del equipo.');
            const kk = lockDe(r.celular9); if (kk && kk.usuario_id === r.usuario_id) cambiarDueno(kk, args.p_usuario);   // ronda 16B: el candado se va con el contacto
            r.usuario_id = args.p_usuario; r.asignado_por = uid();
          }
        }
        save(); emit('contact_reservations'); return null;
      }
      // ------------------------------------------------ ronda 16B: soltar y reasignar candados (igual que public.soltar_candado, reasignar_candado, reasignar_candados_de y soltar_candados_de)
      if (['soltar_candado', 'reasignar_candado', 'reasignar_candados_de', 'soltar_candados_de'].includes(name)) {
        const T = state.t, dia = hoy, nom = (id) => T.profiles.find((p) => p.id === id)?.full_name || '';
        if (name === 'soltar_candado') {
          if (!['admin', 'staff'].includes(role)) throw err('Solo el administrador y el equipo trabajan la cola de contactos.');
          const c9 = celular9(args.p_celular9); if (!c9) throw err('El celular no es válido (deben ser 9 dígitos).');
          const k = lockDe(c9); if (!k) throw err('Ese contacto no está tomado por nadie.');
          if (!(role === 'admin' || k.usuario_id === uid())) throw err('Solo puedes soltar lo tuyo.');
          for (const r of T.contact_reservations.filter((x) => x.celular9 === c9 && x.fecha === dia && x.estado === 'activa')) { r.estado = 'liberada'; r.nota_cambio = 'Se soltó el contacto'; }
          quitarCandado(c9, 'soltar');
          if (k.usuario_id !== uid()) crearAviso(k.usuario_id, `${nom(uid()) || 'El administrador'} soltó a ${k.nombre || 'un contacto tuyo'}: volvió a la cola general.`, 'candado_soltado');
        } else {
          if (role !== 'admin') throw err(name === 'soltar_candados_de' ? 'Solo el administrador suelta contactos ajenos.' : 'Solo el administrador reasigna contactos.');
          if (name === 'reasignar_candado') {
            const c9 = celular9(args.p_celular9); if (!c9) throw err('El celular no es válido (deben ser 9 dígitos).');
            if (!equipoActivo(args.p_usuario)) throw err('Elige a una persona del equipo.');
            const k = lockDe(c9); if (!k) throw err('Ese contacto no está tomado por nadie: usa "Repartir".');
            if (k.usuario_id === args.p_usuario) throw err(`Ya lo tiene ${nom(args.p_usuario) || 'esa persona'}.`);
            const antes = k.usuario_id;
            for (const r of T.contact_reservations.filter((x) => x.celular9 === c9 && x.fecha === dia && x.estado === 'activa')) { r.usuario_id = args.p_usuario; r.asignado_por = uid(); }
            cambiarDueno(k, args.p_usuario);
            crearAviso(antes, `${nom(uid()) || 'El administrador'} pasó a ${k.nombre || 'un contacto tuyo'} a ${nom(args.p_usuario)}.`, 'candado_reasignado');
            crearAviso(args.p_usuario, `${nom(uid()) || 'El administrador'} te pasó a ${k.nombre || 'un contacto'}: está en "Los míos".`, 'candado_reasignado');
          } else if (name === 'reasignar_candados_de') {
            if (!equipoActivo(args.p_destino)) throw err('Elige a una persona del equipo.');
            if (args.p_origen === args.p_destino) throw err('Elige a otra persona: no se puede pasar a la misma.');
            const mios = locksT().filter((k) => k.usuario_id === args.p_origen);
            for (const r of T.contact_reservations.filter((x) => x.fecha === dia && x.estado === 'activa' && x.usuario_id === args.p_origen && mios.some((k) => k.celular9 === x.celular9))) { r.usuario_id = args.p_destino; r.asignado_por = uid(); }
            for (const k of mios) cambiarDueno(k, args.p_destino);
            if (mios.length) { crearAviso(args.p_origen, `${nom(uid()) || 'El administrador'} pasó ${mios.length} contacto(s) tuyos a ${nom(args.p_destino)}.`, 'candado_reasignado'); crearAviso(args.p_destino, `${nom(uid()) || 'El administrador'} te pasó ${mios.length} contacto(s) de ${nom(args.p_origen) || 'otra persona'}: están en "Los míos".`, 'candado_reasignado'); }
            save(); emit('contact_reservations'); return mios.length;
          } else {
            const mios = locksT().filter((k) => k.usuario_id === args.p_origen);
            for (const k of [...mios]) { for (const r of T.contact_reservations.filter((x) => x.celular9 === k.celular9 && x.fecha === dia && x.estado === 'activa')) { r.estado = 'liberada'; r.nota_cambio = 'Se soltó el contacto'; } quitarCandado(k.celular9, 'soltar'); }
            if (mios.length) crearAviso(args.p_origen, `${nom(uid()) || 'El administrador'} soltó ${mios.length} contacto(s) tuyos: volvieron a la cola general.`, 'candado_soltado');
            save(); emit('contact_reservations'); return mios.length;
          }
        }
        save(); emit('contact_reservations'); return null;
      }
      if (name === 'registrar_resultado_contacto') {
        const r = state.t.contact_reservations.find((x) => x.id === args.p_reserva);
        if (!r) throw err('No se encontró la reserva.');
        if (!(role === 'admin' || (role === 'staff' && r.usuario_id === uid()))) throw err('Solo puedes registrar el resultado de lo tuyo.');
        if (r.estado !== 'activa') throw err('Este contacto ya tiene un resultado.');
        const out = guardarResultado(r, uid(), args.p_resultado, args.p_hasta || null, args.p_notas, args.p_plantilla, r.fecha); r.estado = 'trabajada';
        save(); emit('prospects'); emit('contact_leads');
        save(); emit('contact_reservations'); return clone(out);
      }
      if (name === 'notas_contacto') {   // ronda 16A: todas las atenciones del contacto (el dueño no tiene acceso)
        if (!['admin', 'staff'].includes(role)) throw err('Solo el administrador y el equipo ven el historial de un contacto.');
        const c9 = celular9(args.p_celular9); if (!c9) throw err('El celular no es válido (deben ser 9 dígitos).');
        return state.t.contact_results.filter((r) => r.celular9 === c9).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.creado_en) < String(a.creado_en) ? -1 : 1))
          .map((r) => ({ id: r.id, fecha: r.fecha, creado_en: r.creado_en, usuario_id: r.usuario_id, autor: state.t.profiles.find((p) => p.id === r.usuario_id)?.full_name || 'Alguien del equipo', resultado: r.resultado, proximo_contacto: r.proximo_contacto ?? null, posponer_hasta: r.posponer_hasta ?? null, nota: r.notas ?? null }));
      }
      if (name === 'agregar_contacto') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso para agregar contactos.');
        const p = args.p || {}, c9 = celular9(p.telefono), tipo = p.tipo, T = state.t, frio = settingDemo('frios_modo', 'aprobar_antes');
        if (!String(p.nombre || '').trim()) throw err('Falta el nombre.');
        if (!c9) throw err('El celular debe tener 9 dígitos.');
        if (!['tibio', 'externo', 'frio'].includes(tipo)) throw err('Elige el tipo de contacto.');
        if (!String(p.como_conocio || '').trim()) throw err('Cuenta cómo lo conociste.');
        if (tipo !== 'frio' && !p.consentimiento) throw err('Un contacto tibio o externo necesita su consentimiento.');
        if (tipo === 'frio' && frio === 'apagado') throw err('Los contactos fríos están apagados en Ajustes.');
        const dup = (T.members.find((m) => m.estado !== 'rechazado' && celular9(m.celular) === c9) && `ya es de ${(T.members.find((m) => m.estado !== 'rechazado' && celular9(m.celular) === c9))?.nombres} ${(T.members.find((m) => celular9(m.celular) === c9))?.apellidos} (socio)`)
          || (T.prospects.find((x) => x.estado !== 'rechazado' && celular9(x.telefono) === c9) && `ya es de ${T.prospects.find((x) => celular9(x.telefono) === c9).nombre} (prospecto)`)
          || (T.day_passes.find((x) => x.estado !== 'rechazado' && x.telefono === c9) && `ya es de ${T.day_passes.find((x) => x.telefono === c9).nombre} (pase de día)`)
          || (T.no_contact.some((n) => n.celular9 === c9) && 'está en la lista "No contactar"')
          || (T.contact_leads.find((l) => celular9(l.telefono) === c9) && `ya está en la cola como ${T.contact_leads.find((l) => celular9(l.telefono) === c9).nombre}`);
        if (dup) throw err(`Este número ${dup}.`);
        const lead = { id: uuid(), nombre: String(p.nombre).trim(), telefono: c9, tipo, como_conocio: String(p.como_conocio).trim(), consentimiento: tipo === 'frio' ? 'sin_consentimiento_previo' : 'si', notas: p.notas || null,
          aprobacion: tipo !== 'frio' ? 'no_aplica' : frio === 'aprobar_antes' ? 'pendiente' : 'aprobado', aprobado_por: null, aprobado_en: null, no_insistir: false, prospect_id: null, creado_por: uid(), creado_en: nowIso() };
        T.contact_leads.push(lead);
        if (tipo !== 'frio' || lead.aprobacion === 'aprobado') reservarContacto(uid(), c9, tipo === 'frio' ? 'frio' : 'referido_externo', 'lead', lead.id, lead.nombre, null);
        save(); emit('contact_leads'); emit('contact_reservations'); return clone(lead);
      }
      if (name === 'aprobar_frio') {
        if (role !== 'admin') throw err('Solo el administrador aprueba contactos fríos.');
        const l = state.t.contact_leads.find((x) => x.id === args.p_lead && x.tipo === 'frio' && x.aprobacion === 'pendiente');
        if (!l) throw err('No se encontró un contacto frío pendiente.');
        l.aprobacion = args.p_aprobar ? 'aprobado' : 'rechazado'; l.aprobado_por = uid(); l.aprobado_en = nowIso();
        save(); emit('contact_leads'); return clone(l);
      }
      if (name === 'convertir_contacto_en_consulta') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso.');
        const l = state.t.contact_leads.find((x) => x.id === args.p_lead);
        if (!l) throw err('No se encontró el contacto.');
        if (l.prospect_id) throw err('Este contacto ya se convirtió en consulta.');
        const row = leadAConsulta(l.id, hoy);
        save(); emit('prospects'); emit('contact_leads'); return clone(row);
      }
      if (name === 'aplicar_corrimiento' || name === 'deshacer_corrimiento') {
        if (role !== 'admin') throw err('Solo el administrador corre el cronograma.');
        const T = state.t;
        const valor = (c) => (c.tabla === 'settings' ? T.settings.find((s) => s.clave === c.id)?.valor : (T[c.tabla].find((r) => r.id === c.id) || {})[c.campo]);
        const poner = (c, v) => { if (c.tabla === 'settings') { const s = T.settings.find((x) => x.clave === c.id); if (s) s.valor = v; } else { const r = T[c.tabla].find((x) => x.id === c.id); if (r) r[c.campo] = v; } };
        const PERMITIDOS = [['tasks', 'fecha_inicio'], ['tasks', 'fecha_limite'], ['deliverables', 'fecha_limite'], ['gates', 'fecha'], ['decisions', 'fecha_limite'], ['suppliers', 'se_necesita_el'], ['suppliers', 'pedir_antes_el'], ['settings', 'valor']];
        const snapshot = clone(state.t);
        try {
          if (name === 'aplicar_corrimiento') {
            const dias = Number(args.p_dias);
            if (!dias) throw err('Indica cuántos días (distinto de cero).');
            for (const c of args.p_cambios || []) {
              if (!PERMITIDOS.some(([t, f]) => t === c.tabla && f === c.campo)) throw err(`Campo no permitido: ${c.tabla}.${c.campo}`);
              if (valor(c) !== c.antes) throw err(`Los datos cambiaron mientras revisabas la vista previa (${c.codigo || c.id}). Vuelve a calcularla.`);
              poner(c, c.ahora);
            }
            const row = { id: uuid(), dias, hecho_por: uid(), en: nowIso(), cambios: clone(args.p_cambios || []), deshecho_en: null, deshecho_por: null, deshecho_resultado: null };
            T.schedule_shifts.push(row); save(); emit('tasks'); return row.id;
          }
          const ult = T.schedule_shifts.slice().sort((a, b) => (a.en < b.en ? 1 : -1))[0];
          if (!ult || ult.deshecho_en) throw err('No hay un corrimiento para deshacer. Solo se puede deshacer el último.');
          let ok = 0; const conflictos = [];
          for (const c of ult.cambios) { if (valor(c) === c.ahora) { poner(c, c.antes); ok++; } else conflictos.push(c); }
          ult.deshecho_en = nowIso(); ult.deshecho_por = uid(); ult.deshecho_resultado = { revertidos: ok, conflictos };
          save(); emit('tasks'); return { revertidos: ok, conflictos, dias: ult.dias };
        } catch (e) { state.t = snapshot; throw e; }
      }
      if (name === 'deshacer_importacion') {
        if (role !== 'admin') throw err('Solo el administrador deshace importaciones.');
        const T = state.t, b = T.import_batches.find((x) => x.id === args.p_batch);
        if (!b) throw err('No se encontró el lote.');
        if (b.deshecho_en) throw err('Este lote ya se deshizo.');
        // Ronda 15: igual que la función de la base: un lote puede traer socios, pases, prospectos y contactos fríos; se quita lo que no tenga actividad posterior, y con p_probar solo se cuenta.
        const probar = !!args.p_probar; let eliminados = 0, socios = 0, prospectos = 0, pases = 0, friosElim = 0, friosCons = 0; const omitidos = [], friosMotivos = {};
        const quitar = (tabla, id) => { if (!probar) T[tabla] = T[tabla].filter((x) => x.id !== id); eliminados++; };
        for (const m of T.members.filter((x) => x.import_batch_id === b.id)) {
          const actividad = T.memberships.some((s) => s.member_id === m.id && s.import_batch_id !== b.id) || T.member_contacts.some((c) => c.member_id === m.id)
            || T.contact_results.some((r) => r.celular9 === celular9(m.celular)) || T.day_passes.some((d) => d.convertido_member_id === m.id) || T.members.some((h) => h.recomendado_por === m.id);
          if (actividad) omitidos.push({ tabla: 'members', id: m.id, nombre: `${m.nombres} ${m.apellidos}`, motivo: 'Ya tiene actividad posterior (un pago, un contacto, una conversión o un referido).' });
          else { if (!probar) { T.memberships = T.memberships.filter((s) => s.member_id !== m.id); T.member_dni = T.member_dni.filter((d) => d.member_id !== m.id); } quitar('members', m.id); socios++; }
        }
        for (const d of T.day_passes.filter((x) => x.import_batch_id === b.id)) {
          if (d.convertido_member_id || T.contact_results.some((r) => r.celular9 === d.telefono)) omitidos.push({ tabla: 'day_passes', id: d.id, nombre: d.nombre, motivo: 'Ya tiene actividad posterior (se convirtió en socio o hubo un contacto).' });
          else { quitar('day_passes', d.id); pases++; }
        }
        for (const p of T.prospects.filter((x) => x.import_batch_id === b.id)) {
          if (T.contact_results.some((r) => r.celular9 === celular9(p.telefono)) || T.contact_leads.some((l) => l.prospect_id === p.id)) omitidos.push({ tabla: 'prospects', id: p.id, nombre: p.nombre, motivo: 'Ya tiene actividad posterior (un contacto o una conversión).' });
          else { quitar('prospects', p.id); prospectos++; }
        }
        for (const l of T.contact_leads.filter((x) => x.import_batch_id === b.id && x.importado)) {
          const c9 = celular9(l.telefono);
          const motivo = T.contact_reservations.some((x) => x.celular9 === c9 || (x.fuente === 'lead' && x.fuente_id === l.id)) ? 'ya tuvo una reserva'
            : T.contact_results.some((x) => x.celular9 === c9) ? 'ya tiene un resultado de contacto' : l.prospect_id ? 'se convirtió en consulta'
            : l.no_insistir ? 'se marcó "No insistir" (ya se le escribió)' : (l.aprobacion === 'rechazado' || (l.aprobado_en && l.aprobado_en > l.creado_en)) ? 'una persona lo aprobó o lo rechazó después de cargarlo' : null;
          if (motivo) { omitidos.push({ tabla: 'contact_leads', id: l.id, nombre: l.nombre, motivo: 'Contacto frío ya trabajado: ' + motivo + '.' }); friosCons++; friosMotivos[motivo] = (friosMotivos[motivo] || 0) + 1; }
          else { quitar('contact_leads', l.id); friosElim++; }
        }
        const resultado = { probar, eliminados, omitidos, socios_eliminados: socios, prospectos_eliminados: prospectos, pases_eliminados: pases, frios_eliminados: friosElim, frios_conservados: friosCons, frios_motivos: friosMotivos };
        if (probar) return resultado;
        b.deshecho_en = nowIso(); b.deshecho_por = uid(); b.deshecho_resultado = resultado;
        save(); emit('members'); emit('contact_leads'); emit('prospects'); return resultado;
      }
      if (name === 'convertir_pase_en_socio') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso.');
        if (!state.t.members.some((m) => m.id === args.p_member)) throw err('No se encontró al socio.');
        let n = 0; for (const d of state.t.day_passes) if (d.telefono === celular9(args.p_celular) && !d.convertido_member_id) { d.convertido_member_id = args.p_member; n++; }
        quitarCandado(celular9(args.p_celular), 'cierre');   // ronda 16B: el contacto se cierra (igual que public.convertir_pase_en_socio)
        save(); emit('day_passes'); emit('contact_reservations'); return n;
      }
      if (name === 'prospecto_se_inscribio') {
        if (!['admin', 'staff'].includes(role)) throw err('No tienes permiso.');
        const p = state.t.prospects.find((x) => x.id === args.p_prospect && x.estado !== 'rechazado');
        if (!p) throw err('No se encontró el prospecto.');
        if (!state.t.members.some((m) => m.id === args.p_member)) throw err('No se encontró al socio.');
        p.se_inscribio = true; p.vino_a_probar = true; p.tipo_visita = p.tipo_visita || 'visita_sin_clase'; p.fecha_prueba = p.fecha_prueba || hoyDemo(); p.member_id = args.p_member; quitarCandado(celular9(p.telefono), 'cierre');   // ronda 16B: el contacto se cierra (igual que public.prospecto_se_inscribio)
        save(); emit('prospects'); emit('contact_reservations'); return null;
      }
      if (name === 'aplicar_plan_metas') {
        if (role !== 'admin') throw err('Solo el administrador aplica metas.');
        const filas = args.p_filas || [], quienes = new Set(filas.map((f) => f.trabajador_id));
        const antes = state.t.staff_goals.length;
        state.t.staff_goals = state.t.staff_goals.filter((g) => !(g.origen === 'sugerido' && quienes.has(g.trabajador_id)));
        const reemplazadas = antes - state.t.staff_goals.length;
        for (const f of filas) state.t.staff_goals.push({ id: uuid(), trabajador_id: f.trabajador_id, metrica: f.metrica, nombre_metrica: null, unidad: null, periodo: 'semana', wave_id: null, valor: Number(f.valor), vigente_desde: f.semana_inicio, vigente_hasta: addDays(f.semana_inicio, 6), origen: 'sugerido', notas: 'Plan de metas sugerido', creado_por: uid(), creado_en: nowIso() });
        save(); emit('staff_goals'); return { creadas: filas.length, reemplazadas };
      }
      throw err('Función desconocida: ' + name);
    },
    /** Fotos de evidencia (en el demo, IndexedDB; en Supabase, el bucket privado "evidencias"). Mismos permisos que las políticas de Storage. */
    storage: {
      async subir(path, blob) {
        must();
        const ok = roleOf() === 'admin' || (roleOf() === 'staff' && String(path).startsWith('entregables/' + uid() + '/'));
        if (!ok) throw err('No tienes permiso para subir fotos ahí.');
        await guardarFoto(path, blob); return path;
      },
      async url(path) {
        must();
        const role = roleOf();
        const ok = role === 'admin' || (role === 'staff' && String(path).startsWith('entregables/' + uid() + '/')) || (role === 'owner' && state.t.evidence_files.some((f) => f.path === path && f.estado === 'aprobado'));
        if (!ok) throw err('No tienes permiso para ver esa foto.');
        const blob = await leerFoto(path);
        return blob ? URL.createObjectURL(blob) : null;
      },
      async quitar(path) { must(); if (roleOf() !== 'admin') throw err('Solo el administrador borra fotos.'); await borrarFoto(path); },
    },
    /** Avisa cuando cambian las tablas indicadas (imita Supabase Realtime). Devuelve la función para dejar de escuchar. */
    subscribe(tables, cb) { const w = { tables, cb }; watchers.add(w); return () => watchers.delete(w); },
    // Solo demo
    getToday() { return hoyDemo(); },
    setToday(iso) { state.hoy = iso || null; save(); },
    reset() { state = fresh(); save(); },
    demoUsers: DEMO_USERS,
  };
  return api;
}
