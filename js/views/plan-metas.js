// Metas > "Plan de metas sugerido" (solo admin): metas del equipo por semana, reparto entre Recepción 1 y 2 (Camila y Mateo), vista previa con editor
// de reparto, "Aplicar a Recepción 1 y 2" (idempotente: reemplaza solo las metas de origen "sugerido") y propuesta semanal de contactos.
// Comercial queda fuera. El equipo y el dueño no ven nada de esto.
import { h } from '../ui/dom.js';
import { card, badge } from '../ui/table.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { conservarVista } from '../ui/vista.js';
import { fmtDay, weekStart, dow } from '../lib/dates.js';
import { SEMANAS_PLAN, METRICAS_PLAN, METRICAS_REPARTIBLES, PLAN_EQUIPO, ETIQUETA_METRICA, repartirDos, editarReparto, totalesPlan, filasParaAplicar } from '../lib/metas-plan.js';
import { personasRecepcion } from '../lib/asignacion.js';
import { construirCola, metaContactosSugerida } from '../lib/cola.js';
import { armarFilasSocios } from '../lib/socios.js';
import { horarioDelDia, configHoja } from '../lib/hoja.js';
import { loadRef } from './formularios.js';
import { ayudaItem } from './_common.js';

export default async function vistaPlanMetas(app) {
  const hoy = app.hoy();
  const [guardadas, metasPersona] = await Promise.all([app.db.list('team_weekly_goals'), app.db.list('staff_goals')]);
  const gente = personasRecepcion(app.perfiles).slice(0, 2);
  const [p1, p2] = gente;
  const nombre = (p) => (p ? p.full_name.replace(' (demo)', '') : '—');
  const equipo = {};
  for (const m of METRICAS_PLAN) equipo[m] = SEMANAS_PLAN.map((s, i) => { const f = guardadas.find((x) => x.metrica === m && x.semana_inicio === s); return f ? Number(f.valor) : PLAN_EQUIPO[m][i]; });
  const reparto = { R1: {}, R2: {} };
  const repartirMetrica = (m) => { const r = repartirDos(equipo[m]); reparto.R1[m] = r.a; reparto.R2[m] = r.b; };
  METRICAS_REPARTIBLES.forEach(repartirMetrica);
  const sugeridasVigentes = metasPersona.filter((g) => g.origen === 'sugerido').length;
  const manuales = metasPersona.filter((g) => g.origen !== 'sugerido').length;
  const root = h('div', { id: 'plan-metas' });
  let sucioEquipo = false;

  const num = (valor, onInput, etiqueta) => h('input', { type: 'number', min: 0, step: 1, value: valor, class: 'in-num', 'aria-label': etiqueta, onchange: (e) => onInput(Math.max(0, Math.round(Number(e.target.value) || 0))) });
  function pintar() { conservarVista(root, () => root.replaceChildren(...bloques())); }

  function bloques() {
    const t = (m) => totalesPlan(equipo[m]);
    const ayuda = ayudaItem('Las metas del equipo salen del informe (metas por ola y semanas del plan); el reparto entre Recepción 1 y 2 es mitad y mitad, alternando el sobrante.', '1.3');
    const tr = (m, who) => totalesPlan(reparto[who][m]);
    const resumen = card('Metas generales y por persona', h('p', { class: 'muted' }, 'Piloto: primeras semanas del plan. Total: todo el plan. Son metas de trabajo y se corrigen con la medición real.'),
      h('div', { class: 'table-scroll' }, h('table', { class: 'table dense', id: 'tabla-totales' }, h('thead', {}, h('tr', {}, ['Indicador', 'Equipo: piloto', 'Equipo: total', `${nombre(p1)}: piloto`, `${nombre(p1)}: total`, `${nombre(p2)}: piloto`, `${nombre(p2)}: total`].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, ['consultas', 'visitas', 'cierres'].map((m) => h('tr', { 'data-metrica': m }, h('th', { scope: 'row' }, ETIQUETA_METRICA[m]), h('td', {}, String(t(m).piloto)), h('td', {}, String(t(m).total)), h('td', {}, String(tr(m, 'R1').piloto)), h('td', {}, String(tr(m, 'R1').total)), h('td', {}, String(tr(m, 'R2').piloto)), h('td', {}, String(tr(m, 'R2').total))))))));
    const semanas = SEMANAS_PLAN.map((s) => h('th', { scope: 'col' }, 'Sem. ' + fmtDay(s)));
    const filas = [];
    for (const m of METRICAS_PLAN) {
      filas.push(h('tr', { class: 'fila-metrica' }, h('th', { scope: 'rowgroup', colspan: SEMANAS_PLAN.length + 2 }, ETIQUETA_METRICA[m])));
      filas.push(h('tr', { 'data-fila': m + '-equipo' }, h('th', { scope: 'row' }, 'Equipo'), ...equipo[m].map((v, i) => h('td', {}, num(v, (n) => { equipo[m][i] = n; sucioEquipo = true; if (METRICAS_REPARTIBLES.includes(m)) repartirMetrica(m); pintar(); }, `${ETIQUETA_METRICA[m]} equipo, semana ${fmtDay(SEMANAS_PLAN[i])}`))), h('td', {}, h('strong', {}, String(totalesPlan(equipo[m]).total)))));
      if (METRICAS_REPARTIBLES.includes(m)) for (const [who, p] of [['R1', p1], ['R2', p2]]) {
        filas.push(h('tr', { 'data-fila': m + '-' + who }, h('th', { scope: 'row' }, nombre(p)), ...reparto[who][m].map((v, i) => h('td', {}, who === 'R1'
          ? num(v, (n) => { const [a, b] = editarReparto(equipo[m][i], n); reparto.R1[m][i] = a; reparto.R2[m][i] = b; pintar(); }, `${ETIQUETA_METRICA[m]} ${nombre(p)}, semana ${fmtDay(SEMANAS_PLAN[i])}`)
          : h('span', { 'aria-label': `${ETIQUETA_METRICA[m]} ${nombre(p)}, semana ${fmtDay(SEMANAS_PLAN[i])}` }, String(v)))), h('td', {}, String(totalesPlan(reparto[who][m]).total))));
      }
    }
    const preview = card('Vista previa por persona y semana', h('p', { class: 'muted' }, `El reparto es mitad y mitad; si el valor es impar, el sobrante se alterna entre ${nombre(p1)} y ${nombre(p2)} (por indicador). Si cambias el valor de ${nombre(p1)}, el de ${nombre(p2)} se ajusta para mantener el total del equipo.`),
      h('div', { class: 'table-scroll', 'data-fk': 'plan-metas-tabla' }, h('table', { class: 'table dense', id: 'tabla-plan-metas' }, h('thead', {}, h('tr', {}, h('th', {}, ''), ...semanas, h('th', {}, 'Total'))), h('tbody', {}, filas))),
      h('div', { class: 'btn-row', style: { marginTop: '.6rem' } },
        h('button', { type: 'button', class: 'btn', id: 'plan-restablecer', onclick: () => { for (const m of METRICAS_PLAN) equipo[m] = PLAN_EQUIPO[m].slice(); METRICAS_REPARTIBLES.forEach(repartirMetrica); sucioEquipo = false; pintar(); } }, 'Restablecer los valores del informe'),
        h('button', { type: 'button', class: 'btn', id: 'plan-guardar-equipo', onclick: guardarEquipo }, 'Guardar metas del equipo'),
        h('button', { type: 'button', class: 'btn btn-primary', id: 'plan-aplicar', disabled: !p1 || !p2, title: !p1 || !p2 ? 'Faltan dos personas de Recepción activas' : '', onclick: aplicar }, 'Aplicar a Recepción 1 y 2')),
      h('p', { class: 'muted', id: 'plan-estado' }, sugeridasVigentes ? `Ya hay ${sugeridasVigentes} meta(s) sugeridas aplicadas${manuales ? ` y ${manuales} manual(es) que no se tocan` : ''}. Aplicar de nuevo las reemplaza.` : 'Todavía no se aplicó: las metas por persona no se crean solas.'));
    return [ayuda, resumen, preview, bloqueContactos()];
  }
  async function guardarEquipo() {
    try {
      for (const m of METRICAS_PLAN) for (let i = 0; i < SEMANAS_PLAN.length; i++) await app.db.upsert('team_weekly_goals', { semana_inicio: SEMANAS_PLAN[i], metrica: m, valor: equipo[m][i] }, ['semana_inicio', 'metrica']);
      sucioEquipo = false; toast('Guardado ✔ · metas del equipo (la línea punteada del panel las usa).');
    } catch (e) { toast(friendlyError(e), 'error'); }
  }
  async function aplicar() {
    if (!(await confirmDialog({ title: 'Aplicar a Recepción 1 y 2', message: `Se crean las metas semanales de ${nombre(p1)} y ${nombre(p2)} (consultas, visitas, inscripciones y contactos). Reemplaza solo las metas que dicen "sugerido"; las manuales no se tocan. ¿Aplicar?`, confirmLabel: 'Sí, aplicar' }))) return;
    try {
      if (sucioEquipo) await guardarEquipo();
      const filas = filasParaAplicar({ [p1.id]: Object.fromEntries(METRICAS_REPARTIBLES.map((m) => [m, reparto.R1[m]])), [p2.id]: Object.fromEntries(METRICAS_REPARTIBLES.map((m) => [m, reparto.R2[m]])) });
      const r = await app.db.rpc('aplicar_plan_metas', { p_filas: filas });
      toast(`Guardado ✔ · ${r.creadas} metas semanales creadas${r.reemplazadas ? ` (${r.reemplazadas} sugeridas anteriores reemplazadas)` : ''}.`);
      app.route();
    } catch (e) { toast(friendlyError(e), 'error'); }
  }

  // ---- meta de contactos de la semana: la propone la cola cada lunes; el admin la acepta o edita
  const slot = h('div', { id: 'contactos-propuesta' });
  function bloqueContactos() { return card('Contactos: propuesta de la semana', h('p', { class: 'muted' }, 'Cada lunes la herramienta propone la meta de contactos según el tamaño de la cola y el tope diario del equipo.'), slot); }
  (async () => {
    try {
      const ref = await loadRef(); const datos = await app.db.rpc('datos_cola', { p_hoy: hoy });
      const filasSocios = armarFilasSocios(ref.members, ref.membresias, [], hoy, Number(app.params.dias_por_vencer ?? 10));
      const cola = construirCola({ hoy, params: app.params, catalogo: ref.catalogs, filasSocios, prospectos: datos.prospectos, pases: datos.pases, leads: datos.leads, resultados: datos.resultados, reservas: datos.reservas, noContactar: datos.no_contactar, cierres: datos.cierres || [], uid: app.user.id });
      const libres = cola.filter((i) => !i.reserva && !i.bloqueo && !i.esperaAprobacion).length;
      const lunes = weekStart(hoy), cfg = configHoja(app.params);
      const diasAtencion = Array.from({ length: 7 }, (_, k) => new Date(Date.parse(lunes + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10)).filter((d) => !horarioDelDia(cfg, d)?.cerrado).length;
      const sug = metaContactosSugerida({ colaLibre: libres, tope: Number(app.params.tope_diario_persona ?? 20) * 2, diasAtencion });   // el tope es por persona: lo que caben las dos personas de Recepción
      const [a, b] = editarReparto(sug, Math.ceil(sug / 2));
      const edit1 = num(a, () => {}, `Contactos ${nombre(p1)} esta semana`), edit2 = num(b, () => {}, `Contactos ${nombre(p2)} esta semana`);
      slot.replaceChildren(h('p', { id: 'contactos-sug' }, h('strong', {}, `Cola libre: ${libres} · tope diario ${app.params.tope_diario_persona ?? 20} por persona · propuesta de la semana del ${fmtDay(lunes)}: ${sug} contactos.`)),
        h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', {}, nombre(p1)), edit1), h('div', { class: 'field' }, h('label', {}, nombre(p2)), edit2),
          h('div', { class: 'field' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-primary', id: 'contactos-aceptar', disabled: !p1 || !p2, onclick: async () => {
            try { for (const [p, v] of [[p1, Number(edit1.value)], [p2, Number(edit2.value)]]) await app.db.insert('staff_goals', { trabajador_id: p.id, metrica: 'contactos', periodo: 'semana', valor: v, vigente_desde: lunes, vigente_hasta: new Date(Date.parse(lunes + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10), origen: 'manual', notas: 'Propuesta de la cola aceptada' }); toast('Guardado ✔ · meta de contactos de la semana.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); }
          } }, 'Aceptar propuesta'))));
    } catch (e) { slot.replaceChildren(h('p', { class: 'muted' }, 'No se pudo calcular la propuesta: ' + friendlyError(e))); }
  })();

  root.replaceChildren(...bloques());
  return root;
}
