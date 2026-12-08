// Conservar la vista al cambiar pestaña, filtro, orden o página (ronda 4, punto 1).
// Causa del salto: cada cambio reemplazaba el DOM (router con "Cargando…" + scrollTo(0,0), gráfico del panel con clear(body), tablas con replaceChildren),
// y al reemplazar se perdían el scroll de la página, el scroll interno de las tablas y el foco.
// UNA sola utilidad: conservarVista(raiz, fn) captura el estado, ejecuta el cambio de DOM (fn) y lo restaura.
//   - scroll de la página (window y .main), scroll interno de cada .table-scroll / [data-conservar-scroll]
//   - elemento con foco (por id, data-fk o texto/rol)
//   - opcional (valores: true): lo que la persona estaba escribiendo (campos marcados data-sucio)

const SCROLLERS = '.table-scroll, [data-conservar-scroll]';

/** Clave estable de un elemento enfocable dentro de `raiz`. */
export function claveElemento(el, raiz) {
  if (!el || el === document.body || !raiz.contains(el)) return null;
  if (el.id) return '#' + el.id;
  const fk = el.closest('[data-fk]');
  if (fk && raiz.contains(fk)) return 'fk:' + fk.getAttribute('data-fk');
  const sel = el.tagName.toLowerCase() + (el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : '');
  const mismos = [...raiz.querySelectorAll(sel)];
  const etiqueta = (el.getAttribute('aria-label') || el.getAttribute('name') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const parecidos = mismos.filter((x) => (x.getAttribute('aria-label') || x.getAttribute('name') || x.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) === etiqueta);
  return `sel:${sel}|${etiqueta}|${Math.max(0, parecidos.indexOf(el))}`;
}
function buscarClave(clave, raiz) {
  if (!clave) return null;
  if (clave.startsWith('#')) return raiz.querySelector('#' + CSS.escape(clave.slice(1)));
  if (clave.startsWith('fk:')) { const el = raiz.querySelector(`[data-fk="${CSS.escape(clave.slice(3))}"]`); return el && (el.matches('button,a,input,select,textarea,[tabindex]') ? el : el.querySelector('button,a,input,select,textarea,[tabindex]')); }
  const [, sel, etiqueta, idx] = clave.match(/^sel:(.*?)\|(.*)\|(\d+)$/) || [];
  if (!sel) return null;
  const mismos = [...raiz.querySelectorAll(sel)].filter((x) => (x.getAttribute('aria-label') || x.getAttribute('name') || x.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) === etiqueta);
  return mismos[Number(idx)] || mismos[0] || null;
}
const claveCampo = (el, i) => (el.id ? '#' + el.id : el.name ? `n:${el.name}:${i}` : null);

export function capturar(raiz, { valores = false } = {}) {
  const main = document.getElementById('main');
  const snap = {
    winY: window.scrollY, winX: window.scrollX, mainTop: main ? main.scrollTop : 0,
    inner: [...raiz.querySelectorAll(SCROLLERS)].map((el, i) => ({ i, clave: el.getAttribute('data-fk') || null, left: el.scrollLeft, top: el.scrollTop })),
    foco: claveElemento(document.activeElement, raiz),
    selStart: null, selEnd: null, campos: [],
  };
  const a = document.activeElement;
  if (a && raiz.contains(a) && typeof a.selectionStart === 'number') { try { snap.selStart = a.selectionStart; snap.selEnd = a.selectionEnd; } catch { /* tipo sin selección */ } }
  if (valores) {
    [...raiz.querySelectorAll('input[data-sucio], textarea[data-sucio], select[data-sucio]')].forEach((el, i) => {
      const k = claveCampo(el, i); if (k && el.type !== 'file') snap.campos.push({ k, type: el.type, value: el.value, checked: el.checked });
    });
  }
  return snap;
}
export function restaurar(snap, raiz) {
  const main = document.getElementById('main');
  for (const c of snap.campos) {
    const el = c.k.startsWith('#') ? raiz.querySelector('#' + CSS.escape(c.k.slice(1))) : raiz.querySelector(`[name="${CSS.escape(c.k.split(':')[1])}"]`);
    if (el && el.type === c.type) { if (c.type === 'checkbox' || c.type === 'radio') el.checked = c.checked; else el.value = c.value; el.setAttribute('data-sucio', '1'); }
  }
  const inner = [...raiz.querySelectorAll(SCROLLERS)];
  snap.inner.forEach((s) => { const el = (s.clave && inner.find((x) => x.getAttribute('data-fk') === s.clave)) || inner[s.i]; if (el) { el.scrollLeft = s.left; el.scrollTop = s.top; } });
  if (main) main.scrollTop = snap.mainTop;
  window.scrollTo({ top: snap.winY, left: snap.winX, behavior: 'instant' });
  const el = buscarClave(snap.foco, raiz);
  if (el && el !== document.activeElement) {
    el.focus({ preventScroll: true });
    if (snap.selStart != null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(snap.selStart, snap.selEnd); } catch { /* tipo sin selección */ } }
  }
}
/**
 * Ejecuta `fn` (que reemplaza contenido de `raiz`) conservando scroll, scroll interno y foco.
 * Mientras tanto fija la altura de `raiz` para que la página no se encoja y el navegador no mueva el scroll.
 */
export function conservarVista(raiz, fn, opts = {}) {
  if (!raiz || !raiz.isConnected) return fn();
  const snap = capturar(raiz, opts);
  const alto = raiz.offsetHeight;
  raiz.style.minHeight = alto + 'px';
  const soltar = () => { raiz.style.minHeight = ''; };
  const fin = (r) => { restaurar(snap, raiz); requestAnimationFrame(() => { restaurar(snap, raiz); soltar(); setTimeout(() => restaurar(snap, raiz), 0); }); return r; };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.then(fin, (e) => { soltar(); throw e; });
    return fin(r);
  } catch (e) { soltar(); throw e; }
}
/** Marca los campos que la persona tocó, para no borrarlos en una actualización automática. Se instala una vez sobre #main. */
export function vigilarCampos(raiz) {
  if (raiz.__vigilado) return; raiz.__vigilado = true;
  const marca = (e) => { const t = e.target; if (t && t.setAttribute && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) t.setAttribute('data-sucio', '1'); };
  raiz.addEventListener('input', marca, true); raiz.addEventListener('change', marca, true);
}
