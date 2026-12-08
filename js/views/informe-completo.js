// Informe del plan, completo, dentro de la herramienta: portada, índice, puntos 0 a 5 y anexos (sin el punto 6).
// El contenido NO es un archivo: viene de la tabla report_sections (con RLS: admin; dueño solo si Ajustes lo permite; equipo nada).
// Se pinta con nodos de texto, nunca con innerHTML. Los códigos "X.Y-NN" de toda la herramienta abren aquí, en esa sección,
// resaltando el paso o la fila NN (si no se puede resaltar la fila, la sección completa), con botón "Volver".
import { h } from '../ui/dom.js';
import { pageHeader, emptyState } from '../ui/table.js';
import { loadTables } from '../data/index.js';
import { resolverWhatsapp } from '../lib/whatsapp.js';

/** Texto con **negritas**, `código` y [enlaces internos](#sec:1.4) a nodos del DOM. */
function inline(texto, params) {
  const t = resolverWhatsapp(texto, params);
  const out = [];
  for (const parte of t.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)) {
    if (!parte) continue;
    let m;
    if ((m = parte.match(/^\*\*([^*]+)\*\*$/))) out.push(h('strong', {}, m[1]));
    else if ((m = parte.match(/^`([^`]+)`$/))) out.push(h('code', {}, m[1]));
    else if ((m = parte.match(/^\[([^\]]+)\]\(#sec:([^)]+)\)$/))) out.push(h('a', { href: '#/informe?sec=' + encodeURIComponent(m[2]) }, m[1]));
    else if ((m = parte.match(/^\[([^\]]+)\]\(([^)]+)\)$/))) out.push(m[1]);
    else out.push(parte);
  }
  return out;
}
const textoPlano = (b) => JSON.stringify(b.contenido).replace(/[{}\[\]"\\]/g, ' ').toLowerCase();

export default async function informeCompleto(app, q) {
  const filas = (await loadTables(app.db, { report_sections: { order: ['orden'] } })).report_sections;
  if (!filas.length) return h('div', {}, pageHeader('Informe del plan'), emptyState({ title: 'El informe todavía no está cargado', text: 'Ejecuta supabase/seed.sql: ahí viene el informe completo.', example: 'Punto 1.4: Cinco puertas de decisión' }));
  const secciones = [];
  for (const b of filas) {
    let s = secciones[secciones.length - 1];
    if (!s || s.clave !== b.seccion) { s = { clave: b.seccion, titulo: b.seccion_titulo, bloques: [] }; secciones.push(s); }
    s.bloques.push(b);
  }
  const P = app.params;
  const nodos = new Map();      // clave -> nodo de la sección
  const cuerpo = h('div', { class: 'informe-cuerpo' });

  for (const s of secciones) {
    // paso/fila NN: se numeran las filas de la primera tabla de la sección; si no hay tabla, los ítems de la primera lista
    const principal = s.bloques.find((b) => b.tipo === 'tabla') || s.bloques.find((b) => b.tipo === 'lista' || b.tipo === 'lista_numerada');
    const sec = h('section', { class: 'informe-sec', id: 'sec-' + s.clave, 'data-sec': s.clave });
    for (const b of s.bloques) {
      const c = b.contenido;
      if (b.tipo === 'titulo') sec.append(h('h' + Math.min(4, c.nivel + 1), { class: 'inf-h' + c.nivel }, inline(c.texto, P), c.clave && h('span', { class: 'inf-clave' }, c.clave)));
      else if (b.tipo === 'parrafo') sec.append(h('p', {}, inline(c.texto, P)));
      else if (b.tipo === 'separador') sec.append(h('hr', {}));
      else if (b.tipo === 'lista' || b.tipo === 'lista_numerada') sec.append(h(b.tipo === 'lista' ? 'ul' : 'ol', {}, c.items.map((it, i) => h('li', { 'data-paso': b === principal ? i + 1 : null }, b === principal && h('span', { class: 'paso-n', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), inline(it, P)))));
      else if (b.tipo === 'tabla') sec.append(h('div', { class: 'table-scroll' }, h('table', { class: 'table dense' },
        h('thead', {}, h('tr', {}, b === principal && h('th', { scope: 'col' }, 'N.º'), c.head.map((x) => h('th', { scope: 'col' }, inline(x, P))))),
        h('tbody', {}, c.rows.map((r, i) => h('tr', { 'data-paso': b === principal ? i + 1 : null }, b === principal && h('td', { class: 'paso-n' }, String(i + 1).padStart(2, '0')), r.map((x, j) => h('td', { 'data-label': c.head[j] }, inline(x, P)))))))));
    }
    sec._texto = s.bloques.map(textoPlano).join(' ');
    nodos.set(s.clave, { el: sec, s });
    cuerpo.append(sec);
  }

  // ----------------------------------------------------- índice lateral y buscador
  const aviso = h('p', { class: 'muted', id: 'inf-resultados', role: 'status' });
  const indice = h('ul', { class: 'informe-indice' });
  const itemIdx = new Map();
  for (const s of secciones) {
    const li = h('li', { class: /^\d+$|^anexos?$|^portada$|^resumen$|^indice$|^fuentes$/.test(s.clave) ? 'idx-padre' : '' }, h('a', { href: '#/informe?sec=' + encodeURIComponent(s.clave), 'data-idx': s.clave }, s.titulo));
    itemIdx.set(s.clave, li); indice.append(li);
  }
  const buscador = h('input', { type: 'search', id: 'inf-buscar', placeholder: 'Buscar en el informe…', 'aria-label': 'Buscar en el informe', autocomplete: 'off' });
  buscador.addEventListener('input', () => {
    const t = buscador.value.trim().toLowerCase();
    let n = 0;
    for (const [k, { el }] of nodos) { const ok = !t || el._texto.includes(t) || k.toLowerCase() === t; el.hidden = !ok; itemIdx.get(k).hidden = !ok; if (ok && t) n++; }
    aviso.textContent = t ? `${n} sección(es) con «${buscador.value.trim()}».` : '';
  });
  const volver = q.volver ? h('div', { class: 'informe-volver no-print' }, h('a', { class: 'btn btn-sm btn-primary', id: 'inf-volver', href: '#' + q.volver }, '← Volver'), h('span', { class: 'muted' }, ' al lugar desde el que llegaste')) : null;

  // ----------------------------------------------------- resaltar la sección y el paso al abrir
  app.alMontar = (main) => {
    const nodo = q.sec && nodos.get(q.sec);
    if (!nodo) { main.scrollTo ? main.scrollTo(0, 0) : null; window.scrollTo(0, 0); return; }
    document.querySelectorAll('.resaltado').forEach((e) => e.classList.remove('resaltado'));
    let destino = nodo.el;
    const paso = q.paso ? nodo.el.querySelector(`[data-paso="${Number(q.paso)}"]`) : null;
    if (paso) destino = paso;
    destino.classList.add('resaltado');
    destino.scrollIntoView({ block: 'center', behavior: 'auto' });
    const idx = document.querySelector(`[data-idx="${CSS.escape(q.sec)}"]`); if (idx) idx.setAttribute('aria-current', 'location');
  };
  const pie = !numeroOk(P) ? h('p', { class: 'muted' }, 'El número de WhatsApp que aparece en este informe sale de Ajustes y todavía está como "(provisional)".') : null;
  return h('div', {}, pageHeader('Informe del plan', { subtitle: 'El informe completo, dentro de la herramienta.', help: 'Es el informe original: la única fuente de verdad del plan. Los códigos como 1.5-03 que ves en la herramienta (sección 1.5, paso o fila 03) abren esta página en el lugar exacto. Usa el índice o el buscador para moverte.' }),
    volver,
    h('div', { class: 'informe-layout' },
      h('aside', { class: 'informe-lateral no-print' }, h('details', { open: window.innerWidth >= 1024 }, h('summary', {}, 'Índice y buscador'), h('div', { class: 'field' }, h('label', { for: 'inf-buscar' }, 'Buscar'), buscador), aviso, indice)),
      h('article', { class: 'informe-doc' }, pie, cuerpo)));
}
const numeroOk = (P) => P?.whatsapp_confirmado === true;
