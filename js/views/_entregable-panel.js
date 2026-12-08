// Panel de un entregable para quien NO conoce el informe (ronda 6, punto 8): título, fecha, y cuatro bloques claros —
// Qué hacer (2 a 4 pasos), Dónde (con el botón de la acción principal), Qué evidencia subir y Listo cuando—, más "Marcar como hecho y subir evidencia"
// y, como opción secundaria, "Reportar avance". El equipo NO ve códigos del informe ni enlaces al informe (regla de oro 9); el administrador, que sí, ve además el código.
import { h } from '../ui/dom.js';
import { openModal } from '../ui/modal.js';
import { fmtDate } from '../lib/dates.js';
import { abrirRegistro } from './formularios.js';
import { codigoLink } from './_common.js';

export const TIPOS_EVIDENCIA = { foto: 'Una foto', enlace: 'Un enlace', ninguna: 'Nada: solo márcalo como hecho' };
const NOMBRE_DESTINO = { '#/': 'Mi día', '#/cola': 'Cola de contactos', '#/socios': 'Socios', '#/cupos': 'Cupos de ofertas', '#/ofertas': 'Ofertas vigentes', '#/mis-pendientes?tab=entregables': 'Mis pendientes › Entregables', '#/mis-pendientes': 'Mis pendientes', '#/horario': 'Horario de clases', '#/mensajes': 'Mensajes y materiales' };
const REGISTROS_NOMBRE = { prospects: 'Registrar: Consulta o prospecto', day_passes: 'Registrar: Pase de día', memberships: 'Registrar: Inscripción o pago' };
/** Nombre del botón de la acción principal ("Ir a Cola de contactos"). */
export function destinoDe(ruta) {
  if (!ruta) return null;
  const [base, qs] = String(ruta).split('?');
  const reg = new URLSearchParams(qs || '').get('registrar');
  if (reg && REGISTROS_NOMBRE[reg]) return REGISTROS_NOMBRE[reg];
  const tab = new URLSearchParams(qs || '').get('tab');
  if (base === '#/mis-pendientes') return 'Mis pendientes' + (tab ? ' › ' + ({ tareas: 'Tareas', entregables: 'Entregables', meta: 'Mi meta' }[tab] || tab) : '');
  return (NOMBRE_DESTINO[base] || 'la pantalla') + (tab ? ' (filtro ' + ({ ex_socio: 'Ex socios', por_vencer: 'Por vencer' }[tab] || tab) + ')' : '');
}
/** Pasos como arreglo de textos (sin la numeración). */
export const pasosDe = (d) => String(d?.que_hacer || '').split('\n').map((p) => p.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
/** ¿Este entregable trae las instrucciones para el equipo? (2 a 4 pasos, dónde, evidencia y listo cuando). */
export const tieneInstrucciones = (d) => { const n = pasosDe(d).length; return n >= 2 && n <= 4 && !!d.donde && !!d.evidencia_tipo && !!d.listo_cuando; };

export function abrirPanelEntregable({ app, ref, d, onDone, admin = false }) {
  const pasos = pasosDe(d);
  let modal = null;
  const seccion = (titulo, ...hijos) => h('section', { class: 'panel-ent-bloque' }, h('h3', {}, titulo), ...hijos);
  const abrirForm = (estado) => { modal.close(); abrirRegistro('deliverable_updates', { ref, prefill: { deliverable_id: d.id, nuevo_estado: estado }, onDone }); };
  const cuerpo = h('div', { class: 'panel-entregable', 'data-panel-entregable': d.id },
    h('p', { class: 'muted' }, `Vence el ${fmtDate(d.fecha_limite)}`),
    !pasos.length && !d.donde ? h('p', { class: 'aviso-sin-instrucciones', role: 'note', 'data-sin-instrucciones': '' }, 'Este entregable todavía no tiene instrucciones. Pregúntale al administrador qué debes hacer antes de empezar.') : null,
    pasos.length ? seccion('Qué hacer', h('ol', { 'data-que-hacer': '' }, pasos.map((p) => h('li', {}, p)))) : null,
    d.donde ? seccion('Dónde', h('p', { 'data-donde': '' }, d.donde), d.donde_ruta ? h('a', { class: 'btn btn-primary', href: d.donde_ruta, 'data-accion-principal': '', onclick: () => modal && modal.close() }, 'Ir a ' + destinoDe(d.donde_ruta)) : null) : null,
    d.evidencia_tipo ? seccion('Qué evidencia subir', h('p', { 'data-evidencia': d.evidencia_tipo }, TIPOS_EVIDENCIA[d.evidencia_tipo]), d.evidencia_ejemplo ? h('p', { class: 'muted' }, 'Ejemplo: ' + d.evidencia_ejemplo) : null) : null,
    d.listo_cuando ? seccion('Listo cuando', h('p', { 'data-listo-cuando': '' }, d.listo_cuando)) : null,
    admin && d.informe_ref ? h('p', { class: 'muted' }, 'Código del informe (solo lo ve el administrador): ', codigoLink(d.informe_ref)) : null);
  modal = openModal({ title: d.nombre, size: 'lg', content: cuerpo, actions: d.estado === 'hecho' ? [{ label: 'Cerrar', variant: 'ghost' }] : [
    { label: 'Cerrar', variant: 'ghost' },
    { label: 'Reportar avance', onClick: async () => abrirForm('en_curso') },
    { label: 'Marcar como hecho y subir evidencia', variant: 'primary', onClick: async () => abrirForm('hecho') }] });
  return modal;
}
