// Informe semanal para el dueño: una hoja imprimible con datos aprobados. Es lo que se usa en la reunión del lunes (1.2).
import { h } from '../ui/dom.js';
import { pageHeader, semBadge, badge } from '../ui/table.js';
import { semaforo, semaforoVideos, pct, fmtPct, embudo, sum } from '../lib/calc.js';
import * as M from '../lib/metrics.js';
import { ventanaOla } from '../lib/olas.js';
import { fmtSoles, fmtInt } from '../lib/money.js';
import { fmtDate, fmtDay, addDays, weekStart, weeksBetween, diffDays, inRange } from '../lib/dates.js';
import { cargarDatosTablero } from './tablero.js';
import { nombreNegocio } from '../lib/parametros-negocio.js';

const AGENDA = ['Tres números (5 min): consultas, visitas e inscripciones de la semana pasada frente a la meta.', 'Semáforo (5 min): qué frente está en verde, amarillo o rojo.', 'Pendientes (10 min): cada colaborador dice qué entregó y qué le falta.', 'Una decisión (5 min): la que está vencida o por vencer, con su fecha.', 'Cierre (5 min): qué se hace esta semana, quedando escrito en la hoja.'];
export default async function informe(app, q) {
  const D = await cargarDatosTablero(app);
  const P = app.params, hoy = app.hoy();
  const um = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const inicio = P.fecha_inicio_plan || '2026-01-01';
  const porDefecto = addDays(weekStart(hoy), -7) >= weekStart(inicio) ? addDays(weekStart(hoy), -7) : weekStart(hoy);
  const sem = q.semana || porDefecto, fin = addDays(sem, 6);
  const ola = D.waves.find((w) => inRange(addDays(sem, 2), w.fecha_inicio, w.fecha_fin)) || D.waves.find((w) => inRange(fin, w.fecha_inicio, w.fecha_fin)) || D.waves[0] || { id: 'sin-ola', nombre: '(sin ola definida)', fecha_inicio: inicio, fecha_fin: fin, meta_consultas: null, meta_visitas: null, meta_inscripciones: null, meta_consultas_semana: null };
  const t = M.totales(D.k, sem, fin), tOla = M.totales(D.k, ventanaOla(D.waves, ola).desde, fin < ola.fecha_fin ? fin : ola.fecha_fin), tPlan = M.totales(D.k, inicio, fin);
  const hay = D.k.length > 0;
  const fila = (nombre, real, meta, nota, s) => h('tr', {}, h('td', {}, nombre), h('td', { class: 'num' }, fmtInt(real)), h('td', { class: 'num' }, meta == null ? '—' : fmtInt(meta)), h('td', {}, nota || ''), h('td', {}, hay || s === 'x' ? semBadge(s === 'x' ? null : s, meta == null ? 'Sin meta definida' : undefined) : badge('Sin datos', 'neutral')));
  const sm = (v, m) => (m == null ? null : semaforo(v, m, um));
  const e = embudo(tOla);
  const cajaSem = M.cajaTotales(D.cash, sem, fin), cajaTot = M.cajaTotales(D.cash, inicio, fin);
  const msHasta = D.msApr.filter((s) => (s.fecha_pago || s.fecha_inicio) <= fin);
  const ingresoReal = sum(msHasta, (s) => s.monto_cobrado), ingresoMatricula = sum(msHasta, (s) => s.matricula_cobrada || 0);
  const decs = D.decisions.filter((d) => d.estado !== 'resuelta' && d.fecha_limite <= addDays(fin, 7)).sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : 1));
  const prox = D.tasks.filter((x) => x.estado !== 'hecho' && x.fecha_limite && x.fecha_limite <= addDays(fin, 7)).sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : 1));
  const riesgos = D.risks.filter((r) => r.estado === 'abierto' && (r.probabilidad === 'alta' || r.impacto === 'alto')).slice(0, 5);
  const puertas = D.gates.filter((g) => g.fecha > fin && g.fecha <= addDays(fin, 8));
  const semanas = weeksBetween(inicio, hoy).reverse();
  return h('div', {},
    pageHeader('Informe semanal', { actions: [h('button', { type: 'button', class: 'btn btn-primary', onclick: () => window.print() }, 'Imprimir (una hoja)')],
      help: 'Se arma solo con datos aprobados. Elige la semana (por defecto, la última completa) e imprímelo para la reunión del lunes. Si falta una meta o un dato, lo dice en vez de inventarlo.' }),
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'iw' }, 'Semana'), h('select', { id: 'iw', onchange: (ev) => { location.hash = '#/semanal?semana=' + ev.target.value; } }, semanas.map((w) => h('option', { value: w, selected: w === sem }, `${fmtDay(w)} al ${fmtDay(addDays(w, 6))}`))))),
    h('article', { class: 'report' },
      h('h1', {}, `${nombreNegocio(P)} · Informe semanal`), h('p', { class: 'muted' }, `Semana del ${fmtDate(sem)} al ${fmtDate(fin)} · Ola: ${ola.nombre} · Hoy: ${fmtDate(hoy)}`),
      h('h2', {}, '1. Metas contra lo real'),
      h('table', { class: 'table dense' }, h('thead', {}, h('tr', {}, ['Indicador', 'Real', 'Meta', 'Referencia', 'Semáforo'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {},
          fila('Consultas (semana)', t.consultas, ola.meta_consultas_semana, 'Meta semanal de la ola', sm(t.consultas, ola.meta_consultas_semana)),
          fila('Consultas (ola, acumulado)', tOla.consultas, ola.meta_consultas, ola.nombre, sm(tOla.consultas, ola.meta_consultas)),
          fila('Visitas o pruebas (ola)', tOla.visitas, ola.meta_visitas, ola.nombre, sm(tOla.visitas, ola.meta_visitas)),
          fila('Inscripciones (ola)', tOla.inscripciones, ola.meta_inscripciones, ola.nombre, sm(tOla.inscripciones, ola.meta_inscripciones)),
          fila('Reactivaciones (semana)', t.reactivaciones, P.meta_reactivaciones, 'Meta por fijar', sm(t.reactivaciones, P.meta_reactivaciones) || 'x'),
          fila('Renovaciones (semana)', t.renovaciones, null, 'Sin meta en el informe', 'x'),
          fila('Referidos (semana)', t.referidos, P.meta_referidos, 'Meta por fijar', sm(t.referidos, P.meta_referidos) || 'x'),
          h('tr', {}, h('td', {}, 'Videos publicados (semana)'), h('td', { class: 'num' }, t.videos), h('td', { class: 'num' }, '—'), h('td', {}, 'Constancia'), h('td', {}, hay ? semBadge(semaforoVideos(t.videos)) : badge('Sin datos', 'neutral'))))),
      h('h2', {}, '2. Embudo de la ola'), h('p', {}, `${fmtInt(e.consultas)} consultas → ${fmtInt(e.visitas)} visitas (${e.consultaVisita == null ? 'sin datos' : fmtPct(e.consultaVisita, 1)}; supuesto ${P.embudo_cv_min ?? 25}% a ${P.embudo_cv_max ?? 35}%) → ${fmtInt(e.inscripciones)} inscripciones (${e.visitaInscripcion == null ? 'sin datos' : fmtPct(e.visitaInscripcion, 1)}; supuesto ${P.embudo_vi_min ?? 30}% a ${P.embudo_vi_max ?? 40}%).`),
      h('h2', {}, '3. Inscritos e ingreso'),
      h('p', {}, `Inscritos del plan hasta hoy: ${fmtInt(tPlan.inscripciones)} de ${P.meta_socios_base ?? 28} (meta base; prudente ${P.meta_socios_prudente ?? 13}, alto ${P.meta_socios_alto ?? 48}).`),
      h('p', {}, `Ingreso por ventas aprobadas: ${fmtSoles(ingresoReal)} (incluye ${fmtSoles(ingresoMatricula, 2)} de matrícula) de ${fmtSoles(P.ingreso_total_base)} esperados en el plan (supuesto). Caja de la semana: ingresos ${fmtSoles(cajaSem.ingresos, 2)}, egresos ${fmtSoles(cajaSem.egresos, 2)}, neto ${fmtSoles(cajaSem.neto, 2)}. Caja neta acumulada: ${fmtSoles(cajaTot.neto, 2)}.`),
      h('h2', {}, '4. Riesgos abiertos principales'), riesgos.length ? h('ul', {}, riesgos.map((r) => h('li', {}, h('strong', {}, r.nombre), ` (prob. ${r.probabilidad}, impacto ${r.impacto}). Plan B: ${r.plan_b}`))) : h('p', {}, 'Sin riesgos altos abiertos.'),
      h('h2', {}, '5. Decisiones por vencer'), decs.length ? h('ul', {}, decs.map((d) => h('li', {}, h('strong', {}, d.titulo), ` · ${fmtDate(d.fecha_limite)}${d.fecha_limite < hoy ? ' (vencida: se aplica la regla por defecto)' : ''}`, d.regla_defecto ? ` · Si no se decide: ${d.regla_defecto}` : ''))) : h('p', {}, 'No hay decisiones por vencer esta semana.'),
      h('h2', {}, '6. Qué se hace esta semana'), puertas.length ? h('p', {}, 'Puertas próximas: ' + puertas.map((g) => `Puerta ${g.numero} (${g.nombre}, ${fmtDay(g.fecha)})`).join('; ') + '.') : null,
      prox.length ? h('ul', {}, prox.slice(0, 14).map((x) => h('li', {}, `${x.codigo} · ${x.titulo} · vence ${fmtDay(x.fecha_limite)}${x.fecha_limite < hoy ? ' (vencida)' : ''}`)), prox.length > 14 && h('li', {}, `… y ${prox.length - 14} más (ver Plan de trabajo)`)) : h('p', {}, 'Sin tareas pendientes para la semana.'),
      h('h2', {}, 'Agenda de la reunión del lunes (30 minutos)'), h('ol', {}, AGENDA.map((a) => h('li', {}, a)))));
}
