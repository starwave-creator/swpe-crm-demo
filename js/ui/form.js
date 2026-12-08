// Formularios cortos con validación en español sencillo. Lo escrito nunca se pierde si algo falla.
import { h } from './dom.js';
import { openModal, friendlyError } from './modal.js';

let seq = 0;
const optList = (options) => (options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }));

/**
 * fields: [{ name, label, type, required, options, help, placeholder, min, max, step, default, maxlength, rows, full, readonly, noSave, onChange }]
 * type: text | textarea | number | money | date | time | select | checkbox | url | tel | email | password | section | note | custom
 *  - select: las opciones pueden traer { group } para agruparlas.
 *  - noSave: el campo se muestra pero no viaja al guardar (por ejemplo datos "calculados").
 *  - custom: { build(ctx) -> { el, get(), set(v) } } para controles propios (buscador de socios).
 */
export function buildForm(fields, values = {}) {
  const controls = new Map();
  const errors = new Map();
  const id = (n) => `f${++seq}-${n}`;
  const ctxApi = {
    set: (n, v) => { const c = controls.get(n); if (!c) return; if (c.custom) c.custom.set(v); else if (c.f.type === 'checkbox') c.ctl.checked = !!v; else c.ctl.value = v ?? ''; },
    get: (n) => { const c = controls.get(n); return c ? readOne(c) : undefined; },
    show: (n, on) => { const c = controls.get(n); if (c) c.row.hidden = !on; c.hiddenByCode = !on; },
    enable: (n, on) => { const c = controls.get(n); if (c && !c.custom) c.ctl.disabled = !on; },
    setOptions: (n, options, keep = true) => { const c = controls.get(n); if (c && c.f.type === 'select') fillSelect(c.ctl, { ...c.f, options }, keep ? c.ctl.value : null); },
    setLabel: (n, text) => { const c = controls.get(n); const lb = c && c.row.querySelector('label'); if (lb && lb.firstChild) lb.firstChild.textContent = text; },
    setHelp: (n, text) => { const c = controls.get(n); const hp = c && c.row.querySelector('.help'); if (hp) hp.textContent = text || ''; },
  };
  function fillSelect(ctl, f, current) {
    ctl.replaceChildren();
    if (!f.required || current == null || current === '') ctl.append(h('option', { value: '' }, f.placeholder || (f.required ? 'Elige una opción' : '—')));
    const groups = new Map();
    for (const o of optList(f.options)) { const g = o.group || ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
    for (const [g, os] of groups) {
      const parent = g ? h('optgroup', { label: g }) : ctl;
      os.forEach((o) => parent.append(h('option', { value: o.value }, o.label)));
      if (g) ctl.append(parent);
    }
    ctl.value = current == null ? '' : String(current);
  }
  const rows = fields.map((f) => {
    if (f.type === 'section') return h('h3', { class: 'form-section' }, f.label);
    if (f.type === 'note') return h('p', { class: 'form-note' }, f.label);
    const cid = id(f.name);
    const v = values[f.name] !== undefined ? values[f.name] : f.default;
    let ctl;
    const common = { id: cid, name: f.name, required: f.required, disabled: f.readonly, 'aria-describedby': cid + '-h' };
    if (f.type === 'custom') {
      const custom = f.build({ ...ctxApi, id: cid, value: v });
      const err = h('span', { class: 'field-error', id: cid + '-e', role: 'alert' });
      errors.set(f.name, err);
      const row = h('div', { class: ['field', f.full && 'full'] }, h('label', { for: cid }, f.label, f.required && h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')), custom.el, f.help && h('small', { id: cid + '-h', class: 'help' }, f.help), err);
      controls.set(f.name, { ctl: custom.focusEl || custom.el, f, custom, row });
      return row;
    }
    switch (f.type) {
      case 'textarea': ctl = h('textarea', { ...common, rows: f.rows || 3, maxlength: f.maxlength, placeholder: f.placeholder }); ctl.value = v ?? ''; break;
      case 'select': ctl = h('select', common); fillSelect(ctl, f, v); break;
      case 'checkbox': ctl = h('input', { ...common, type: 'checkbox', required: false }); ctl.checked = !!v; break;
      case 'number': case 'money':
        ctl = h('input', { ...common, type: 'number', inputmode: 'decimal', step: f.step || (f.type === 'money' ? '0.01' : 'any'), min: f.min, max: f.max, placeholder: f.placeholder }); ctl.value = v ?? ''; break;
      case 'date': ctl = h('input', { ...common, type: 'date', min: f.min, max: f.max }); ctl.value = v ?? ''; break;
      case 'time': ctl = h('input', { ...common, type: 'time' }); ctl.value = v ? String(v).slice(0, 5) : ''; break;
      default: ctl = h('input', { ...common, type: f.type || 'text', maxlength: f.maxlength, placeholder: f.placeholder, autocomplete: f.autocomplete || 'off' }); ctl.value = v ?? '';
    }
    const err = h('span', { class: 'field-error', id: cid + '-e', role: 'alert' });
    errors.set(f.name, err);
    let row;
    if (f.type === 'checkbox') {
      row = h('div', { class: ['field', 'field-check', f.full && 'full'] }, h('label', { for: cid }, ctl, ' ', f.label), f.help && h('small', { id: cid + '-h', class: 'help' }, f.help), err);
    } else {
      row = h('div', { class: ['field', f.full && 'full'] },
        h('label', { for: cid }, f.label, f.required && h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')),
        f.type === 'money' ? h('div', { class: 'money' }, h('span', { 'aria-hidden': 'true' }, 'S/'), ctl) : ctl,
        f.help && h('small', { id: cid + '-h', class: 'help' }, f.help), err);
    }
    controls.set(f.name, { ctl, f, row });
    if (f.onChange) ctl.addEventListener('change', () => f.onChange(f.type === 'checkbox' ? ctl.checked : ctl.value, ctxApi));
    return row;
  });
  const bannerMsg = h('span', {});
  const bannerBtn = h('button', { type: 'button', class: 'btn btn-sm', hidden: true }, 'Reintentar');
  const banner = h('div', { class: 'form-error', role: 'alert', hidden: true }, bannerMsg, ' ', bannerBtn);
  const el = h('form', { class: 'form', novalidate: true }, banner, h('div', { class: 'form-grid' }, rows));

  const setError = (name, msg) => { const e = errors.get(name); if (e) e.textContent = msg || ''; const c = controls.get(name); if (c && c.ctl.setAttribute) c.ctl.setAttribute('aria-invalid', msg ? 'true' : 'false'); };
  const showBanner = (msg, retry) => { banner.hidden = !msg; bannerMsg.textContent = msg || ''; bannerBtn.hidden = !(msg && retry); bannerBtn.onclick = retry || null; };
  function readOne({ ctl, f, custom }) {
    if (custom) return custom.get();
    if (f.type === 'checkbox') return ctl.checked;
    const raw = ctl.value;
    if (f.type === 'number' || f.type === 'money') return raw === '' ? null : Number(raw);
    if (f.type === 'select') return raw === '' ? null : raw;
    return raw.trim() === '' ? null : (f.type === 'password' ? raw : raw.trim());
  }
  function read() {
    const out = {}; let first = null; let bad = false;
    for (const [name, c] of controls) {
      const { ctl, f } = c;
      setError(name, '');
      if (c.hiddenByCode) continue;
      const val = readOne(c);
      let msg = '';
      if (f.required && (val == null || val === '')) msg = 'Este dato es obligatorio.';
      else if ((f.type === 'number' || f.type === 'money') && val != null) {
        if (Number.isNaN(val)) msg = 'Escribe solo números.';
        else if (f.min != null && val < Number(f.min)) msg = `Debe ser ${f.min} o más.`;
        else if (f.max != null && val > Number(f.max)) msg = `Debe ser ${f.max} o menos.`;
        else if (f.integer && !Number.isInteger(val)) msg = 'Escribe un número entero.';
      } else if (f.type === 'date' && val != null && !/^\d{4}-\d{2}-\d{2}$/.test(val)) msg = 'Elige una fecha válida.';
      else if (f.type === 'url' && val != null && !/^https?:\/\/\S+$/i.test(val)) msg = 'Escribe un enlace que empiece con http:// o https://';
      else if (f.type === 'email' && val != null && !/^\S+@\S+\.\S+$/.test(val)) msg = 'Escribe un correo válido.';
      else if (f.minlength && val != null && String(val).length < f.minlength) msg = `Escribe al menos ${f.minlength} caracteres.`;
      if (!msg && f.validate) msg = f.validate(val, out) || '';
      if (msg) { setError(name, msg); bad = true; first = first || ctl; }
      if (!f.noSave) out[name] = val;
    }
    if (bad) { first && first.focus && first.focus(); return null; }
    return out;
  }
  return { el, read, setError, showBanner, controls, ctx: ctxApi };
}

/**
 * Abre un formulario en un modal con UN solo botón "Guardar".
 * onSubmit(values) puede lanzar un error: se muestra "No se guardó" en rojo con "Reintentar" y NO se pierde lo escrito.
 * "Guardado" solo se anuncia (en quien llama) cuando onSubmit terminó sin error, es decir, cuando el servidor confirmó.
 */
export function openForm({ title, fields, values = {}, submitLabel = 'Guardar', cancelLabel = 'Cancelar', onSubmit, size = 'md', intro, extraActions = [], extraSubmit = [], afterBuild, onClose }) {
  const form = buildForm(fields, values);
  const content = h('div', {}, intro && h('p', { class: 'form-intro' }, intro), form.el);
  let modalRef;
  const submitWith = (meta) => async (close) => {
    form.showBanner('');
    const vals = form.read();
    if (!vals) return;
    try {
      const r = await onSubmit(vals, { close, meta });
      close(r === undefined ? true : r);
    } catch (e) {
      form.showBanner('No se guardó. ' + friendlyError(e), () => modalRef?.el.querySelector('.btn-primary')?.click());
    }
  };
  const submit = submitWith(undefined);
  form.el.addEventListener('submit', (e) => { e.preventDefault(); });
  const modal = openModal({
    title, content, size, onClose,
    actions: [{ label: cancelLabel, variant: 'ghost', value: false }, ...extraActions, ...extraSubmit.map((e) => ({ label: e.label, variant: e.variant, onClick: submitWith(e.meta) })), { label: submitLabel, variant: 'primary', onClick: submit }],
  });
  modalRef = modal;
  form.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); modal.el.querySelector('.btn-primary')?.click(); } });
  afterBuild && afterBuild(form, modal);
  return modal;
}
