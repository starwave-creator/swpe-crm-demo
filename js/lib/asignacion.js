// Asignación de tareas (ronda 4, punto 9). Funciones puras: la propuesta, el balance por semana y por día y la carga por persona.
// Regla (informe 1.1 y 1.7):
//   - "Lo hace = Proveedor" y toda tarea de Administrador -> Admin (y son compromisos del plan).
//   - Decisiones y asuntos del Dueño -> Dueño, SIN carga de trabajo (son decisiones, no tareas).
//   - Recepción y WhatsApp, hoja de seguimiento, conteo por hora, consultas y visitas -> Recepción 1 y 2, repartidas de forma equilibrada
//     por semana y por día. COMERCIAL NUNCA recibe asignación automática.
//   - Coordinación general, instructores y lo "a nombrar" -> sin asignar hasta que el admin lo decida.
import { weekStart, addDays } from './dates.js';

export const esProveedor = (t) => !!t.compromiso_plan || String(t.rol_sugerido || '').startsWith('Proveedor de marketing');
export const esDelDueno = (t) => String(t.rol_sugerido || '').startsWith('Dueño');
const esRecepcion = (t) => /recepci[óo]n/i.test(String(t.rol_sugerido || '')) && !esProveedor(t) && !esDelDueno(t);
/** Personas que reciben tareas automáticas: Recepción 1 y 2 (nunca Comercial). */
export const personasRecepcion = (perfiles) => (perfiles || []).filter((p) => p.role === 'staff' && p.active && !/comercial/i.test(p.cargo || '')).sort((a, b) => String(a.cargo || '').localeCompare(String(b.cargo || ''), 'es') || String(a.full_name).localeCompare(String(b.full_name), 'es'));

/** Propuesta para las tareas dadas. Devuelve [{ tarea, responsable_id, quien, motivo, grupo, sinCarga }]. Solo propone para las que no tienen responsable. */
export function proponerAsignacion({ tareas, perfiles, reemplazar = false, maxPorDia = Infinity }) {
  const admin = (perfiles || []).find((p) => p.role === 'admin' && p.active), dueno = (perfiles || []).find((p) => p.role === 'owner' && p.active);
  const gente = personasRecepcion(perfiles);
  // carga ya existente (para equilibrar): por persona, semana y día
  const carga = new Map(gente.map((p) => [p.id, { total: 0, sem: new Map(), dia: new Map() }]));
  const suma = (id, fecha) => { const c = carga.get(id); if (!c || !fecha) return; c.total++; c.sem.set(weekStart(fecha), (c.sem.get(weekStart(fecha)) || 0) + 1); c.dia.set(fecha, (c.dia.get(fecha) || 0) + 1); };
  for (const t of tareas) if (t.responsable_id && t.estado !== 'hecho' && !reemplazar) suma(t.responsable_id, t.fecha_limite);
  const out = [];
  const ordenadas = tareas.slice().sort((a, b) => String(a.fecha_limite || '9999').localeCompare(String(b.fecha_limite || '9999')) || String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true }));
  for (const t of ordenadas) {
    if (t.responsable_id && !reemplazar) continue;
    let resp = null, motivo, grupo, sinCarga = false, advertencia = false, etiqueta = null;
    if (esProveedor(t)) { resp = admin?.id || null; grupo = 'Admin'; motivo = 'Lo hace el proveedor (Administrador): es un compromiso del plan.'; }
    else if (esDelDueno(t)) { resp = dueno?.id || null; grupo = 'Dueño'; sinCarga = true; motivo = 'Es una decisión del dueño: no cuenta como carga de trabajo.'; }
    else if (esRecepcion(t) && gente.length) {
      const sem = t.fecha_limite ? weekStart(t.fecha_limite) : null;
      const orden = gente.slice().sort((a, b) => { const A = carga.get(a.id), B = carga.get(b.id); return ((A.sem.get(sem) || 0) - (B.sem.get(sem) || 0)) || ((A.dia.get(t.fecha_limite) || 0) - (B.dia.get(t.fecha_limite) || 0)) || (A.total - B.total); });
      const libre = orden.find((p) => (carga.get(p.id).dia.get(t.fecha_limite) || 0) < maxPorDia);   // ronda 5: nadie de Recepción pasa de max_tareas_dia_recepcion en un día
      grupo = 'Recepción';
      if (libre) { resp = libre.id; suma(resp, t.fecha_limite); motivo = 'Recepción y hoja: se reparte entre Recepción 1 y 2 equilibrando la semana y el día.'; }
      else { advertencia = true; motivo = `Las personas de Recepción ya tienen ${maxPorDia} cosas ese día: se deja sin asignar para no pasar el máximo.`; }
    } else if (/instructor/i.test(String(t.rol_sugerido || ''))) { grupo = 'Instructor de turno'; etiqueta = 'Instructor de turno'; motivo = 'Lo hacen los instructores de turno (no tienen usuario): queda sin asignar.'; }
    else { grupo = 'Sin asignar'; motivo = 'Coordinación general, instructores o por nombrar: lo decides tú.'; }
    out.push({ tarea: t, responsable_id: resp, grupo, motivo, sinCarga, advertencia, etiqueta });
  }
  return out;
}

/** Carga de trabajo: tareas abiertas y vencidas por persona, por semana y por día. Las decisiones del dueño no cuentan. */
export function cargaPorPersona({ tareas, perfiles, hoy, desde, hasta }) {
  const personas = (perfiles || []).filter((p) => p.active && p.role !== 'owner');
  const abiertas = tareas.filter((t) => t.estado !== 'hecho' && t.responsable_id && t.fecha_limite && (!desde || t.fecha_limite >= desde) && (!hasta || t.fecha_limite <= hasta));
  const filas = personas.map((p) => {
    const mias = abiertas.filter((t) => t.responsable_id === p.id);
    const semanas = new Map(), dias = new Map();
    for (const t of mias) {
      const w = weekStart(t.fecha_limite), vencida = t.fecha_limite < hoy;
      const a = semanas.get(w) || { abiertas: 0, vencidas: 0 }; a.abiertas++; if (vencida) a.vencidas++; semanas.set(w, a);
      const b = dias.get(t.fecha_limite) || { abiertas: 0, vencidas: 0 }; b.abiertas++; if (vencida) b.vencidas++; dias.set(t.fecha_limite, b);
    }
    return { persona: p, total: mias.length, vencidas: mias.filter((t) => t.fecha_limite < hoy).length, semanas, dias };
  });
  const semanas = [...new Set(filas.flatMap((f) => [...f.semanas.keys()]))].sort();
  const dias = [...new Set(filas.flatMap((f) => [...f.dias.keys()]))].sort();
  return { filas: filas.filter((f) => f.total > 0 || f.persona.role === 'staff'), semanas, dias };
}
/** "Mis tareas" del admin: las suyas, y los compromisos del plan que aún no tienen responsable (son suyos por definición). */
export const esMiaDelAdmin = (t, adminId) => t.responsable_id === adminId || (!!t.compromiso_plan && !t.responsable_id);
/** Las tareas vencidas del panel, en tres bloques: mías, del equipo (con el nombre) y sin asignar. */
export function vencidasEnBloques(tareas, adminId, hoy) {
  const venc = tareas.filter((t) => t.fecha_limite && t.fecha_limite < hoy && t.estado !== 'hecho');
  const mias = venc.filter((t) => esMiaDelAdmin(t, adminId));
  const resto = venc.filter((t) => !esMiaDelAdmin(t, adminId));
  return { mias, equipo: resto.filter((t) => t.responsable_id), sinAsignar: resto.filter((t) => !t.responsable_id) };
}
/** Mirada de 7 días: tareas del admin por día desde hoy, y lo que vence mañana. */
export function proximos7(tareas, adminId, hoy, entregables = []) {
  const mias = tareas.filter((t) => t.estado !== 'hecho' && t.fecha_limite && esMiaDelAdmin(t, adminId));
  const ents = entregables.filter((d) => d.estado !== 'hecho' && d.fecha_limite);   // los entregables de todo el plan: el admin los vigila todos
  const dias = Array.from({ length: 7 }, (_, i) => addDays(hoy, i)).map((f) => ({ fecha: f, tareas: mias.filter((t) => t.fecha_limite === f), entregables: ents.filter((d) => d.fecha_limite === f) }));
  return { dias, manana: mias.filter((t) => t.fecha_limite === addDays(hoy, 1)), entregablesManana: ents.filter((d) => d.fecha_limite === addDays(hoy, 1)), hoyYVencidas: mias.filter((t) => t.fecha_limite <= hoy) };
}
/** Los próximos N entregables sin terminar por fecha límite (los vencidos primero, por ser los más antiguos). */
export const proximosEntregables = (entregables, n = 5) => entregables.filter((d) => d.estado !== 'hecho' && d.fecha_limite).sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : a.fecha_limite > b.fecha_limite ? 1 : (a.orden || 0) - (b.orden || 0))).slice(0, n);

// ---------------------------------------------------------------- entregables (ronda 5, punto 12)
export const ETIQUETA_INSTRUCTOR = 'Instructor de turno';
export const GRUPO_ENTREGABLE = { recepcion: 'Recepción', comercial: 'Comercial', admin: 'Admin', dueno: 'Dueño', instructor: ETIQUETA_INSTRUCTOR, sin_asignar: 'Sin asignar' };
/**
 * Asignación sugerida de ENTREGABLES (los predefinidos; no se inventan nuevos). Cada entregable trae su categoría (asignacion_sugerida):
 *  recepcion → Recepción 1 y 2 repartidos sin pasar de maxPorDia cosas el mismo día; comercial → la persona de Comercial; admin → el proveedor;
 *  dueno → el dueño, sin carga; instructor → sin asignar con la etiqueta "Instructor de turno"; sin_asignar → queda como está.
 * NO pisa lo asignado a mano (a menos que reemplazar sea true). Si el entregable tiene una tarea asignada a una persona de Recepción, la sigue (no suma carga).
 * Devuelve [{ entregable, responsable_id, grupo, motivo, etiqueta, sinCarga, advertencia }].
 */
export function proponerEntregables({ entregables, tareas = [], perfiles, maxPorDia = 2, reemplazar = false }) {
  const admin = (perfiles || []).find((p) => p.role === 'admin' && p.active), dueno = (perfiles || []).find((p) => p.role === 'owner' && p.active);
  const comercial = (perfiles || []).find((p) => p.role === 'staff' && p.active && /comercial/i.test(p.cargo || ''));
  const gente = personasRecepcion(perfiles);
  const tareaDe = new Map(tareas.map((t) => [t.id, t]));
  const carga = new Map(gente.map((p) => [p.id, { total: 0, dia: new Map() }]));
  const suma = (id, f) => { const c = carga.get(id); if (!c || !f) return; c.total++; c.dia.set(f, (c.dia.get(f) || 0) + 1); };
  for (const t of tareas) if (t.responsable_id && t.estado !== 'hecho') suma(t.responsable_id, t.fecha_limite);
  for (const d of entregables) if (d.responsable_id && d.estado !== 'hecho' && !reemplazar) { const t = tareaDe.get(d.task_id); if (!(t && t.responsable_id === d.responsable_id)) suma(d.responsable_id, d.fecha_limite); }
  const out = [];
  const orden = entregables.slice().sort((a, b) => String(a.fecha_limite || '9999').localeCompare(String(b.fecha_limite || '9999')) || ((a.orden || 0) - (b.orden || 0)));
  for (const d of orden) {
    if (d.responsable_id && !reemplazar) continue;
    const cat = d.asignacion_sugerida || 'sin_asignar';
    const t = tareaDe.get(d.task_id);
    let resp = null, motivo, sinCarga = false, advertencia = false, etiqueta = null;
    if (cat === 'admin') { resp = admin?.id || null; motivo = 'Lo hace el proveedor (Administrador).'; }
    else if (cat === 'dueno') { resp = dueno?.id || null; sinCarga = true; motivo = 'Es una decisión del dueño: no cuenta como carga de trabajo.'; }
    else if (cat === 'comercial') { resp = comercial?.id || null; motivo = comercial ? 'Alianzas, volantes por zonas o competencia: le toca a Comercial.' : 'Le toca a Comercial, pero no hay una persona de Comercial activa.'; }
    else if (cat === 'instructor') { etiqueta = ETIQUETA_INSTRUCTOR; motivo = 'Lo hacen los instructores de turno (no tienen usuario): queda sin asignar.'; }
    else if (cat === 'recepcion' && gente.length) {
      const seguida = t && t.responsable_id && gente.some((p) => p.id === t.responsable_id) ? t.responsable_id : null;
      if (seguida) { resp = seguida; motivo = 'Sigue a su tarea, que ya es de esa persona.'; }
      else {
        const ordenP = gente.slice().sort((a, b) => ((carga.get(a.id).dia.get(d.fecha_limite) || 0) - (carga.get(b.id).dia.get(d.fecha_limite) || 0)) || (carga.get(a.id).total - carga.get(b.id).total));
        const libre = ordenP.find((p) => (carga.get(p.id).dia.get(d.fecha_limite) || 0) < maxPorDia);
        if (libre) { resp = libre.id; suma(resp, d.fecha_limite); motivo = 'Recepción: se reparte entre Recepción 1 y 2 sin pasar del máximo de cosas por día.'; }
        else { advertencia = true; motivo = `Las dos personas de Recepción ya tienen ${maxPorDia} cosas ese día: queda sin asignar para no pasar el máximo.`; }
      }
    } else motivo = 'Depende de que el negocio nombre a quien se encarga: lo decides tú.';
    out.push({ entregable: d, responsable_id: resp, grupo: GRUPO_ENTREGABLE[cat] || 'Sin asignar', motivo, etiqueta, sinCarga, advertencia });
  }
  return out;
}
/** Días en que una persona de Recepción tiene más cosas que el máximo (tareas + entregables propios, sin contar dos veces un entregable de su tarea). [{persona, fecha, n}] */
export function excesoRecepcion({ tareas = [], entregables = [], perfiles, maxPorDia = 2 }) {
  const gente = personasRecepcion(perfiles);
  const tareaDe = new Map(tareas.map((t) => [t.id, t]));
  const por = new Map();
  const suma = (id, f) => { const k = id + '|' + f; por.set(k, (por.get(k) || 0) + 1); };
  for (const t of tareas) if (t.responsable_id && t.estado !== 'hecho' && t.fecha_limite) suma(t.responsable_id, t.fecha_limite);
  for (const d of entregables) if (d.responsable_id && d.estado !== 'hecho' && d.fecha_limite) { const t = tareaDe.get(d.task_id); if (!(t && t.responsable_id === d.responsable_id)) suma(d.responsable_id, d.fecha_limite); }
  return gente.flatMap((p) => [...por.entries()].filter(([k, n]) => k.startsWith(p.id + '|') && n > maxPorDia).map(([k, n]) => ({ persona: p, fecha: k.split('|')[1], n })));
}
