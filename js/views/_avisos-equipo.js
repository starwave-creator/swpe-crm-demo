// Avisos del equipo (ronda 7, punto 7): lo que le pasó a "lo tuyo" en la cola. Cada persona ve los suyos ("Mateo atendió a X a las 4:40 pm", "Mateo registró la renovación de X;
// tu reserva se cerró"); el administrador ve los de conflicto ("Inscrita por Camila; estaba reservada por Mateo"), que Camila y Mateo no ven. Se marcan como leídos con "Entendido".
import { h } from '../ui/dom.js';
import { card } from '../ui/table.js';
import { toast, friendlyError } from '../ui/modal.js';
import { fmtDateTimeFull } from '../lib/dates.js';

export async function cargarAvisos(app) {
  const filas = await app.db.list('team_notices').catch(() => []);
  return filas.filter((a) => !a.leido_en && (app.isAdmin() ? a.para_admin : a.usuario_id === app.user.id)).sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
}
export function bloqueAvisos(app, avisos) {
  if (!avisos.length) return null;
  const leer = async (a) => { try { await app.db.rpc('marcar_aviso_leido', { p_aviso: a.id }); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  return card(app.isAdmin() ? `Avisos de la cola (${avisos.length})` : `Avisos (${avisos.length})`, h('ul', { class: 'avisos-equipo', id: 'avisos-equipo' }, avisos.map((a) => h('li', { class: 'aviso-equipo', 'data-aviso': a.tipo },
    h('span', { 'aria-hidden': 'true' }, 'ℹ '), h('span', { class: 'aviso-txt' }, a.texto, h('small', { class: 'muted' }, ' · ' + fmtDateTimeFull(a.creado_en))), h('button', { type: 'button', class: 'btn btn-sm', 'data-aviso-leido': a.id, onclick: () => leer(a) }, 'Entendido')))));
}
