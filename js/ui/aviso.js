// Aviso persistente reutilizable (ronda 7): el mismo marco para "Hoy debes cerrar la semana" y "Hoy toca revisar el tope de contactos".
// Texto e ícono además del color; los botones los pone quien lo usa (y cada uno debe tener un efecto visible: regla de oro 8).
import { h } from './dom.js';
/** nivel: 'amarillo' (por llegar o de hoy) | 'rojo' (vencido). */
export function avisoPersistente({ id, nivel = 'amarillo', titulo, cuerpo, botones = [], datos = {} }) {
  return h('div', { class: ['alert', 'alert-' + nivel], role: 'alert', id, ...datos },
    h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, nivel === 'rojo' ? '■' : '▲'),
    h('div', {}, h('h3', {}, titulo), cuerpo, botones.length ? h('div', { class: 'btn-row' }, botones) : null));
}
