// Aviso persistente "Revisar el tope de contactos" (ronda 7, punto 4) para el administrador. Se muestra desde el día anterior a la fecha límite de la tarea
// de revisión del tope de contactos (26/03): "Mañana toca…", "Hoy toca…" y, pasada la fecha, "vencido" hasta que la tarea se marque hecha.
// Trae el resumen de los últimos 7 días y dos botones con efecto visible: "Ir a Ajustes › Contactos" (baja hasta el tope y lo resalta) y "Ver resultados"
// (baja hasta la tarjeta de resultados de la cola y la resalta). Reutiliza el componente de aviso persistente de "Cerrar semana".
import { h } from '../ui/dom.js';
import { toast, friendlyError } from '../ui/modal.js';
import { avisoPersistente } from '../ui/aviso.js';
import { estadoAviso } from '../lib/aviso-tarea.js';
import { addDays } from '../lib/dates.js';
import { estadoCola, tasaRespuesta } from '../lib/estado-cola.js';
import { cargarEstadoCola, cargarResultados } from './_estado-cola.js';

export const CODIGO_TAREA_TOPE = '3.1-04';
export const TEXTOS_TOPE = { antes: 'Mañana toca revisar el tope de contactos', hoy: 'Hoy toca revisar el tope de contactos', vencido: (d) => `Venció la revisión del tope de contactos (hace ${d} día${d === 1 ? '' : 's'})` };

/** Devuelve una función (id) => nodo|null, o null si no hay aviso. Solo para el administrador. */
export async function avisoTope(app, { tareas = null } = {}) {
  if (!app.isAdmin()) return null;
  const lista = tareas || await app.db.list('tasks').catch(() => []);
  const t = lista.find((x) => x.codigo === CODIGO_TAREA_TOPE);
  if (!t) return null;
  const hoy = app.hoy();
  const e = estadoAviso({ hoy, fecha: t.fecha_limite, desde: addDays(t.fecha_limite, -1), hecha: t.estado === 'hecho' });
  if (!e) return null;
  let resumen = null;
  try {
    const { datos, items } = await cargarEstadoCola(app);
    const tr = tasaRespuesta(await cargarResultados(app), hoy);
    resumen = { ...tr, pausa: estadoCola({ items, reservas: datos.reservas, hoy, params: app.params, personas: datos.personas_activas }).enPausa.length };
  } catch { /* sin cola todavía */ }
  const titulo = e.estado === 'vencido' ? TEXTOS_TOPE.vencido(e.dias) : TEXTOS_TOPE[e.estado];
  const marcar = async () => { try { await app.db.update('tasks', t.id, { estado: 'hecho' }); toast('Guardado ✔ · tarea hecha: el aviso se apaga.'); app.route(); } catch (err) { toast(friendlyError(err), 'error'); } };
  return (id = 'aviso-tope') => avisoPersistente({ id, nivel: e.estado === 'vencido' ? 'rojo' : 'amarillo', titulo, datos: { 'data-aviso-tope': e.estado },
    cuerpo: h('div', {},
      h('p', {}, resumen ? `Últimos 7 días: ${resumen.contactos} contactos hechos, ${resumen.contestaron} contestaron (${resumen.tasa == null ? '—' : resumen.tasa + ' %'} de respuesta) y ${resumen.pausa} persona${resumen.pausa === 1 ? '' : 's'} en pausa. Tope actual: ${app.params.tope_diario_persona ?? 20} contactos por persona.` : 'Mira la tasa de respuesta y el tope diario antes de seguir.'),
      // ronda 8: dice QUÉ hay que decidir y qué es el tope (una o dos líneas)
      h('p', { 'data-aviso-tope-decision': '' }, h('strong', {}, 'Qué decidir: '), `subir, bajar o dejar el tope diario (hoy ${app.params.tope_diario_persona ?? 20} contactos nuevos por persona, para no saturar a la gente ni arriesgar el número de WhatsApp). Si responden bien y agendan visitas, se puede subir; si responden poco o hay reportes de spam, se baja.`),
      h('p', { class: 'muted' }, 'Este aviso no se apaga hasta que marques como hecha esta revisión (la tarea del plan sobre el tope de contactos).')),
    botones: [h('a', { class: 'btn btn-primary', href: '#/ajustes?grupo=Contactos&foco=tope_diario_persona', 'data-ir-ajustes-tope': '' }, 'Ir a Ajustes › Contactos'), h('a', { class: 'btn', href: '#/cola?foco=resultados', 'data-ver-resultados': '' }, 'Ver resultados'),
      h('button', { type: 'button', class: 'btn', 'data-marcar-tope-hecha': '', onclick: marcar }, 'Marcar la tarea como hecha')] });
}
