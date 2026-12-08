// Vista ampliada de una foto de evidencia con descarga (y "Quitar foto" para el administrador). La usan Conteo por hora, el detalle de Pendientes,
// Mis entregables y Mis registros. Pide el enlace temporal AL ABRIR (en Supabase dura 5 minutos) y usa fotoVisor (ver ui/foto.js) para que una foto que no
// cargue nunca deje el ícono de imagen rota: muestra un mensaje claro y deja el botón de descarga.
import { h } from '../ui/dom.js';
import { openModal, toast, friendlyError, confirmDialog } from '../ui/modal.js';
import { fotoVisor } from '../ui/foto.js';
import { fmtDate } from '../lib/dates.js';

/** Ventana de una foto ampliada, con descarga (y "Quitar foto" para el admin). Devuelve { modal, listo } (listo: 'ok' | 'error'). */
export async function verFoto(app, f, { alQuitar } = {}) {
  let url = null;
  try { url = await app.db.storage.url(f.path); } catch (e) { toast(friendlyError(e), 'error'); return; }
  if (!url) return toast('Esa foto ya no está guardada en este navegador.', 'error');
  const titulo = f.fecha ? `Hoja del ${fmtDate(f.fecha)}` : 'Evidencia del entregable';
  const visor = fotoVisor(url, { alt: titulo });
  const descargar = async () => { const a = h('a', { href: url, download: f.fecha ? `hoja-conteo-${f.fecha}.jpg` : `evidencia-${String(f.id).slice(0, 8)}.jpg` }); document.body.append(a); a.click(); a.remove(); };
  const modal = openModal({ title: titulo, size: 'lg', content: h('div', { class: 'foto-visor' }, visor.el, h('p', { class: 'muted' }, `${f.nombre || 'foto'} · ${Math.round((f.bytes || 0) / 1024)} KB`)),
    actions: [{ label: 'Cerrar', variant: 'ghost' }, { label: 'Descargar', variant: 'primary', onClick: descargar },
      ...(app.isAdmin() && alQuitar ? [{ label: 'Quitar foto', variant: 'danger', onClick: async (close) => {
        if (!(await confirmDialog({ title: 'Quitar la foto', message: 'Se borra esta foto de la hoja. Las cantidades no se tocan.', danger: true, confirmLabel: 'Sí, quitar' }))) return;
        try { await app.db.remove('evidence_files', f.id); try { await app.db.storage.quitar(f.path); } catch { /* ya no estaba */ } toast('Foto quitada.'); close(); alQuitar(); } catch (e) { toast(friendlyError(e), 'error'); }
      } }] : [])] });
  return { modal, listo: visor.listo };
}
