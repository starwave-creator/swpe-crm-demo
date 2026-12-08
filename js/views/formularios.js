// Formularios cortos de las tablas operativas, con UN solo botón "Guardar".
// El equipo guarda y el registro queda PENDIENTE en la bandeja del administrador; el admin, cuando registra algo, lo deja aprobado.
// "Guardado ✔" solo aparece cuando el servidor confirmó. Si falla: "No se guardó" con "Reintentar", sin perder lo escrito.
// Un solo registro (REGISTROS) sirve a Mi día, Mis registros, el Resumen del día y la bandeja de pendientes.
import { app } from '../app.js';
import { h } from '../ui/dom.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { socioPicker } from '../ui/socio-picker.js';
import { loadTables } from '../data/index.js';
import { fmtDate, fmtTime, DOW, hhmm, addDays, weekStart, tsToISO } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { opcionesDePlan, montoDePlan, permiteDosCuotas, cobroDePlan, textoDesglose } from '../lib/ofertas.js';
import { minimoDosCuotas, textoMinimoDosCuotas, dosCuotasPermitidas } from '../lib/parametros-negocio.js';
import { canalesParaFormulario } from '../lib/canales.js';
import { finDePlan, clasificarMembresias, segundaCuotaPendiente, nombreCompleto, armarFilasSocios, TIPOS_MEMBRESIA, MEDIOS_PAGO, AYUDA_OTRO_MEDIO, SIN_DATO } from '../lib/socios.js';
import { celular9, celularBonito } from '../lib/celular.js';
import { consultasVisitasIndividuales } from '../lib/metrics.js';
import { cajaPases, avisoSocioPorCelular } from '../lib/visitantes.js';
import { opt, byId, trabajadores } from './_common.js';
import { configHoja, tomasDelDia } from '../lib/hoja.js';
import { comprimirFoto, validarFoto, rutaFotoEntregable } from '../lib/conteo.js';
import { abrirAltaSocio, abrirEdicionSocio } from './_socios-forms.js';
import { reglasDeVenta, socioCongelado, validarProspecto, avisoEdadMinima } from '../lib/reglas-venta.js';

const q_orden = { order: ['orden'] };
const TABLAS_REF = { channels: q_orden, class_types: q_orden, offers: q_orden, offer_plans: q_orden, tasks: { order: ['codigo'] }, deliverables: {}, class_blocks: {}, members: {}, prospects: {}, day_passes: {}, catalogs: q_orden };
/**
 * Lo que necesitan los formularios y varias pantallas. Sin argumentos trae todo (los formularios lo necesitan completo).
 * Una pantalla que solo usa unas pocas tablas pide solo esas: loadRef({ tablas: ['catalogs', 'members'], visitantes: false }). Las que no pide quedan como lista vacía.
 * (Las lecturas repetidas no salen otra vez: las comparte y las guarda data/cache.js.)
 */
export async function loadRef({ tablas = null, membresias: conMembresias = true, visitantes: conVisitantes = true } = {}) {
  // Rendimiento 2: las tablas (una sola petición por lote) y las dos funciones salen a la vez; antes las funciones esperaban a las tablas
  const [R, [membresias, visitantes]] = await Promise.all([loadTables(app.db, Object.fromEntries(Object.entries(TABLAS_REF).filter(([t]) => !tablas || tablas.includes(t)))),
    Promise.all([conMembresias ? app.db.rpc('membresias_publicas').catch(() => []) : [], conVisitantes ? app.db.rpc('visitantes').catch(() => []) : []])]);
  for (const t of Object.keys(TABLAS_REF)) if (!R[t]) R[t] = [];
  const filasSocios = armarFilasSocios(R.members, membresias, [], app.hoy(), Number(app.params.dias_por_vencer ?? 10));
  return { ...R, membresias, visitantes, filasSocios, offerById: byId(R.offers), planById: byId(R.offer_plans), typeById: byId(R.class_types), channelById: byId(R.channels), taskById: byId(R.tasks), blockById: byId(R.class_blocks), memberById: byId(R.members) };
}
// las tres tomas del conteo salen de Ajustes (hoja_toma_1, _2 y _3): por defecto las tomas configuradas
const horaOpts = (fecha) => { const cfg = configHoja(app.params); const del = tomasDelDia(cfg, fecha || hoy()); return (del.length ? del : cfg.tomas).map((t) => ({ value: t, label: fmtTime(t) })); };
// Canales archivados o fuera de su vigencia no se ofrecen; el canal que ya tiene el registro que se corrige sí se conserva (actual = canal_id).
const canalOpts = (ref, actual) => [...canalesParaFormulario(ref.channels, app.hoy(), actual).filter((c) => c.nombre !== SIN_DATO).map((c) => ({ value: c.id, label: c.nombre })), ...ref.channels.filter((c) => c.nombre === SIN_DATO).map((c) => ({ value: c.id, label: c.nombre }))];
const blockLabel = (b, ref) => `${b.dia ? DOW[b.dia] : 'Sin día'} ${b.hora_inicio ? fmtTime(hhmm(b.hora_inicio)) : ''} · ${ref.typeById.get(b.class_type_id)?.nombre || ''}`.trim();
const int = { type: 'number', min: 0, integer: true, step: 1 };
const hoy = () => app.hoy();
const nombreSocio = (ref, id) => { const m = ref.memberById.get(id); return m ? nombreCompleto(m) : 'socio'; };

/** Indicadores que se CALCULAN solos desde socios y membresías para una fecha (o una semana). El equipo no los escribe a mano. */
export function calculadoDelDia(ref, fecha, periodo = 'dia') {
  const fin = periodo === 'semana' ? addDays(fecha, 6) : fecha;
  const clase = clasificarMembresias(ref.membresias);
  const en = (d) => d >= fecha && d <= fin;
  const ms = ref.membresias.filter((m) => en(m.fecha_inicio));
  return {
    inscripciones: ms.filter((m) => clase.get(m.id) === 'inscripcion').length,
    reactivaciones: ms.filter((m) => clase.get(m.id) === 'reactivacion').length,
    referidos: ref.members.filter((s) => s.estado === 'aprobado' && s.recomendado_por && en(tsToISO(s.creado_en))).length,
    // Consultas y visitas con registro INDIVIDUAL (lo que tú anotaste en "Consulta o prospecto"): se cuentan solas. Aquí solo se anotan las anónimas.
    ...(() => { const ind = consultasVisitasIndividuales((ref.prospects || []).filter((p) => p.estado !== 'rechazado').map((p) => ({ ...p, estado: 'aprobado' }))).filter((r) => r.fecha >= fecha && r.fecha <= fin);
      return { consultas_individuales: ind.reduce((a, r) => a + r.consultas, 0), visitas_individuales: ind.reduce((a, r) => a + r.visitas, 0) }; })(),
    pases: cajaPases(ref.day_passes, fecha),
  };
}

export const REGISTROS = {
  headcount_counts: {
    label: 'Conteo por hora', ico: '#', help: 'Cuenta a las personas que hay en el negocio a las las tomas configuradas. Una vez por hora, durante 14 días. Elige la hora más cercana y anota solo cuántas personas hay.',
    fields: () => [
      { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: hoy(), onChange: (v, c) => c.setOptions('hora', horaOpts(v), true) },
      { name: 'hora', label: 'Hora del conteo', type: 'select', required: true, options: horaOpts(), help: 'Solo salen las tomas que caen dentro del horario de atención de ese día.' },
      { name: 'personas', label: 'Personas presentes', ...int, required: true, help: 'Cuenta a todos, incluidos los de la jaula de box.' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
    ],
    describe: (r) => `${fmtDate(r.fecha)} · ${fmtTime(hhmm(r.hora))} · ${r.personas} personas`,
  },
  kpi_entries: {
    label: 'Registro del día', ico: '▤', help: 'Anota SOLO lo que no tiene registro individual: las consultas y visitas anónimas (por ejemplo, alguien que preguntó en recepción y no dejó nombre). Las consultas y visitas con nombre se anotan en "Consulta o prospecto" y se cuentan solas: así nadie cuenta dos veces. Las inscripciones, reactivaciones y referidos también se calculan solos.',
    fields: (ref) => {
      const calc = calculadoDelDia(ref, hoy());
      const ro = (name, label, valor, tipo = 'number') => ({ name: 'calc_' + name, label: label + ' (calculado)', type: tipo, readonly: true, noSave: true, default: valor, help: 'Se calcula solo; no se escribe.' });
      const textoPases = (c) => `Pases de día: ${c.pases.n}, ${fmtSoles(c.pases.total, 2)}`;
      return [
        { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: hoy(), onChange: (_, c) => recalc(c) },
        { name: 'periodo', label: 'El registro es de', type: 'select', required: true, default: 'dia', options: [{ value: 'dia', label: 'Un día' }, { value: 'semana', label: 'Una semana (pon el lunes)' }], onChange: (_, c) => recalc(c) },
        { name: 'consultas_anonimas', label: 'Consultas sin registro individual (anónimas)', ...int, default: 0, help: 'Se SUMAN a las consultas que anotaste con nombre. Si la persona dejó su nombre, anótala en "Consulta o prospecto", no aquí.' },
        { name: 'visitas_anonimas', label: 'Visitas sin registro individual (anónimas)', ...int, default: 0, help: 'Personas que vinieron a conocer o a probar y no quedaron anotadas con nombre.' },
        ro('consultas_individuales', 'Consultas con registro individual', calc.consultas_individuales), ro('visitas_individuales', 'Visitas con registro individual', calc.visitas_individuales),
        ro('inscripciones', 'Inscripciones', calc.inscripciones), ro('reactivaciones', 'Reactivaciones', calc.reactivaciones), ro('referidos', 'Referidos', calc.referidos),
        ro('pases', 'Caja aparte', textoPases(calc), 'text'),
        { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
      ];
      function recalc(c) { const k = calculadoDelDia(ref, c.get('fecha') || hoy(), c.get('periodo') || 'dia'); ['inscripciones', 'reactivaciones', 'referidos', 'consultas_individuales', 'visitas_individuales'].forEach((n) => c.set('calc_' + n, k[n])); c.set('calc_pases', textoPases(k)); }
    },
    describe: (r) => `${fmtDate(r.fecha)}${r.periodo === 'semana' ? ' (semana)' : ''} · ${r.consultas_anonimas} consultas y ${r.visitas_anonimas} visitas sin registro individual`,
  },
  prospects: {
    label: 'Consulta o prospecto', ico: '☎', help: 'Cada vez que alguien consulta, anótalo. El primer mensaje de cada cliente ya viene escrito según el material que vio (por ejemplo "Hola, vi el volante"): léelo y elige en "Cómo llegó" el canal que coincide; si no lo sabes, elige "No sabe / no dijo". Si agendó una visita, pon la fecha. Cuando la persona venga al negocio (visita, clase de prueba o pase de prueba) edita el registro y marca "Vino al negocio": cuenta como UNA visita y entra a la cola de contactos con seguimiento a los días 3 y 7. Si después se inscribe, marca "Se inscribió" y escribe el plan que eligió.',
    fields: (ref, { existing } = {}) => [
      { name: 'fecha', label: 'Fecha de la consulta', type: 'date', required: true, default: hoy() },
      { name: 'sin_consultas', label: 'Hoy no hubo consultas', type: 'checkbox', full: true, help: 'Márcalo solo si ese día de verdad no preguntó nadie: así el día cuenta como lleno. No se puede marcar si ese día ya hay consultas anotadas.',
        onChange: (v, c) => { for (const n of CAMPOS_PROSPECTO) c.show(n, !v); if (!v) flujoProspecto(c); } },
      // 1) la consulta
      { name: 'nombre', label: 'Nombre', type: 'text', required: true, maxlength: 80 },
      { name: 'telefono', label: 'Celular (9 dígitos)', type: 'tel', required: true, maxlength: 20, help: 'Todo prospecto se registra con nombre y número.' }, { name: 'canal_id', label: 'Cómo llegó (opcional)', type: 'select', options: canalOpts(ref, existing?.canal_id), help: 'Mira el primer mensaje que escribió.' },
      { name: 'consulta', label: 'Qué preguntó', type: 'text', full: true, maxlength: 200 },
      { name: 'consentimiento_seguimiento', label: 'Acepta que le escribamos para darle seguimiento (consentimiento)', type: 'checkbox', full: true, help: 'Sin su consentimiento no entra a la cola de contactos. Es obligatorio si vino al negocio.' },
      // 2) visita agendada: solo mientras aún no vino
      { name: 'visita_agendada', label: 'Visita agendada para', type: 'date', help: 'Solo se muestra mientras la persona no haya venido. Si ya vino y había una fecha, queda guardada en el historial.' },
      // 3) vino al negocio: un solo concepto de visita
      { name: 'vino_a_probar', label: 'Vino al negocio (visita o prueba)', type: 'checkbox', full: true, help: 'Marca si ya vino al negocio: a una visita, a una clase de prueba o con el pase de prueba de 3 días. Cuenta como UNA visita aunque tenga varios días de prueba.', onChange: (v, c) => flujoProspecto(c) },
      { name: 'tipo_visita', label: 'Tipo de visita', type: 'select', onChange: (_, c) => flujoProspecto(c), options: [{ value: 'visita_sin_clase', label: 'Visita sin clase' }, { value: 'clase_prueba', label: 'Clase de prueba' }, { value: 'pase_prueba_3_dias', label: 'Pase de prueba de 3 días' }] },
      { name: 'trae_volante', label: 'Trae volante (el pase de prueba de 3 días solo se entrega con volante)', type: 'checkbox', full: true, onChange: (_, c) => flujoProspecto(c) },
      { name: 'volante_amigo', label: 'Se lo trajo un amigo', type: 'checkbox', full: true, onChange: (_, c) => flujoProspecto(c) },
      { name: 'volante_de', label: 'Quién se lo trajo', type: 'text', maxlength: 120, full: true },
      { name: 'fecha_prueba', label: 'Fecha de la prueba', type: 'date', default: hoy() },
      { name: 'clase_probada', label: 'Clase probada (opcional)', type: 'select', options: (ref.catalogs || []).filter((c) => c.tipo === 'clase_probada' && c.activo).map((c) => ({ value: c.etiqueta, label: c.etiqueta })) },
      // 4) se inscribió: aparece el plan
      { name: 'se_inscribio', label: 'Se inscribió', type: 'checkbox', full: true, help: 'Solo si ya vino al negocio. Si se inscribió directamente, regístralo en "Inscripción o pago".', onChange: (v, c) => flujoProspecto(c) },
      { name: 'plan', label: 'Plan que eligió', type: 'text', maxlength: 80, help: 'Obligatorio: escribe el plan que eligió (por ejemplo "3 meses").' },
      // 5) próximo contacto
      { name: 'proximo_contacto', label: 'Próximo contacto', type: 'date' }, { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
    ],
    validate: (v) => (v.sin_consultas ? null : validarProspecto({ ...v, importado: false, tipo_visita: v.vino_a_probar ? v.tipo_visita : null }, celular9) ? validarProspecto({ ...v, importado: false, tipo_visita: v.vino_a_probar ? v.tipo_visita : null }, celular9) : v.se_inscribio && !v.vino_a_probar ? 'No puedes marcar "Se inscribió" sin marcar antes "Vino al negocio". Si la persona se inscribió directamente, regístrala en "Inscripción o pago".'
      : v.se_inscribio && !String(v.plan || '').trim() ? 'Escribe el plan que eligió.'
      : v.vino_a_probar ? (!String(v.nombre || '').trim() ? 'Quien vino al negocio necesita nombre.' : !celular9(v.telefono) ? 'Quien vino al negocio necesita un celular de 9 dígitos.' : !v.tipo_visita ? 'Elige el tipo de visita.' : !v.fecha_prueba ? 'Pon la fecha de la prueba.' : !v.consentimiento_seguimiento ? 'Marca el consentimiento para seguimiento: sin él no podemos escribirle.' : null)
      : v.telefono && !celular9(v.telefono) ? 'El celular debe tener 9 dígitos (sin +51).' : null),
    toRow: (v) => (v.sin_consultas ? { fecha: v.fecha, sin_consultas: true, nombre: 'Sin consultas', notas: v.notas } : { ...v, sin_consultas: false, telefono: v.telefono ? (celular9(v.telefono) || v.telefono) : null,
      vino_a_probar: !!v.vino_a_probar, se_inscribio: !!v.se_inscribio, plan: v.se_inscribio ? String(v.plan || '').trim() : null,
      tipo_visita: v.vino_a_probar ? v.tipo_visita : null, fecha_prueba: v.vino_a_probar ? v.fecha_prueba : null, clase_probada: v.vino_a_probar ? v.clase_probada : null, consentimiento_seguimiento: !!v.consentimiento_seguimiento,
      trae_volante: v.vino_a_probar && v.tipo_visita === 'pase_prueba_3_dias' ? !!v.trae_volante : null, volante_amigo: v.vino_a_probar && v.tipo_visita === 'pase_prueba_3_dias' && !!v.trae_volante ? !!v.volante_amigo : false, volante_de: v.vino_a_probar && v.tipo_visita === 'pase_prueba_3_dias' && v.trae_volante && v.volante_amigo ? String(v.volante_de || '').trim() || null : null }),
    afterBuild: (c, ref, existing) => { if (existing?.sin_consultas) { c.set('sin_consultas', true); CAMPOS_PROSPECTO.forEach((n) => c.show(n, false)); } else flujoProspecto(c); },
    describe: (r, ref) => (r.sin_consultas ? `${fmtDate(r.fecha)} · Hoy no hubo consultas` : `${fmtDate(r.fecha)} · ${r.nombre} · ${ref.channelById.get(r.canal_id)?.nombre || 'sin canal'}${r.vino_a_probar ? ' · vino al negocio (' + ({ visita_sin_clase: 'visita sin clase', clase_prueba: 'clase de prueba', pase_prueba_3_dias: 'pase de prueba de 3 días' }[r.tipo_visita] || '') + ')' : ''}${r.se_inscribio ? ' · se inscribió' : ''}`),
  },
  day_passes: {
    label: 'Pase de día', ico: '◐', help: 'Persona que paga un día suelto, sin membresía. Anótala aparte: NO es consulta ni visita ni cuenta en los seis indicadores. Nombre y celular son obligatorios. Si viene seguido (3 veces en 30 días) y aceptó recibir novedades, pasa a la cola de contactos para ofrecerle un plan.',
    fields: (ref) => [
      { name: 'fecha', label: 'Fecha', type: 'date', required: true, default: hoy() },
      { name: 'nombre', label: 'Nombre', type: 'text', required: true, maxlength: 80 },
      { name: 'telefono', label: 'Celular (9 dígitos)', type: 'tel', required: true, maxlength: 20, help: 'Sin +51 ni espacios.', onChange: (v, c) => avisarCelular(ref, v, c) },
      { name: 'monto', label: 'Monto cobrado', type: 'money', required: true, min: 0, default: Number(app.params.precio_pase_dia ?? 10), help: `Precio de referencia: ${fmtSoles(Number(app.params.precio_pase_dia ?? 10))} (se puede cambiar).` },
      { name: 'medio_pago', label: 'Medio de pago', type: 'select', required: true, default: 'efectivo', options: Object.entries(MEDIOS_PAGO).map(([value, label]) => ({ value, label })), help: ' ', onChange: (v, c) => c.setHelp('medio_pago', v === 'otro' ? AYUDA_OTRO_MEDIO : '') },
      { name: 'autoriza_novedades', label: 'Acepta recibir novedades por WhatsApp (opcional)', type: 'checkbox', full: true, help: 'Sin esto no se le escribe aunque venga seguido (Ley 29733).' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
    ],
    validate: (v) => (!celular9(v.telefono) ? 'El celular debe tener 9 dígitos (sin +51 ni espacios).' : null),
    toRow: (v) => ({ ...v, telefono: celular9(v.telefono), autoriza_novedades: !!v.autoriza_novedades }),
    describe: (r) => `${fmtDate(r.fecha)} · ${r.nombre} · ${celularBonito(r.telefono)} · ${fmtSoles(r.monto, 2)}`,
  },
  memberships: {
    label: 'Inscripción o pago', ico: 'S/', size: 'lg', // La mención de las dos cuotas solo sale si el administrador las permitió, y el mínimo se lee del parámetro (se arma al abrir el formulario).
    get help() { return 'Cuando alguien se inscribe, renueva o paga su segunda cuota: busca al socio (o agrégalo), elige el plan y confirma el monto.' + (dosCuotasPermitidas(app.params) ? ` Si el plan cuesta ${textoMinimoDosCuotas(app.params)} o más puede pagarse en dos cuotas (50% hoy y 50% a los 15 días).` : '') + ' Queda pendiente hasta que el administrador lo apruebe.'; },
    fields: (ref, { existing } = {}) => {
      const esAdmin = app.isAdmin();
      const grupos = opcionesPlanVenta(ref, existing?.fecha_inicio || hoy(), existing);   // ronda 12: se vuelve a filtrar cada vez que cambia la fecha de inicio
      return [
        { name: 'tipo', label: 'Tipo', type: 'select', required: true, default: 'inscripcion_nueva', options: Object.entries(TIPOS_MEMBRESIA).map(([value, label]) => ({ value, label })), onChange: (_, c) => ajustar(c, ref, 'tipo') },
        { name: 'member_id', label: 'Socio', type: 'custom', required: true, full: true, help: 'Busca por nombre, DNI o celular. Si no existe, usa "Agregar socio nuevo".',
          build: (c) => socioPicker({ app, socios: ref.members.filter((m) => m.estado !== 'rechazado'), value: c.value, onChange: () => ajustar(c, ref, 'socio'), onAlta: (cb, pre) => abrirAltaSocio({ ref, prefill: pre, onDone: (m) => { ref.members.push(m); ref.memberById.set(m.id, m); cb(m); } }),
            candidatos: async () => { const d = await app.db.rpc('datos_cola', { p_hoy: hoy() }); const vistos = new Set(ref.members.map((m) => celular9(m.celular))); const out = new Map(); const sumar = (nombre, cel, origen) => { const c = celular9(cel); if (c && nombre && !vistos.has(c) && !out.has(c)) out.set(c, { nombre, celular9: c, origen }); };
              for (const p of d.prospectos) if (!p.se_inscribio) sumar(p.nombre, p.telefono, 'consulta'); for (const l of d.leads) sumar(l.nombre, l.telefono, 'contacto'); for (const p of d.pases) if (!p.convertido) sumar(p.nombre, p.celular9, 'pase de día'); return [...out.values()]; } }) },
        { name: 'parent_membership_id', label: 'Primera cuota que se completa', type: 'select', full: true, options: [], onChange: (_, c) => ajustar(c, ref, 'parent') },
        { name: 'plan_id', label: 'Oferta y plan', type: 'select', options: grupos, full: true, help: 'Solo se muestran las ofertas que valen para la fecha de venta (hoy) y la fecha de inicio.', onChange: (_, c) => ajustar(c, ref, 'plan') },
        { name: 'aviso_venta', label: 'Avisos', type: 'custom', full: true, build: () => { const el = h('p', { class: 'aviso-venta', 'data-aviso-venta': '', 'aria-live': 'polite' }, ''); return { el, get: () => el.textContent, set: (v) => { el.textContent = v || ''; } }; } },
        { name: 'fecha_inicio', label: 'Fecha de inicio', type: 'date', required: true, default: hoy(), onChange: (_, c) => ajustar(c, ref, 'fecha') },
        { name: 'matricula_cobrada', label: 'Matrícula (S/)', type: 'money', min: 0, default: 0, help: 'Se llena sola con la matrícula del plan en una inscripción nueva (S/20 en el plan de un mes). Cámbiala o pon 0 si no la cobraste. Una renovación no la trae, pero puedes anotarla.', onChange: (_, c) => cambiarMatricula(c) },
        { name: 'desglose_matricula', label: 'Desglose', type: 'custom', full: true, build: () => { const el = h('p', { class: 'desglose-cobro', 'data-desglose': '', 'aria-live': 'polite' }, 'Elige el plan para ver el desglose.'); return { el, get: () => el.textContent, set: (v) => { el.textContent = v || ''; } }; } },
        { name: 'monto_cobrado', label: 'Total cobrado hoy (plan + matrícula)', type: 'money', required: true, min: 0, help: 'Se llena solo con el precio del plan más la matrícula; corrígelo si cobraste otro monto.', onChange: (_, c) => pintarDesglose(c) },
        { name: 'medio_pago', label: 'Medio de pago', type: 'select', required: true, default: 'efectivo', options: Object.entries(MEDIOS_PAGO).map(([value, label]) => ({ value, label })), help: ' ', onChange: (v, c) => c.setHelp('medio_pago', v === 'otro' ? AYUDA_OTRO_MEDIO : '') },
        { name: 'pago_en_cuotas', label: 'Pago en dos cuotas (50% hoy y 50% a los 15 días)', type: 'checkbox', full: true, help: `Solo planes de ${textoMinimoDosCuotas(app.params)} o más.`, onChange: (_, c) => ajustar(c, ref, 'cuotas') },
        { name: 'fecha_fin', label: esAdmin ? 'Vence el (el admin puede corregirla)' : 'Vence el (se calcula sola)', type: 'date', readonly: !esAdmin, help: 'Se calcula con los meses del plan y los días de regalo.' },
        { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, full: true },
      ];
    },
    afterBuild: (c, ref, existing) => { if (existing) EXISTENTE.set(c, existing); if (existing?.pago_en_cuotas) YA_EN_CUOTAS.add(c); ajustar(c, ref, 'inicio', existing); if (existing) { MATRICULA_PREVIA.set(c, Number(existing.matricula_cobrada || 0)); pintarDesglose(c); } },
    fromRow: (r) => ({ ...r }),
    toRow: (v, ref) => {
      const tipo = v.tipo;
      const parent = tipo === 'segunda_cuota' ? ref.membresias.find((m) => m.id === v.parent_membership_id) : null;
      const plan = ref.planById.get(tipo === 'segunda_cuota' ? parent?.plan_id : v.plan_id);
      const cuotas = tipo !== 'segunda_cuota' && !!v.pago_en_cuotas;
      return { member_id: v.member_id, offer_id: plan?.offer_id || null, plan_id: plan?.id || null, tipo, parent_membership_id: parent?.id || null,
        fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin || (tipo === 'segunda_cuota' ? parent?.fecha_fin : finDePlan(v.fecha_inicio, plan)) || null,
        precio_plan: plan ? Number(plan.precio) : null, monto_cobrado: v.monto_cobrado, matricula_cobrada: Number(v.matricula_cobrada || 0), medio_pago: v.medio_pago, pago_en_cuotas: cuotas, segunda_cuota_fecha: cuotas ? addDays(v.fecha_inicio, 15) : null,
        fecha_pago: hoy(), notas: v.notas };
    },
    validate: (v) => (!v.member_id ? 'Elige al socio (o agrégalo como socio nuevo).' : v.tipo === 'segunda_cuota' && !v.parent_membership_id ? 'Elige la primera cuota que estás completando.' : v.tipo !== 'segunda_cuota' && !v.plan_id ? 'Elige el plan.' : Number(v.matricula_cobrada || 0) < 0 || Number(v.matricula_cobrada || 0) > Number(v.monto_cobrado || 0) ? 'La matrícula no puede ser negativa ni mayor que el total cobrado.' : null),
    describe: (r, ref) => `${nombreSocio(ref, r.member_id)} · ${TIPOS_MEMBRESIA[r.tipo] || r.tipo} · ${ref.planById.get(r.plan_id)?.nombre || 'plan'} · ${fmtSoles(r.monto_cobrado, Number.isInteger(Number(r.monto_cobrado)) ? 0 : 2)} · ${MEDIOS_PAGO[r.medio_pago] || ''}`,
  },
  members: {
    label: 'Socio nuevo', ico: '☺', fields: () => [], describe: (r) => `${nombreCompleto(r)} · ****${r.dni_ultimos4 || '—'} · ${r.celular || 'Sin número'}`, soloAdminEdita: true,
  },
  member_contacts: {
    label: 'Contacto por WhatsApp', ico: '✆', fields: () => [], describe: (r, ref) => `${nombreSocio(ref, r.member_id)} · ${{ renovacion: 'aviso de renovación', reactivacion: 'aviso de reactivación', campana: 'invitación a campaña', otro: 'otro' }[r.tipo]} · ${{ sin_respuesta: 'sin respuesta', respondio: 'respondió', no_interesa: 'no le interesa' }[r.respuesta]}`,
  },
  task_updates: {
    label: 'Avance de una tarea', ico: '✓', help: 'Cuando avanzas o terminas una tarea que tienes asignada, cuéntalo aquí. Solo aparecen las tareas tuyas con fecha de hoy o vencidas. Cuando el administrador lo apruebe, la tarea se actualiza.',
    fields: (ref, { prefill } = {}) => [
      { name: 'task_id', label: 'Tarea', type: 'select', required: true, full: true, options: tareasParaAvance(ref, prefill).map((t) => ({ value: t.id, label: `${t.codigo} · ${t.titulo}` })) },
      { name: 'nuevo_estado', label: 'Nuevo estado', type: 'select', required: true, default: 'hecho', options: [{ value: 'en_curso', label: 'En curso' }, { value: 'hecho', label: 'Hecho' }, { value: 'bloqueado', label: 'Bloqueado' }, { value: 'pendiente', label: 'Pendiente' }] },
      { name: 'evidencia_url', label: 'Enlace de evidencia (opcional)', type: 'url', full: true, placeholder: 'https://…' },
      { name: 'nota', label: 'Nota', type: 'textarea', rows: 2, full: true },
    ],
    describe: (r, ref) => `${ref.taskById.get(r.task_id)?.codigo || ''} ${ref.taskById.get(r.task_id)?.titulo || 'tarea'} → ${{ en_curso: 'en curso', hecho: 'hecho', bloqueado: 'bloqueado', pendiente: 'pendiente' }[r.nuevo_estado]}`,
  },
  deliverable_updates: {
    label: 'Avance de un entregable', ico: '🖼', help: 'Cuando avanzas o terminas un entregable que te tocó, cuéntalo aquí y sube una foto o un enlace de evidencia. No cambias fechas, descripción ni responsable. Queda pendiente: cuando el administrador lo apruebe, el entregable se cierra.',
    fields: (ref, { prefill } = {}) => [
      { name: 'deliverable_id', label: 'Entregable', type: 'select', required: true, full: true, options: misEntregables(ref, prefill).map((d) => ({ value: d.id, label: `${fmtDate(d.fecha_limite)} · ${d.nombre}` })) },
      { name: 'nuevo_estado', label: 'Cómo va', type: 'select', required: true, default: 'hecho', options: [{ value: 'en_curso', label: 'En curso' }, { value: 'hecho', label: 'Hecho (queda pendiente de aprobación)' }] },
      { name: 'foto', label: 'Foto de evidencia (opcional)', type: 'custom', full: true, help: 'JPEG, PNG o WebP. Se comprime antes de subir (hasta 400 KB).', build: () => { const inp = h('input', { type: 'file', id: 'ent-foto', accept: 'image/jpeg,image/png,image/webp' }); return { el: inp, get: () => inp.files[0] || null, set: () => {}, focusEl: inp }; } },
      { name: 'evidencia_url', label: 'Enlace de evidencia (opcional)', type: 'url', full: true, placeholder: 'https://…' },
      { name: 'nota', label: 'Nota', type: 'textarea', rows: 2, full: true },
    ],
    validate: (v) => (v.foto ? validarFoto(v.foto) : null),
    antes: async (v, { esAdmin }) => {
      if (!v.foto) return;
      const blob = await comprimirFoto(v.foto);
      const id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'f' + Date.now().toString(16);
      const path = rutaFotoEntregable(app.user.id, v.deliverable_id, id);
      await app.db.storage.subir(path, blob);
      await app.db.insert('evidence_files', { tipo: 'entregable', deliverable_id: v.deliverable_id, path, nombre: v.foto.name, mime: 'image/jpeg', bytes: blob.size, estado: esAdmin ? 'aprobado' : 'pendiente' });
    },
    toRow: (v) => ({ deliverable_id: v.deliverable_id, nuevo_estado: v.nuevo_estado, evidencia_url: v.evidencia_url, nota: v.nota }),
    describe: (r, ref) => `${(ref.deliverables || []).find((d) => d.id === r.deliverable_id)?.nombre || 'entregable'} → ${{ en_curso: 'en curso', hecho: 'hecho' }[r.nuevo_estado] || r.nuevo_estado}`,
  },
  evidence_files: {
    label: 'Foto de evidencia', ico: '🖼', fields: () => [], describe: (r, ref) => `${(ref.deliverables || []).find((d) => d.id === r.deliverable_id)?.nombre || (r.fecha ? 'Hoja del conteo del ' + fmtDate(r.fecha) : 'entregable')} · ${r.nombre || 'foto'}`,
  },
  change_requests: {
    label: 'Proponer cambio de horario', ico: '◷', help: 'Si una clase cambia de día, hora o instructor, o hay que agregar o quitar una, propónlo aquí. El administrador lo revisa y, al aprobarlo, el horario se actualiza.',
    fields: (ref) => [
      { name: 'accion', label: '¿Qué quieres hacer?', type: 'select', required: true, default: 'actualizar', options: [{ value: 'actualizar', label: 'Cambiar una clase que ya existe' }, { value: 'crear', label: 'Agregar una clase nueva' }, { value: 'eliminar', label: 'Quitar una clase' }], full: true },
      { name: 'registro_id', label: 'Clase a cambiar o quitar', type: 'select', options: ref.class_blocks.map((b) => ({ value: b.id, label: blockLabel(b, ref) })), full: true, help: 'Solo si cambias o quitas una clase.' },
      { name: 'class_type_id', label: 'Tipo de clase', type: 'select', options: opt(ref.class_types) },
      { name: 'dia', label: 'Día', type: 'select', options: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: DOW[d] })) },
      { name: 'hora_inicio', label: 'Hora de inicio', type: 'time' }, { name: 'hora_fin', label: 'Hora de fin', type: 'time' },
      { name: 'instructor', label: 'Instructor', type: 'text', maxlength: 80 }, { name: 'cupo', label: 'Cupo (personas)', ...int },
      { name: 'motivo', label: 'Por qué se propone', type: 'textarea', rows: 2, full: true },
    ],
    fromRow: (r) => ({ accion: r.accion, registro_id: r.registro_id, motivo: r.motivo, ...(r.datos || {}) }),
    toRow: (v, ref) => {
      const datos = {};
      for (const k of ['class_type_id', 'dia', 'hora_inicio', 'hora_fin', 'instructor', 'cupo']) if (v[k] != null && v[k] !== '') datos[k] = k === 'dia' || k === 'cupo' ? Number(v[k]) : v[k];
      if (v.accion === 'crear') datos.activa = true;
      const b = v.registro_id ? ref.blockById.get(v.registro_id) : null;
      const quien = b ? blockLabel(b, ref) : datos.class_type_id ? ref.typeById.get(datos.class_type_id)?.nombre : 'clase';
      const desc = { actualizar: `Cambiar: ${quien}`, crear: `Agregar clase: ${quien}${datos.dia ? ' · ' + DOW[datos.dia] : ''}${datos.hora_inicio ? ' ' + fmtTime(datos.hora_inicio) : ''}`, eliminar: `Quitar: ${quien}` }[v.accion];
      return { tabla: 'class_blocks', accion: v.accion, registro_id: v.accion === 'crear' ? null : v.registro_id, datos: v.accion === 'eliminar' ? null : datos, descripcion: desc, motivo: v.motivo };
    },
    validate: (v) => (v.accion !== 'crear' && !v.registro_id ? 'Elige la clase a cambiar o quitar.' : v.accion === 'crear' && (!v.class_type_id || v.dia == null || !v.hora_inicio || !v.hora_fin) ? 'Para agregar una clase pon tipo, día y horas.' : null),
    describe: (r) => r.descripcion,
  },
};
/** Entregables que la persona puede reportar: los suyos sin terminar (el admin ve todos). */
function misEntregables(ref, prefill) {
  const yo = app.user.id;
  const lista = (ref.deliverables || []).filter((d) => d.estado !== 'hecho' && (app.isAdmin() || d.responsable_id === yo));
  if (prefill?.deliverable_id && !lista.some((d) => d.id === prefill.deliverable_id)) { const d = (ref.deliverables || []).find((x) => x.id === prefill.deliverable_id); if (d) lista.push(d); }
  return lista.sort((a, b) => String(a.fecha_limite || '9999').localeCompare(String(b.fecha_limite || '9999')));
}
const CAMPOS_PROSPECTO = ['nombre', 'telefono', 'canal_id', 'consulta', 'vino_a_probar', 'tipo_visita', 'fecha_prueba', 'clase_probada', 'consentimiento_seguimiento', 'visita_agendada', 'proximo_contacto', 'se_inscribio', 'plan', 'trae_volante', 'volante_amigo', 'volante_de'];
/** Flujo del prospecto (ronda 6): "Visita agendada" solo si aún no vino; al marcar "Vino al negocio" salen tipo, fecha y clase; al marcar "Se inscribió" sale el plan. */
function flujoProspecto(c) {
  if (c.get('sin_consultas')) return;
  const vino = !!c.get('vino_a_probar'), insc = !!c.get('se_inscribio');
  c.show('visita_agendada', !vino);
  for (const n of ['tipo_visita', 'fecha_prueba', 'clase_probada']) c.show(n, vino);
  c.show('plan', insc);
  const pase = vino && c.get('tipo_visita') === 'pase_prueba_3_dias';
  c.show('trae_volante', pase); c.show('volante_amigo', pase && !!c.get('trae_volante')); c.show('volante_de', pase && !!c.get('trae_volante') && !!c.get('volante_amigo'));
}
/** Aviso al escribir un celular: ¿ya es de un socio (vigente, por vencer, vencido, ex socio)? ¿ya tiene pases de día? */
function avisarCelular(ref, valor, c) {
  const socio = avisoSocioPorCelular(ref.filasSocios, valor), vis = (ref.visitantes || []).find((x) => x.celular9 === celular9(valor));
  c.setHelp('telefono', [socio ? '⚠ ' + socio.mensaje + (socio.sugerirReactivacion ? ' Conviene una reactivación.' : '') : '', vis ? `Ya tiene ${vis.pases} pase(s) de día; el último fue el ${fmtDate(vis.ultimo)}.` : '', !socio && !vis ? 'Sin +51 ni espacios.' : ''].filter(Boolean).join(' '));
}
export const TIPO_LABEL = Object.fromEntries(Object.entries(REGISTROS).map(([k, v]) => [k, v.label]));
export const TABLAS_OPERATIVAS = Object.keys(REGISTROS);
/** Las que el equipo puede crear con su formulario (las demás nacen en Socios). */
export const FORMULARIOS_EQUIPO = ['deliverable_updates', 'prospects', 'day_passes', 'memberships', 'task_updates', 'kpi_entries'];

/** Tareas para "Avance de una tarea": solo las asignadas a esa persona, de hoy o vencidas y sin terminar. */
export function tareasParaAvance(ref, prefill) {
  const yo = app.user.id, h = hoy();
  const lista = app.isAdmin() ? ref.tasks.filter((t) => t.estado !== 'hecho') : ref.tasks.filter((t) => t.responsable_id === yo && t.estado !== 'hecho' && t.fecha_limite && t.fecha_limite <= h);
  if (prefill?.task_id && !lista.some((t) => t.id === prefill.task_id)) { const t = ref.taskById.get(prefill.task_id); if (t) lista.push(t); }
  return lista;
}

const YA_EN_CUOTAS = new WeakSet();   // formularios que corrigen un registro que ya estaba en dos cuotas
const EXISTENTE = new WeakMap();   // el registro que se corrige en cada formulario (su plan original sigue en la lista)
const OFERTA_LIMPIADA = new WeakSet();   // formularios donde la oferta elegida dejó de valer al cambiar la fecha de inicio (el aviso queda hasta que se elija otra)
/** Ronda 12: planes que se pueden vender con la fecha de venta (hoy) y la fecha de inicio elegida (estándar siempre; las ofertas con interruptor encendido, solo si las dos fechas caen en su vigencia). */
function opcionesPlanVenta(ref, inicio, existing) {
  const planes = opcionesDePlan(ref.offers, ref.offer_plans, hoy(), inicio).filter((p) => !ref.planById.get(p.value)?.es_grupo);   // el precio por grupo se registra con "Inscripción por grupo"
  // al corregir, el plan original debe seguir apareciendo aunque su oferta ya no esté vigente
  if (existing?.plan_id && !planes.some((p) => p.value === existing.plan_id)) { const p = ref.planById.get(existing.plan_id); if (p) planes.push({ value: p.id, label: p.nombre, group: 'Plan original' }); }
  return planes.map((p) => ({ ...p, group: p.grupo || p.group }));
}
/** Vuelve a filtrar la lista según la fecha de inicio; si la oferta elegida ya no vale, limpia la selección. */
function refrescarPlanes(c, ref, existing) {
  const elegido = c.get('plan_id');
  c.setOptions('plan_id', opcionesPlanVenta(ref, c.get('fecha_inicio') || hoy(), existing), false);
  if (elegido && opcionesPlanVenta(ref, c.get('fecha_inicio') || hoy(), existing).some((p) => p.value === elegido)) c.set('plan_id', elegido);
  else if (elegido) { c.set('plan_id', ''); OFERTA_LIMPIADA.add(c); }
}
/** Recalcula plan, monto, fin y segunda cuota del formulario "Inscripción o pago" según lo que ya se eligió. */
function ajustar(c, ref, quien, existing) {
  const inicial = quien === 'inicio';
  const tipo = c.get('tipo');
  const seg = tipo === 'segunda_cuota';
  if (quien === 'plan') OFERTA_LIMPIADA.delete(c);
  if (!seg && quien === 'fecha') refrescarPlanes(c, ref, existing || EXISTENTE.get(c));   // ronda 12: la lista de ofertas depende de la fecha de inicio
  c.show('parent_membership_id', seg); c.show('plan_id', !seg);
  const socio = c.get('member_id');
  if (seg) {
    const delSocio = ref.membresias.filter((m) => m.member_id === socio);
    const pend = segundaCuotaPendiente(delSocio);
    c.setOptions('parent_membership_id', pend.map((m) => ({ value: m.id, label: `${ref.planById.get(m.plan_id)?.nombre || 'plan'} · inicio ${fmtDate(m.fecha_inicio)} · segunda cuota el ${fmtDate(m.segunda_cuota_fecha)}` })));
    if (!pend.length) c.setHelp('parent_membership_id', socio ? 'Este socio no tiene una segunda cuota pendiente.' : 'Primero elige al socio.');
  }
  const parent = seg ? ref.membresias.find((m) => m.id === c.get('parent_membership_id')) : null;
  const plan = ref.planById.get(seg ? parent?.plan_id : c.get('plan_id'));
  // Con "Permitir el pago en dos cuotas" apagado la casilla no existe; un registro que YA estaba en dos cuotas (al corregirlo) la conserva.
  const ofreceCuotas = !seg && !!plan && (permiteDosCuotas(plan, app.params) || (YA_EN_CUOTAS.has(c) && montoDePlan(plan) >= minimoDosCuotas(app.params)));
  c.show('pago_en_cuotas', ofreceCuotas);
  if (!ofreceCuotas) c.set('pago_en_cuotas', false);
  const cuotas = ofreceCuotas && !!c.get('pago_en_cuotas');
  if (plan) {
    const ini = c.get('fecha_inicio') || hoy();
    if (cuotas) c.setHelp('pago_en_cuotas', `Hoy se cobra el 50% (${fmtSoles(montoDePlan(plan) / 2)}) y el otro 50% el ${fmtDate(addDays(ini, 15))}. El sistema avisa desde el día 12.`);
    else c.setHelp('pago_en_cuotas', `Solo planes de ${textoMinimoDosCuotas(app.params)} o más.`);
    if (!(inicial && existing)) {
      // ronda 6: la matrícula del plan se precarga SOLO en una inscripción nueva (una renovación o una segunda cuota no la traen)
      const { matricula: mat, total } = cobroDePlan(plan, { tipo: seg ? 'segunda_cuota' : tipo, cuotas });
      c.set('matricula_cobrada', mat); MATRICULA_PREVIA.set(c, mat);
      c.set('monto_cobrado', total);
      c.set('fecha_fin', seg ? parent?.fecha_fin : finDePlan(ini, plan));
    }
  } else if (!(inicial && existing)) { c.set('matricula_cobrada', 0); MATRICULA_PREVIA.set(c, 0); }
  // Ronda 11: avisos antes de guardar (la base los vuelve a comprobar): edad, socio congelado y regalo por renovar a tiempo
  {
    const partes = [], delSocio = ref.membresias.filter((m) => m.member_id === socio);
    if (OFERTA_LIMPIADA.has(c) && !plan) partes.push('⚠ Esa oferta no vale para la fecha de inicio elegida.');
    { const aviso = avisoEdadMinima(ref.memberById?.get(socio)?.fecha_nacimiento, hoy(), app.params); if (!seg && aviso) partes.push('⚠ ' + aviso + '.'); }   // ronda 12: aviso suave, no bloquea
    if (!seg && plan && plan.edad_minima) partes.push(`⚠ Verificar edad con documento (este plan es desde los ${plan.edad_minima} años).`);
    if (!seg && plan) {
      const oferta = ref.offers.find((o) => o.id === plan.offer_id), ini2 = c.get('fecha_inicio') || hoy();
      const r = reglasDeVenta({ m: { tipo, member_id: socio, fecha_pago: hoy(), fecha_fin: finDePlan(ini2, plan), grupo_id: 'x', importado: false }, plan, oferta, ofertas: ref.offers, delSocio, params: app.params, hoy: hoy() });
      if (r.error) partes.push('✖ ' + r.error + '.'); else if (r.cambios.dias_regalo_puntualidad) partes.push(`🎁 Regalo por renovar a tiempo: +${r.cambios.dias_regalo_puntualidad} días. Con el regalo vencerá el ${fmtDate(r.cambios.fecha_fin)}.`);
    } else if (!seg && socio && socioCongelado(delSocio, hoy())) partes.push('✖ Reactiva primero el congelamiento.');
    c.set('aviso_venta', partes.join(' '));
  }
  pintarDesglose(c);
}
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const MATRICULA_PREVIA = new WeakMap();
/** Si se cambia la matrícula a mano, el total sube o baja en lo mismo (el plan no se toca). */
function cambiarMatricula(c) {
  const prev = MATRICULA_PREVIA.get(c) ?? 0, nueva = Math.max(0, Number(c.get('matricula_cobrada') || 0));
  c.set('monto_cobrado', r2(Math.max(0, Number(c.get('monto_cobrado') || 0) - prev + nueva)));
  MATRICULA_PREVIA.set(c, nueva); pintarDesglose(c);
}
export { textoDesglose };
function pintarDesglose(c) { c.set('desglose_matricula', textoDesglose(c.get('monto_cobrado'), c.get('matricula_cobrada'))); }

/**
 * Abre el formulario de un registro. existing: fila a editar. keepEstado: conserva el estado (edición del admin en la bandeja).
 * Un solo botón "Guardar". Equipo: queda pendiente. Admin: aprobado.
 */
export async function abrirRegistro(table, { existing, ref, onDone, keepEstado, prefill } = {}) {
  ref = ref || (await loadRef());
  const def = REGISTROS[table];
  if (table === 'members') {
    const dni = app.isAdmin() ? (await app.db.list('member_dni', { eq: { member_id: existing.id } }))[0]?.dni : null;
    return abrirEdicionSocio({ socio: existing, dni, ref, onDone });
  }
  const esAdmin = app.isAdmin();
  const fields = def.fields(ref, { existing, prefill }).slice();
  if (esAdmin) fields.push({ name: 'atribuido_a', label: 'Contar a favor de (opcional)', type: 'select', options: trabajadores().map((p) => ({ value: p.id, label: p.full_name })), full: true, help: 'Solo tú puedes cambiar a quién se le cuenta este registro. Por defecto, a quien lo registró.' });
  // Ronda 7: solo el administrador y solo al crear: registro de la hoja en papel (fecha pasada + a quién se atribuye). Cuenta normalmente y queda aprobado.
  const COL_FECHA = { prospects: 'fecha', day_passes: 'fecha', headcount_counts: 'fecha', memberships: 'fecha_pago' }[table];
  const papelPosible = esAdmin && !existing && !!COL_FECHA;
  const papelDesde = String(app.params.papel_desde || '2026-01-01');
  if (papelPosible) fields.push(
    { name: 'desde_papel', label: 'Es de la hoja en papel (fecha pasada)', type: 'checkbox', full: true, help: `Para lo que se anotó en papel desde el ${fmtDate(papelDesde)}. Cuenta normalmente, queda aprobado y a nombre de la persona que lo anotó.`, onChange: (v, c) => { c.show('fecha_hecho', v); } },
    { name: 'fecha_hecho', label: 'Fecha del hecho', type: 'date', min: papelDesde, max: hoy(), help: `Entre el ${fmtDate(papelDesde)} y hoy.` });
  const values = existing ? { ...(def.fromRow ? def.fromRow(existing) : existing), atribuido_a: existing.atribuido_a } : { ...(prefill || {}) };
  const guardar = async (v) => {
    if (def.antes) await def.antes(v, { ref, esAdmin });
    const base = def.toRow ? def.toRow(v, ref) : v;
    const estado = keepEstado && existing ? existing.estado : esAdmin ? 'aprobado' : 'pendiente';
    const payload = { ...base, estado };
    delete payload.fecha_hecho; if (!payload.desde_papel) delete payload.desde_papel;
    if (papelPosible && v.desde_papel) {
      if (!v.fecha_hecho) throw new Error('Escribe la fecha del hecho (cuándo pasó, entre el ' + fmtDate(papelDesde) + ' y hoy).');
      if (v.fecha_hecho < papelDesde || v.fecha_hecho > hoy()) throw new Error(`La fecha del hecho debe estar entre el ${fmtDate(papelDesde)} y hoy.`);
      if (!v.atribuido_a) throw new Error('Elige a quién se le atribuye (quién lo anotó en papel).');
      payload.desde_papel = true; payload[COL_FECHA] = v.fecha_hecho;
    }
    if (!esAdmin) delete payload.atribuido_a; else if (payload.atribuido_a == null) delete payload.atribuido_a;
    if (existing) await app.db.update(table, existing.id, payload); else await app.db.insert(table, payload);
    // Solo llegamos aquí si el servidor confirmó: recién ahora se dice "Guardado".
    toast(esAdmin ? 'Guardado ✔' : 'Guardado ✔ · el administrador lo revisará');
    onDone && onDone();
  };
  return openForm({
    title: (existing ? 'Editar: ' : '') + def.label, intro: def.help, fields, values, submitLabel: 'Guardar', size: def.size || 'md',
    onSubmit: async (v) => { const msg = def.validate && def.validate(v); if (msg) throw new Error(msg); return guardar(v); },
    afterBuild: (form) => { def.afterBuild && def.afterBuild(form.ctx, ref, existing); if (papelPosible) form.ctx.show('fecha_hecho', false); },
  });
}
