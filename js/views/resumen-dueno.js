// Resumen del dueño: una sola pantalla de solo lectura. Arriba, el resumen en DINERO (ventas registradas, sin gráficos); debajo, socios, decisiones, puertas, riesgos y el tablero con datos aprobados.
// Ronda 8: el dueño NO tiene la cola de contactos (ni menú, ni ruta, ni datos) y todo lo que lee está escrito para un dueño: describe lo que pasa, sin instrucciones de ajuste.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge, semBadge } from '../ui/table.js';
import { fmtDayLong, fmtDate, diffDays } from '../lib/dates.js';
import { cargarDatosTablero, construirAlertas, tablero } from './tablero.js';
import { codigoLink, puedeVerInforme } from './_common.js';
import { contarEstados, nombreCompleto } from '../lib/socios.js';
import { cargarResumenDinero, tarjetaResumenDinero } from './_resumen-dinero.js';

export default async function resumenDueno(app) {
  const [D, dinero] = await Promise.all([cargarDatosTablero(app), cargarResumenDinero(app)]);
  const hoy = app.hoy();
  const alertas = construirAlertas(app, D, 0).filter((a) => a.id !== 'pendientes');
  const dias = (f) => { const n = diffDays(hoy, f); return n < 0 ? `venció hace ${-n} día${-n > 1 ? 's' : ''}: se aplica la regla por defecto` : n === 0 ? 'vence hoy' : `faltan ${n} día${n > 1 ? 's' : ''}`; };
  const decs = D.decisions.filter((d) => d.estado !== 'resuelta').sort((a, b) => (a.fecha_limite < b.fecha_limite ? -1 : 1)).slice(0, 5);
  const puertas = D.gates.filter((g) => g.fecha >= hoy).slice(0, 2);
  const riesgos = D.risks.filter((r) => r.estado === 'abierto' && r.probabilidad === 'alta' && r.impacto !== 'bajo').slice(0, 5);
  const cE = contarEstados(D.filasSocios), activos = cE.vigente + cE.por_vencer;
  const porVencer = D.filasSocios.filter((f) => f.est.clave === 'por_vencer').sort((a, b) => (a.est.fin < b.est.fin ? -1 : 1));
  const refInforme = (ref) => (puedeVerInforme() ? codigoLink(ref, '(ver en el informe)') : null);   // el dueño solo ve el enlace si el informe está en su menú
  // aviso informativo de socios por vencer: cuántos, quiénes y cuándo vencen (no es una tarea del dueño); su botón abre Socios ya filtrado y resaltado
  const avisoPorVencer = porVencer.length ? h('div', { class: 'alert alert-info', role: 'status', id: 'aviso-por-vencer' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '●'),
    h('div', {}, h('h3', {}, `${porVencer.length} socio${porVencer.length === 1 ? '' : 's'} por vencer`),
      h('p', {}, `La membresía de ${porVencer.length === 1 ? 'este socio vence' : 'estos socios vence'} en los próximos ${Number(app.params.dias_por_vencer ?? 10)} días:`),
      h('ul', { class: 'por-vencer-lista' }, porVencer.slice(0, 6).map((f) => h('li', { 'data-por-vencer': f.socio.id }, h('strong', {}, nombreCompleto(f.socio).replace(' (demo)', '')), ` · ${f.est.dias === 0 ? 'vence hoy' : 'vence el ' + fmtDate(f.est.fin)}`)), porVencer.length > 6 ? h('li', { class: 'muted' }, `y ${porVencer.length - 6} más`) : null),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn', href: '#/socios?filtro=por_vencer&foco=1', 'data-ver-por-vencer': '' }, 'Ver los socios por vencer')))) : null;
  return h('div', {},
    pageHeader('Resumen del dueño', { subtitle: fmtDayLong(hoy), help: 'Esta pantalla es solo de lectura. Arriba ves el dinero: lo que el equipo registró como ventas (aprobadas y pendientes de aprobación, por separado), lo que falta para la meta, los socios nuevos y las renovaciones, y el dinero por cobrar. Más abajo, los socios, las decisiones y puertas, los riesgos y los gráficos, que usan solo datos que el administrador ya aprobó.' }),
    tarjetaResumenDinero(dinero),
    avisoPorVencer,
    h('div', { class: 'grid grid-3' },
      card('Socios', h('div', { class: 'stat-row' }, h('span', {}, 'Socios activos'), h('strong', { id: 'socios-activos' }, activos)), h('div', { class: 'stat-row' }, h('span', {}, 'Por vencer (vencen pronto)'), h('strong', { id: 'socios-por-vencer' }, porVencer.length)), h('a', { class: 'btn btn-sm', href: '#/socios' }, 'Ver socios')),
      card('Decisiones por vencer', decs.length ? h('ul', { class: 'checklist' }, decs.map((d) => h('li', {}, h('div', {}, h('strong', {}, d.titulo), ' ', refInforme(d.informe_ref), h('div', { class: ['countdown', diffDays(hoy, d.fecha_limite) < 0 ? 'trend-down' : ''] }, fmtDate(d.fecha_limite), ' · ', dias(d.fecha_limite)), d.regla_defecto && h('div', { class: 'muted' }, 'Si no se decide: ', d.regla_defecto))))) : h('p', { class: 'muted' }, 'No hay decisiones pendientes.'), h('a', { class: 'btn btn-sm', href: '#/puertas?tab=decisiones' }, 'Ver las decisiones')),
      card('Próximas puertas', puertas.length ? puertas.map((g) => h('div', { class: 'stat-row' }, h('span', {}, `Puerta ${g.numero}: ${g.nombre}`), h('span', {}, fmtDate(g.fecha), ' ', g.semaforo ? semBadge(g.semaforo) : badge('Sin decidir', 'neutral')))) : h('p', { class: 'muted' }, 'No quedan puertas por delante.'), h('a', { class: 'btn btn-sm', href: '#/puertas' }, 'Ver puertas y decisiones'))),
    h('div', { class: 'grid grid-2' }, card('Riesgos abiertos principales', riesgos.length ? h('ul', { class: 'checklist' }, riesgos.map((r) => h('li', {}, h('div', {}, h('strong', {}, r.nombre), h('div', { class: 'muted' }, 'Plan B: ' + r.plan_b))))) : h('p', { class: 'muted' }, 'Sin riesgos altos abiertos.'), h('a', { class: 'btn btn-sm', href: '#/riesgos' }, 'Ver todos los riesgos'))),
    tablero(app, D, { alertas }));
}
