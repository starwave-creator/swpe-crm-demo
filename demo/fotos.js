// Fotos de evidencia del modo demo: se guardan en IndexedDB del navegador (no en Supabase Storage) y se ven igual.
// Vive en demo/, FUERA de web/. Nada de esto viaja a producción.
const BD = 'crm-demo-demo-fotos', TABLA = 'fotos';
function abrir() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = async (modo, fn) => { const db = await abrir(); return new Promise((res, rej) => { const t = db.transaction(TABLA, modo); const out = fn(t.objectStore(TABLA)); t.oncomplete = () => { db.close(); res(out && 'result' in out ? out.result : undefined); }; t.onerror = () => { db.close(); rej(t.error); }; }); };
// Se guardan los BYTES y el tipo (no el Blob): así la foto vuelve con su tipo MIME correcto aunque el navegador pierda el del Blob al leerlo de IndexedDB.
import { blobConTipo } from '../js/ui/foto.js';
export const guardarFoto = async (path, blob) => { const buf = await blob.arrayBuffer(); return tx('readwrite', (s) => s.put({ buf, type: blob.type || '' }, path)); };
export const leerFoto = async (path) => {
  const v = await tx('readonly', (s) => s.get(path));
  if (!v) return null;
  if (v instanceof Blob) return blobConTipo(await v.arrayBuffer(), v.type);   // fotos guardadas antes de esta versión
  return blobConTipo(v.buf, v.type);
};
export const borrarFoto = (path) => tx('readwrite', (s) => s.delete(path));
export const borrarTodas = () => tx('readwrite', (s) => s.clear());
