// Ronda 11: inscripción por grupo (precio por grupo de Campaña de grupo). Solo vale si las personas se inscriben JUNTAS, en el mismo registro:
// el formulario abre un bloque por persona y las vincula con un mismo grupo_id; se guardan todas en una sola operación (la base revisa el precio por persona al terminar).
import { app } from '../app.js';
import { h } from '../ui/dom.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { socioPicker } from '../ui/socio-picker.js';
import { fmtSoles } from '../lib/money.js';
import { fmtDate } from '../lib/dates.js';
import { opcionesDePlan } from '../lib/ofertas.js';
import { finDePlan, MEDIOS_PAGO, AYUDA_OTRO_MEDIO } from '../lib/socios.js';
import { precioGrupo, validarGrupo, avisoEdadMinima } from '../lib/reglas-venta.js';
import { loadRef } from './formularios.js';
import { abrirAltaSocio } from './_socios-forms.js';

const uuid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'g-' + Date.now() + '-' + Math.random().toString(16).slice(2));

export async function abrirInscripcionGrupo({ ref, onDone } = {}) {
  ref = ref || (await loadRef());
  const hoy = app.hoy(), esAdmin = app.isAdmin();
  const planesPara = (inicio) => opcionesDePlan(ref.offers, ref.offer_plans, hoy, inicio).filter((p) => ref.planById.get(p.value)?.es_grupo).map((p) => ({ ...p, group: p.grupo }));
  const planes = planesPara(hoy);
  if (!planes.length) { toast('Hoy no hay un plan por grupo disponible. Cuando empiece Campaña de grupo aparecerá aquí.', 'error'); return null; }
  // Ronda 12: la lista de planes por grupo depende de la fecha de inicio; si el plan elegido ya no vale, se limpia la selección y se avisa.
  const refrescar = (c) => {
    const elegido = c.get('plan_id'), opts = planesPara(c.get('fecha_inicio') || hoy);
    c.setOptions('plan_id', opts, false);
    if (elegido && opts.some((p) => p.value === elegido)) c.set('plan_id', elegido);
    else { c.set('plan_id', ''); c.set('aviso_grupo', elegido ? '⚠ Esa oferta no vale para la fecha de inicio elegida.' : ''); }
    textoPrecio(c);
  };
  // Aviso suave de edad por persona (menor de la edad mínima del negocio): no bloquea
  const avisoPersonas = (c) => { const n = Number(c.get('personas') || 2), partes = []; for (let i = 1; i <= n; i++) { const a = avisoEdadMinima(ref.memberById.get(c.get('socio_' + i))?.fecha_nacimiento, hoy, app.params); if (a) partes.push(`⚠ Persona ${i}: ${a}.`); } c.set('aviso_edad_grupo', partes.join(' ')); };
  const textoPrecio = (c) => {
    avisoPersonas(c);
    const plan = ref.planById.get(c.get('plan_id')), n = Number(c.get('personas') || 2), p = plan ? precioGrupo(plan, n) : null;
    c.set('resumen_grupo', plan ? `Con ${n} personas cada una paga ${fmtSoles(p)} (${fmtSoles(p * n)} en total por el grupo). Vence el ${fmtDate(finDePlan(c.get('fecha_inicio') || hoy, plan))}.` : 'Elige el plan para ver el precio por persona.');
    c.show('socio_3', n === 3);
  };
  const picker = (n) => ({ name: 'socio_' + n, label: `Persona ${n}`, type: 'custom', required: n <= 2, full: true,
    build: (c) => socioPicker({ app, socios: ref.members.filter((m) => m.estado !== 'rechazado'), value: c.value, onChange: () => avisoPersonas(c), onAlta: (cb, pre) => abrirAltaSocio({ ref, prefill: pre, onDone: (m) => { ref.members.push(m); ref.memberById.set(m.id, m); cb(m); } }) }) });
  return openForm({
    title: 'Inscripción por grupo', size: 'lg',
    intro: 'El precio por grupo vale solo si las personas se inscriben juntas, aquí mismo, en el mismo registro (2 o 3 personas). Elige a cada una; el precio por persona sale de la tabla del plan.',
    fields: [
      { name: 'plan_id', label: 'Plan por grupo', type: 'select', required: true, options: planes, full: true, default: planes[0].value, onChange: (_, c) => textoPrecio(c) },
      { name: 'personas', label: 'Cuántas personas se inscriben juntas', type: 'select', required: true, default: '2', options: [{ value: '2', label: '2 personas' }, { value: '3', label: '3 personas' }], onChange: (_, c) => textoPrecio(c) },
      picker(1), picker(2), picker(3),
      { name: 'resumen_grupo', label: 'Precio', type: 'custom', full: true, build: () => { const el = h('p', { class: 'desglose-cobro', 'data-resumen-grupo': '', 'aria-live': 'polite' }, ''); return { el, get: () => el.textContent, set: (v) => { el.textContent = v || ''; } }; } },
      { name: 'fecha_inicio', label: 'Fecha de inicio', type: 'date', required: true, default: hoy, onChange: (_, c) => refrescar(c) },
      { name: 'aviso_grupo', label: 'Aviso', type: 'custom', full: true, build: () => { const el = h('p', { class: 'aviso-venta', 'data-aviso-grupo': '', 'aria-live': 'polite' }, ''); return { el, get: () => el.textContent, set: (v) => { el.textContent = v || ''; } }; } },
      { name: 'aviso_edad_grupo', label: 'Edad', type: 'custom', full: true, build: () => { const el = h('p', { class: 'aviso-venta', 'data-aviso-edad-grupo': '', 'aria-live': 'polite' }, ''); return { el, get: () => el.textContent, set: (v) => { el.textContent = v || ''; } }; } },
      { name: 'medio_pago', label: 'Medio de pago', type: 'select', required: true, default: 'efectivo', options: Object.entries(MEDIOS_PAGO).map(([value, label]) => ({ value, label })), help: ' ', onChange: (v, c) => c.setHelp('medio_pago', v === 'otro' ? AYUDA_OTRO_MEDIO : '') },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
    ],
    afterBuild: (f) => textoPrecio(f.ctx),
    submitLabel: 'Guardar',
    onSubmit: async (v) => {
      const plan = ref.planById.get(v.plan_id), n = Number(v.personas || 2);
      const ids = [v.socio_1, v.socio_2, n === 3 ? v.socio_3 : null].filter(Boolean);
      if (!plan) throw new Error('Elige el plan por grupo.');
      if (ids.length !== n) throw new Error(`Elige a las ${n} personas del grupo.`);
      const grupo = uuid(), precio = precioGrupo(plan, n), estado = esAdmin ? 'aprobado' : 'pendiente';
      const filas = ids.map((id) => ({ member_id: id, offer_id: plan.offer_id, plan_id: plan.id, tipo: 'inscripcion_nueva', fecha_inicio: v.fecha_inicio, fecha_fin: finDePlan(v.fecha_inicio, plan), precio_plan: precio, monto_cobrado: precio,
        matricula_cobrada: 0, medio_pago: v.medio_pago, pago_en_cuotas: false, fecha_pago: hoy, grupo_id: grupo, notas: v.notas || null, estado }));
      const msg = validarGrupo({ plan, filas }); if (msg) throw new Error(msg);
      await app.db.insert('memberships', filas);   // todas juntas, en una sola operación
      toast(esAdmin ? `Guardado ✔ · ${n} inscripciones del grupo.` : `Guardado ✔ · el administrador revisará las ${n} inscripciones del grupo.`);
      onDone && onDone();
    },
  });
}
