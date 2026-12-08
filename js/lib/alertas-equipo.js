// Alertas de vencimiento para Recepción 1 y 2 y Comercial (ronda 7, punto 2). Funciones puras: UNA sola fuente (se calcula en la pantalla con lo que RLS deja leer a cada
// persona, así que cada una ve solo las suyas). Tres tipos, cada uno con ícono y texto:
//  - Tarea vencida, que vence hoy o que vence en los próximos `alerta_dias_antes` días (por defecto 2);
//  - Entregable vencido o que vence en ese plazo;
//  - Meta de la semana en riesgo: desde el día `alerta_meta_desde_dia` (por defecto el miércoles), si el avance de un ítem va por debajo del ritmo esperado
//    (meta × días transcurridos de la semana ÷ 7, redondeado hacia arriba) y el ítem aún no está cumplido. Texto neutro, sin comparar con nadie. Comercial no tiene meta.
// Una alerta desaparece cuando la persona marca la tarea o el entregable como hecho (aunque quede "por aprobar") o cumple la meta del ítem.
import { addDays, dow, fmtDate } from './dates.js';

export const DIAS_SEMANA = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7 };
export const OPCIONES_DIA = 'lunes,martes,miercoles,jueves,viernes,sabado,domingo';
const sinTilde = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const diaDesde = (params = {}) => DIAS_SEMANA[sinTilde(params.alerta_meta_desde_dia || 'miercoles')] || 3;
export const diasAntes = (params = {}) => Math.max(0, Math.floor(Number(params.alerta_dias_antes ?? 2)) || 0);
/** Cuánto debería llevar a esta altura de la semana (lunes = 1 … domingo = 7): meta × días transcurridos ÷ 7, redondeado hacia arriba. */
/** Ronda 8: la misma regla para cualquier periodo (semana, mes o rango): meta × lo transcurrido ÷ lo total, hacia arriba. La usan las alertas del equipo y el resumen en dinero. */
export const ritmoEsperadoPeriodo = (meta, transcurridos, total) => Math.ceil((Number(meta) * Number(transcurridos)) / Number(total));
export const ritmoEsperado = (meta, diaSemana) => ritmoEsperadoPeriodo(meta, diaSemana, 7);
const NOMBRE_ITEM = { consultas: 'consultas', visitas: 'visitas o pruebas', cierres: 'cierres', contactos: 'contactos de seguimiento' };

const cuando = (fecha, hoy) => {
  if (fecha < hoy) return { nivel: 'vencida', txt: `venció el ${fmtDate(fecha).slice(0, 5)}` };
  if (fecha === hoy) return { nivel: 'hoy', txt: 'vence hoy' };
  if (fecha === addDays(hoy, 1)) return { nivel: 'pronto', txt: 'vence mañana' };
  return { nivel: 'pronto', txt: `vence el ${fmtDate(fecha).slice(0, 5)}` };
};
const ICONO = { vencida: '⚠', hoy: '⏰', pronto: '⏳', riesgo: '◔' };

/**
 * datos: { hoy, uid, params, tareas, entregables, taskUpdates, deliverableUpdates, miMeta } (miMeta: resultado de miMetaSemana o null si la persona no tiene meta).
 * Devuelve [{ id, tipo: 'tarea'|'entregable'|'meta', nivel, icono, texto, ruta, foco }] con lo vencido primero.
 */
export function alertasEquipo({ hoy, uid, params = {}, tareas = [], entregables = [], taskUpdates = [], deliverableUpdates = [], miMeta = null }) {
  const limite = addDays(hoy, diasAntes(params));
  const hechoPendiente = (ups, campo, id) => ups.some((u) => u[campo] === id && u.creado_por === uid && u.nuevo_estado === 'hecho' && u.estado !== 'rechazado');
  const out = [];
  for (const t of tareas) {
    if (t.responsable_id !== uid || t.estado === 'hecho' || !t.fecha_limite || t.fecha_limite > limite || hechoPendiente(taskUpdates, 'task_id', t.id)) continue;
    const c = cuando(t.fecha_limite, hoy);
    out.push({ id: 'tarea:' + t.id, tipo: 'tarea', nivel: c.nivel, icono: ICONO[c.nivel], texto: `Tarea ${c.nivel === 'vencida' ? 'vencida' : c.nivel === 'hoy' ? 'que vence hoy' : 'por vencer'}: ${t.titulo} (${c.txt})`, ruta: '#/mis-pendientes?tab=tareas', foco: t.id, fecha: t.fecha_limite });
  }
  for (const d of entregables) {
    if (d.responsable_id !== uid || d.estado === 'hecho' || !d.fecha_limite || d.fecha_limite > limite || hechoPendiente(deliverableUpdates, 'deliverable_id', d.id)) continue;
    const c = cuando(d.fecha_limite, hoy);
    out.push({ id: 'entregable:' + d.id, tipo: 'entregable', nivel: c.nivel, icono: ICONO[c.nivel], texto: `Entregable ${c.nivel === 'vencida' ? 'vencido' : c.nivel === 'hoy' ? 'que vence hoy' : 'por vencer'}: ${d.nombre} (${c.txt})`, ruta: '#/mis-pendientes?tab=entregables', foco: d.id, fecha: d.fecha_limite });
  }
  if (miMeta && !miMeta.sinMeta) {
    const d = dow(hoy);
    if (d >= diaDesde(params)) {
      for (const f of miMeta.filas) {
        const avance = f.logrado + f.porRevisar;
        if (!(f.meta > 0) || avance >= f.meta || avance >= ritmoEsperado(f.meta, d)) continue;
        const falta = f.meta - avance, quedan = 7 - d;
        out.push({ id: 'meta:' + f.metrica, tipo: 'meta', nivel: 'riesgo', icono: ICONO.riesgo, texto: `Te ${falta === 1 ? 'falta' : 'faltan'} ${falta} ${NOMBRE_ITEM[f.metrica] || f.label} para tu meta; ${quedan > 0 ? `quedan ${quedan} día${quedan === 1 ? '' : 's'} de la semana` : 'hoy es el último día de la semana'}`,
          ruta: f.metrica === 'contactos' ? '#/cola' : '#/mis-pendientes?tab=meta', foco: f.metrica, fecha: null });
      }
    }
  }
  const orden = { vencida: 0, hoy: 1, pronto: 2, riesgo: 3 };
  return out.sort((a, b) => orden[a.nivel] - orden[b.nivel] || String(a.fecha || '9').localeCompare(String(b.fecha || '9')));
}
/** Insignias del menú (ronda 8): "Mis pendientes" lleva todas (se muestra en lib/pendientes-equipo.js); se conserva el desglose por tipo. */
export const contarInsignias = (alertas) => ({ dia: alertas.length, entregables: alertas.filter((a) => a.tipo === 'entregable').length });
