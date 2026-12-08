// Diálogos propios de la página (nada de alert/confirm del navegador), avisos y estado de carga.
import { h, $$ } from './dom.js';

let toastHost;
export function toast(message, type = 'ok', ms = 4200) {
  if (!toastHost) { toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastHost); }
  const t = h('div', { class: ['toast', 'toast-' + type] }, message);
  toastHost.append(t);
  setTimeout(() => t.remove(), type === 'error' ? Math.max(ms, 7000) : ms);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Abre un modal. content: Node. actions: [{label, variant, onClick(close)}]. Devuelve { close, el }. */
export function openModal({ title, content, actions = [], size = 'md', onClose, closable = true }) {
  const previo = document.activeElement;
  const titleId = 'm' + Math.random().toString(36).slice(2, 8);
  let closed = false;
  // Escape cierra el diálogo de arriba aunque el foco se haya perdido (por ejemplo, tras un botón deshabilitado)
  const onEsc = (e) => { if (e.key === 'Escape' && closable && !closed && [...document.querySelectorAll('.overlay')].pop() === overlay) { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onEsc);
  const close = (result) => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onEsc);
    overlay.remove(); document.body.classList.remove('modal-open');
    previo && previo.focus && previo.focus();
    onClose && onClose(result);
  };
  const footer = actions.length ? h('div', { class: 'modal-actions' }, actions.map((a) => h('button', {
    type: 'button', class: ['btn', a.variant ? 'btn-' + a.variant : ''], disabled: a.disabled,
    onclick: async (ev) => {
      if (!a.onClick) return close(a.value);
      const btn = ev.currentTarget; btn.disabled = true;
      try { await a.onClick(close); } finally { if (!closed) btn.disabled = false; }
    },
  }, a.label))) : null;
  const dlg = h('div', { class: ['modal', 'modal-' + size], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'modal-head' }, h('h2', { id: titleId }, title),
      closable && h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': 'Cerrar', onclick: () => close() }, '✕')),
    h('div', { class: 'modal-body' }, content), footer);
  const overlay = h('div', { class: 'overlay', onmousedown: (e) => { if (closable && e.target === overlay) close(); } }, dlg);
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && closable) { e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = $$(FOCUSABLE, dlg).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  document.body.append(overlay); document.body.classList.add('modal-open');
  const first = $$('input,select,textarea', dlg).find((x) => x.type !== 'hidden') || $$(FOCUSABLE, dlg)[0];
  first && first.focus();
  return { close, el: dlg };
}

/** Confirmación con diálogo propio. Devuelve Promise<boolean>. */
export function confirmDialog({ title = '¿Seguro?', message, confirmLabel = 'Sí, continuar', cancelLabel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    openModal({
      title, size: 'sm', content: h('p', {}, message),
      actions: [{ label: cancelLabel, variant: 'ghost', value: false }, { label: confirmLabel, variant: danger ? 'danger' : 'primary', value: true }],
      onClose: (v) => resolve(v === true),
    });
  });
}
export function messageDialog({ title, content, closeLabel = 'Entendido' }) {
  return openModal({ title, content: typeof content === 'string' ? h('p', {}, content) : content, actions: [{ label: closeLabel, variant: 'primary' }] });
}
/** Pantalla de carga / error con reintento. */
export function loadingBox(text = 'Cargando…') { return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text); }
export function errorBox(err, retry) {
  return h('div', { class: 'error-box', role: 'alert' },
    h('strong', {}, 'No se pudo cargar'), h('p', {}, friendlyError(err)),
    retry && h('button', { type: 'button', class: 'btn', onclick: retry }, 'Reintentar'));
}
export function friendlyError(err) {
  if (!err) return 'Ocurrió un error. Inténtalo otra vez.';
  if (err.userMessage) return err.userMessage;
  const m = String(err.message || err);
  if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(m)) return 'Sin conexión con el servidor. Revisa tu internet y vuelve a intentar. Lo que escribiste no se perdió.';
  return m;
}
