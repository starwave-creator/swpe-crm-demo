// Vista de una foto de evidencia (ronda 6, punto 2). Una sola pieza para las cuatro pantallas donde aparece una foto
// (Conteo por hora, detalle de Pendientes, Mis entregables y Mis registros).
//
// Por qué existe: la vista previa podía quedar con el ícono de imagen rota aunque "Descargar" funcionara. El navegador no siempre adivina el tipo de una
// imagen cuando el enlace temporal no lo declara (un Blob que pierde su tipo MIME al leerlo de IndexedDB, o una respuesta sin "content-type"), así que:
//   1) se pinta con el enlace temporal tal cual;
//   2) si falla, se baja el archivo, se reconoce el tipo por sus primeros bytes (JPEG, PNG, WebP) y se pinta con un enlace "data:" de ese tipo;
//   3) si aun así no carga, se muestra un mensaje claro y el botón de descarga sigue disponible.
import { h } from './dom.js';

/** Tipo de imagen por sus primeros bytes (no por el nombre ni por lo que diga el servidor). null si no es una imagen conocida. */
export function tipoPorBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 7 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 11 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
/** Blob con el tipo correcto (el declarado si es de imagen; si no, el que dicen los bytes; si nada, JPEG, que es lo que sube la herramienta). */
export function blobConTipo(bytes, declarado) {
  const tipo = (declarado && /^image\/(jpeg|png|webp)$/.test(declarado) ? declarado : null) || tipoPorBytes(bytes) || 'image/jpeg';
  return new Blob([bytes], { type: tipo });
}
const aDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
export const MENSAJE_SIN_FOTO = 'No se pudo mostrar la foto; puedes descargarla.';

/**
 * Elemento con la foto. url: enlace temporal ya pedido. Devuelve { el, img, listo } donde listo es una promesa que se resuelve con
 * 'ok' (se ve) o 'error' (se muestra el mensaje). Marca data-estado="cargando|ok|error" para las pruebas.
 */
export function fotoVisor(url, { alt = 'Foto de evidencia', clase = 'foto-grande', atributo = 'data-foto-grande', alClic } = {}) {
  const img = h('img', { alt, class: clase, [atributo]: '', decoding: 'async' });
  const aviso = h('p', { class: 'foto-error', role: 'alert', hidden: true, 'data-foto-error': '' }, '⚠ ' + MENSAJE_SIN_FOTO);
  const el = h('div', { class: 'foto-caja', 'data-estado': 'cargando' }, img, aviso);
  if (alClic) { img.addEventListener('click', alClic); img.style.cursor = 'zoom-in'; }
  const listo = new Promise((resolver) => {
    const ok = () => { el.dataset.estado = 'ok'; aviso.hidden = true; resolver('ok'); };
    const fallo = () => { el.dataset.estado = 'error'; img.hidden = true; aviso.hidden = false; resolver('error'); };
    let reintentado = false;
    img.addEventListener('load', ok);
    img.addEventListener('error', async () => {
      if (reintentado || /^(blob|data):/.test(url)) return fallo();   // un enlace local (demo) ya trae sus bytes: no hay nada más que intentar (y la CSP no permite pedirlo)
      reintentado = true;
      try {
        const resp = await fetch(url);
        if (!resp.ok) return fallo();
        const bytes = new Uint8Array(await resp.arrayBuffer());
        if (!tipoPorBytes(bytes)) return fallo();
        img.src = await aDataUrl(blobConTipo(bytes, null));
      } catch { fallo(); }
    });
    img.src = url;
  });
  return { el, img, listo };
}
