// Mapa de calor de riesgos: probabilidad (columnas) por impacto (filas). Cada riesgo es un número; la lista de abajo dice cuál es cuál.
import { h } from '../ui/dom.js';

const PROB = ['baja', 'media', 'alta'];
const IMP = ['alto', 'medio', 'bajo']; // de arriba hacia abajo
export const nivelRiesgo = (p, i) => { const s = PROB.indexOf(p) + (2 - IMP.indexOf(i)); return s >= 3 ? 2 : s === 2 ? 1 : 0; };
const NIVEL_TXT = ['Bajo', 'Medio', 'Alto'];

export function riskHeatmap(risks) {
  const num = new Map(risks.map((r, i) => [r.id, i + 1]));
  const grid = h('div', { class: 'heat', role: 'group', 'aria-label': 'Mapa de calor de riesgos: probabilidad por impacto' },
    h('div', { class: 'axis' }, ''), ...PROB.map((p) => h('div', { class: 'axis' }, 'Probabilidad ' + p)),
    ...IMP.flatMap((imp) => [h('div', { class: 'axis' }, 'Impacto ' + imp),
      ...PROB.map((p) => {
        const lvl = nivelRiesgo(p, imp);
        const here = risks.filter((r) => r.probabilidad === p && r.impacto === imp && r.estado !== 'cerrado');
        return h('div', { class: ['cell', 's' + lvl], title: `${NIVEL_TXT[lvl]}: ${here.length} riesgo(s)` },
          h('div', { class: 'muted' }, NIVEL_TXT[lvl]), here.map((r) => h('span', { class: 'dot', title: r.nombre }, num.get(r.id))));
      })]));
  const lista = h('ol', { class: 'heat-list', style: { columns: '2 260px', paddingLeft: '1.4rem', margin: '.6rem 0 0' } },
    risks.map((r) => h('li', { value: num.get(r.id) }, r.nombre, r.estado !== 'abierto' ? h('span', { class: 'muted' }, ` (${r.estado})`) : null)));
  return h('div', {}, grid, lista);
}
