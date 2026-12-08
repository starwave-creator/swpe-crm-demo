// Cronograma tipo Gantt en SVG propio: barras por tramo, línea punteada en Campaña destacada y marcadores numerados de puertas.
import { h } from '../ui/dom.js';
import { addDays, diffDays, fmtDay, weekStart, fmtDate } from '../lib/dates.js';

const S = (tag, attrs, ...kids) => h('svg:' + tag, attrs, ...kids);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** items: [{ label, title, start, end, cls }]. gates: [{ numero, fecha, nombre }]. */
export function ganttSvg({ items, from, to, bf, gates = [], today, rowH = 28, labelW = 210, aria = 'Cronograma' }) {
  const W = 1000, padR = 14, top = 54;
  const days = diffDays(from, to) + 1;
  const x0 = labelW, dayW = (W - labelW - padR) / days;
  const X = (d) => x0 + diffDays(from, d) * dayW;
  const H = top + items.length * rowH + 14;
  const svg = S('svg', { class: 'gantt', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': aria, preserveAspectRatio: 'xMinYMin meet' });
  svg.append(S('title', {}, aria));
  // semanas
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) {
    const d = w < from ? from : w;
    const x = X(d);
    svg.append(S('line', { class: 'g-grid', x1: x, x2: x, y1: top - 8, y2: H - 8 }));
    svg.append(S('text', { class: 'g-muted', x: x + 3, y: top - 12 }, fmtDay(d)));
  }
  // meses
  let m = from.slice(0, 7);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (d === from || d.endsWith('-01')) {
      const nombre = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4);
      svg.append(S('text', { class: 'g-txt', x: X(d) + 3, y: 14, 'font-weight': '700' }, nombre));
    }
  }
  // puertas (fila superior)
  gates.forEach((g) => {
    if (g.fecha < from || g.fecha > to) return;
    const x = X(g.fecha) + dayW / 2;
    svg.append(S('line', { class: 'g-grid', x1: x, x2: x, y1: 24, y2: H - 8, 'stroke-dasharray': '2 3' }));
    svg.append(S('g', { role: 'img', 'aria-label': `Puerta ${g.numero}: ${g.nombre || ''} ${fmtDate(g.fecha)}` },
      S('title', {}, `Puerta ${g.numero}: ${g.nombre || ''} (${fmtDate(g.fecha)})`),
      S('circle', { class: 'g-gate', cx: x, cy: 31, r: 9 }), S('text', { class: 'g-gate-n', x, y: 35 }, String(g.numero))));
  });
  // filas
  items.forEach((it, i) => {
    const y = top + i * rowH;
    if (i % 2 === 0) svg.append(S('rect', { x: 0, y, width: W, height: rowH, fill: 'currentColor', opacity: '.035' }));
    svg.append(S('text', { class: 'g-txt', x: 8, y: y + rowH / 2 + 4 }, cut(it.label, Math.floor(labelW / 6.3)), S('title', {}, it.title || it.label)));
    const s = it.start < from ? from : it.start, e = it.end > to ? to : it.end;
    if (e < from || s > to) return;
    const bx = X(s), bw = Math.max((diffDays(s, e) + 1) * dayW, 4);
    svg.append(S('rect', { class: ['g-bar', it.cls].filter(Boolean).join(' '), x: bx, y: y + 5, width: bw, height: rowH - 10, rx: 4 },
      S('title', {}, `${it.title || it.label}: ${fmtDate(it.start)} al ${fmtDate(it.end)}`)));
  });
  if (bf && bf >= from && bf <= to) {
    const x = X(bf) + dayW / 2;
    svg.append(S('line', { class: 'g-bf', x1: x, x2: x, y1: 20, y2: H - 8 }));
    svg.append(S('text', { class: 'g-txt', x: x + 4, y: H - 14, fill: 'currentColor', 'font-weight': '700' }, 'Campaña destacada ' + fmtDay(bf)));
  }
  if (today && today >= from && today <= to) {
    const x = X(today) + dayW / 2;
    svg.append(S('line', { class: 'g-today', x1: x, x2: x, y1: 20, y2: H - 8 }));
  }
  return h('div', { class: 'svg-scroll' }, svg);
}
