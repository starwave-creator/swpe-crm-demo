// Ajustes › Mensaje automático (ronda 11, solo administrador): el texto de bienvenida o de ausencia de WhatsApp Business, con vista previa y botón "Copiar".
// Las llaves {nombre_negocio}, {direccion} y {horario_resumen} se completan con los parámetros (nombre, dirección y horario de atención). Cada cambio queda en el Historial.
import { h, copyText } from '../ui/dom.js';
import { card } from '../ui/table.js';
import { toast, friendlyError } from '../ui/modal.js';
import { mensajeAutomatico, MENSAJE_AUTOMATICO_DEFECTO, horarioResumen } from '../lib/parametros-negocio.js';

export async function mensajeTab(app) {
  const admin = app.isAdmin();
  const fila = (await app.db.list('settings', { eq: { clave: 'mensaje_automatico_whatsapp' } }))[0];
  const guardado = fila && typeof fila.valor === 'string' && fila.valor.trim() ? fila.valor : MENSAJE_AUTOMATICO_DEFECTO;
  const caja = h('textarea', { id: 'mensaje-auto', rows: 6, maxlength: 1000, 'aria-label': 'Texto del mensaje automático', disabled: !admin }, guardado);
  const previa = h('p', { id: 'mensaje-previa', class: 'mensaje-previa', 'aria-live': 'polite' });
  const pintar = () => { previa.textContent = mensajeAutomatico({ ...app.params, mensaje_automatico_whatsapp: caja.value }); };
  caja.addEventListener('input', pintar); pintar();
  const copiar = h('button', { type: 'button', class: 'btn btn-primary', id: 'mensaje-copiar', onclick: async () => { const ok = await copyText(previa.textContent); toast(ok ? 'Copiado. Pégalo en WhatsApp Business (mensaje de bienvenida o de ausencia).' : 'No se pudo copiar solo: selecciona el texto de la vista previa y cópialo.', ok ? 'ok' : 'error'); } }, 'Copiar');
  const guardar = h('button', { type: 'button', class: 'btn', id: 'mensaje-guardar', onclick: async () => {
    const txt = caja.value.trim();
    if (!txt) { toast('Escribe el mensaje.', 'error'); return; }
    try {
      if (fila) await app.db.update('settings', fila.id, { valor: txt });
      else await app.db.insert('settings', { clave: 'mensaje_automatico_whatsapp', valor: txt, etiqueta: 'Mensaje automático de WhatsApp Business', grupo: 'Contacto', tipo: 'texto', staff_visible: false });
      await app.refreshParams(); toast('Guardado ✔ · mensaje automático actualizado.'); app.route();
    } catch (e) { toast(friendlyError(e), 'error'); }
  } }, 'Guardar cambios');
  const volver = h('button', { type: 'button', class: 'btn', id: 'mensaje-inicial', onclick: () => { caja.value = MENSAJE_AUTOMATICO_DEFECTO; pintar(); } }, 'Volver al texto inicial');
  return h('div', {},
    card('Mensaje automático de WhatsApp Business',
      h('p', { class: 'muted' }, 'Es el texto de bienvenida o de ausencia que se pega en WhatsApp Business. Las palabras entre llaves se completan solas con los datos de Ajustes: {nombre_negocio}, {direccion} y {horario_resumen}. No pongas precios, nombres de personas ni promesas de tiempo de respuesta.'),
      h('div', { class: 'field' }, h('label', { for: 'mensaje-auto' }, 'Texto del mensaje'), caja),
      h('h3', {}, 'Así se verá'), previa,
      h('p', { class: 'muted' }, 'Horario que se usa: ' + horarioResumen(app.params.horario_atencion, app.params.horario_feriados) + '. Se cambia en Parámetros (horario de atención y horario de feriados).'),
      h('div', { class: 'btn-row' }, copiar, admin && guardar, admin && volver)));
}
