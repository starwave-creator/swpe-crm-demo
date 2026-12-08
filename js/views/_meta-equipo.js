// Pestaña "Mi meta" de Mis pendientes (ronda 8): la tarjeta "Mi meta de esta semana", la misma de las rondas 5 a 7 (ahora vive aquí y no en Mi día).
import { h } from '../ui/dom.js';
import { card } from '../ui/table.js';
import { fmtDate } from '../lib/dates.js';
import { NOTA_POR_REVISAR } from '../lib/mi-meta.js';

export function tarjetaMiMeta(miMeta) {
  return card('Mi meta de esta semana', h('p', { class: 'muted mi-meta-intro' }, `Del ${fmtDate(miMeta.semana)} al ${fmtDate(miMeta.hasta)}. Es solo tu meta y tu avance: no se compara con nadie.`),
    miMeta.sinMeta ? h('p', { id: 'mi-meta-vacia', class: 'muted' }, 'Todavía no tienes meta para esta semana. El administrador la pone.') : h('div', { class: 'mi-meta', id: 'mi-meta', role: 'list' }, miMeta.filas.map((f) => h('div', { class: 'mi-meta-fila', role: 'listitem', 'data-mi-meta': f.metrica },
      h('div', { class: 'mi-meta-nombre' }, h('strong', {}, f.label), h('p', { class: 'mi-meta-linea', 'data-linea-meta': f.metrica }, f.linea)),
      h('div', { class: 'mi-meta-numeros', 'data-numeros-meta': f.metrica }, h('strong', {}, `${f.logrado} de ${f.meta}`), f.porRevisar ? h('span', { class: 'muted' }, ` (+${f.porRevisar} por revisar)`) : null),
      h('div', { class: 'bar mi-meta-barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': f.meta, 'aria-valuenow': f.logrado, 'aria-label': `${f.label}: ${f.logrado} de ${f.meta}` }, h('span', { style: { width: Math.min(100, f.meta ? (100 * (f.logrado + f.porRevisar)) / f.meta : 0) + '%' } }))))),
    miMeta.sinMeta ? null : h('p', { class: 'muted mi-meta-nota', id: 'mi-meta-nota' }, h('strong', {}, 'Por revisar'), NOTA_POR_REVISAR.replace(/^Por revisar/, '')));
}
