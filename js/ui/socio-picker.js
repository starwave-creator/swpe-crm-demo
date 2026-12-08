// Buscador de socios por nombre, DNI o celular, con "Agregar socio nuevo" dentro del mismo flujo.
// Para el equipo el DNI completo nunca llega: se busca por nombre o celular, o se escribe el DNI entero y se consulta socio_existe().
import { h } from './dom.js';
import { nombreCompleto, dniOculto, celularCorto, celularOSinNumero } from '../lib/socios.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** socios: lista ya cargada. onAlta(cb): abre el formulario de alta y llama cb(socio). Devuelve { el, focusEl, get, set }. */
export function socioPicker({ app, socios, value, onChange, onAlta, filtro, candidatos = null, placeholder = 'Buscar por nombre, DNI o celular…' }) {
  let sel = value ? socios.find((s) => s.id === value) || null : null;
  let dnis = null;   // solo el administrador lee los DNI completos
  let cola = null;   // ronda 7: personas de la cola que aún no son socios (consultas, contactos, pases), para no reescribir sus datos
  const input = h('input', { type: 'search', class: 'picker-input', autocomplete: 'off', placeholder, 'aria-label': 'Buscar socio por nombre, DNI o celular' });
  const lista = h('div', { class: 'picker-list', role: 'listbox', hidden: true });
  const chip = h('div', { class: 'picker-chip', hidden: true });
  const el = h('div', { class: 'picker' }, chip, h('div', { class: 'picker-row' }, input, onAlta && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => onAlta((m) => { if (!socios.some((x) => x.id === m.id)) socios.push(m); elegir(m); }, undefined) }, '+ Agregar socio nuevo')), lista);

  const pintarChip = () => {
    chip.replaceChildren();
    chip.hidden = !sel; input.hidden = !!sel;
    if (sel) chip.append(h('strong', {}, nombreCompleto(sel)), ' · ', dniOculto(sel.dni_ultimos4), ' · ', celularOSinNumero(sel.celular), sel.estado === 'pendiente' ? h('span', { class: 'badge badge-amarillo', style: { marginLeft: '.4rem' } }, 'pendiente de revisión') : null, ' ', h('button', { type: 'button', class: 'btn btn-link', onclick: () => { sel = null; pintarChip(); onChange && onChange(null); input.focus(); } }, 'Cambiar'));
  };
  function elegir(m) { sel = m; lista.hidden = true; input.value = ''; pintarChip(); onChange && onChange(m); }
  async function buscar() {
    const q = input.value.trim();
    lista.replaceChildren();
    if (q.length < 2) { lista.hidden = true; return; }
    const nq = norm(q), digits = q.replace(/\D/g, '');
    if (app.isAdmin() && dnis == null) { try { dnis = new Map((await app.db.list('member_dni')).map((d) => [d.member_id, d.dni])); } catch { dnis = new Map(); } }
    let res = socios.filter((s) => (!filtro || filtro(s)) && (norm(nombreCompleto(s)).includes(nq) || (digits.length >= 3 && String(s.celular || '').replace(/\D/g, '').includes(digits)) || (digits.length >= 4 && (s.dni_ultimos4 === digits || (dnis && String(dnis.get(s.id) || '').startsWith(digits))))));
    if (/^\d{6,15}$/.test(q) && !res.length) {
      try { const r = await app.db.rpc('socio_existe', { p_dni: q, p_celular: q }); const f = r && r[0] && socios.find((s) => s.id === r[0].socio_id); if (f) res = [f]; } catch { /* sin conexión: se muestra lo local */ }
    }
    res = res.slice(0, 7);
    let deCola = [];
    if (candidatos && onAlta) {
      if (cola == null) { try { cola = await candidatos(); } catch { cola = []; } }
      deCola = cola.filter((c) => norm(c.nombre).includes(nq) || (digits.length >= 3 && String(c.celular9 || '').includes(digits))).slice(0, 5);
    }
    lista.hidden = false;
    if (!res.length && !deCola.length) { lista.append(h('p', { class: 'muted picker-vacio' }, 'No hay socios con ese dato.', onAlta ? ' Usa "Agregar socio nuevo".' : '')); return; }
    res.forEach((s) => lista.append(h('button', { type: 'button', class: 'picker-item', role: 'option', onclick: () => elegir(s) }, h('strong', {}, nombreCompleto(s)), h('span', { class: 'muted' }, ` · ${dniOculto(s.dni_ultimos4)} · ${celularOSinNumero(s.celular)}`), s.estado === 'pendiente' && h('span', { class: 'badge badge-amarillo' }, 'pendiente'))));
    deCola.forEach((c) => lista.append(h('button', { type: 'button', class: 'picker-item picker-cola', role: 'option', 'data-candidato-cola': c.celular9, onclick: () => { lista.hidden = true; input.value = ''; const [nombres, ...resto] = String(c.nombre).replace(/\s*\(demo\)\s*$/, '').split(' '); onAlta((m) => { if (!socios.some((x) => x.id === m.id)) socios.push(m); elegir(m); }, { nombres, apellidos: resto.join(' '), celular: c.celular9 }); } }, h('strong', {}, c.nombre), h('span', { class: 'muted' }, ` · ${c.celular9} · en la cola (${c.origen}), aún no es socio: se abre su alta con sus datos`))));
  }
  let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(buscar, 180); });
  pintarChip();
  return { el, focusEl: input, get: () => sel?.id || null, set: (v) => { sel = v ? socios.find((s) => s.id === v) || null : null; pintarChip(); } };
}
