// Envoltorio de Chart.js: colores del tema, tooltips en español y tabla de datos accesible.
import { h } from '../ui/dom.js';
import { fmtSoles } from '../lib/money.js';

const live = new Set();
export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const palette = () => [1, 2, 3, 4, 5, 6].map((i) => css('--c' + i));
/** Destruye solo los graficos dentro de un contenedor (para repintar una tarjeta sin tocar el resto). */
export function destroyChartsIn(root) {
  [...root.querySelectorAll('canvas')].forEach((cv) => { const c = window.Chart?.getChart?.(cv); if (c) { try { c.destroy(); } catch { /* ya destruido */ } live.delete(c); } });
}
export function destroyCharts() { live.forEach((c) => { try { c.destroy(); } catch { /* ya destruido */ } }); live.clear(); }

function defaults() {
  const C = window.Chart;
  C.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  C.defaults.font.size = 12;
  C.defaults.color = css('--muted');
  C.defaults.borderColor = css('--grid');
  C.defaults.plugins.legend.labels.usePointStyle = true;
  C.defaults.plugins.legend.labels.boxWidth = 8;
  C.defaults.plugins.tooltip.padding = 10;
  C.defaults.locale = 'es-PE';
}

/** Crea una caja con un canvas y el gráfico. aria: descripción para lectores de pantalla. */
export function chartBox({ config, aria, height = 'normal' }) {
  const canvas = h('canvas', { role: 'img', 'aria-label': aria });
  const box = h('div', { class: ['chart-box', height === 'tall' && 'tall', height === 'short' && 'short'] }, canvas);
  const make = () => {
    if (!window.Chart) { box.replaceChildren(h('p', { class: 'muted' }, 'No se cargó la librería de gráficos.')); return; }
    if (!box.isConnected) { requestAnimationFrame(make); return; }
    defaults();
    const chart = new window.Chart(canvas, config);
    live.add(chart);
  };
  requestAnimationFrame(make);
  return box;
}
/** Tarjeta con gráfico, leyenda en texto y tabla de datos (para quien no distingue colores). */
export function chartCard({ title, subtitle, config, aria, legend, table, height }) {
  return h('section', { class: 'card' },
    h('h2', { class: 'card-title' }, title), subtitle && h('p', { class: 'muted' }, subtitle),
    chartBox({ config, aria: aria || title, height }),
    legend && h('div', { class: 'legend' }, legend.map((l) => h('span', {}, h('i', { style: { background: l.color } }), l.label))),
    table && h('details', { class: 'help-box no-print', style: { marginTop: '.6rem' } }, h('summary', {}, 'Ver los datos'), dataTbl(table)));
}
function dataTbl({ head, rows }) {
  return h('div', { class: 'table-scroll' }, h('table', { class: 'table dense' },
    h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { 'data-label': head[i] }, c)))))));
}
export const moneyTick = (v) => fmtSoles(v);
export const lineStyle = (color, dash) => ({ borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 3, pointHoverRadius: 5, tension: 0.25, borderDash: dash || [] });
export const baseOptions = (extra = {}) => ({ responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, ...extra });
