// Cola de contactos: UNA sola cola para Recepción 1 y 2 (y el admin), con reservas para no escribirle dos veces al mismo número.
// La cola la calcula lib/cola.js (una sola función). Las reglas duras (una persona por número y día, tope compartido, No contactar,
// recontacto, contactos fríos) las impone la base de datos con tomar_contacto() y un índice único; aquí solo se muestran y se llaman.
// Esta cola REEMPLAZA a las listas sueltas de contacto: "Por vencer", "Ex socios" y "60 años o más" son filtros de aquí.
import { esComercial, apodo, quienPorDefecto as quienDeLaLista } from '../lib/equipo.js';
import { h } from '../ui/dom.js';
import { pageHeader, card, dataTable, badge, tabs, emptyState } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { openModal, toast, confirmDialog, friendlyError } from '../ui/modal.js';
import { copyText } from '../ui/dom.js';
import { fmtDate, fmtDay, fmtDayLong } from '../lib/dates.js';
import { reglaFecha, nombreFecha, fechaSugerida, validarAtencion, MAX_NOTA, cuentaCaracteres, RESULTADOS_QUE_CONVIERTEN, AVISO_FRIO_A_CONSULTA } from '../lib/atender.js';
import { celularBonito, celularWa } from '../lib/celular.js';
import { armarFilasSocios, SIN_NUMERO } from '../lib/socios.js';
import { construirCola, filtrarCola, FILTROS_COLA, ETIQUETAS, contactosQuedan, topeDiarioDe, MENSAJE_TOPE, friosHoy, mensajeConNombre, ADVERTENCIA_FRIO, resumenTopes, topeAlcanzado, etiquetasConTope, textoEstadoPropio, divisorReparto, botonesFila } from '../lib/cola.js';
import { tarjetaEstadoCola, tarjetaResultados, cargarResultados, NOTA_TOPE } from './_estado-cola.js';
import { esUrgente, textoVence } from '../lib/estado-cola.js';
import { resaltarFoco } from '../ui/foco.js';
import { avisoDuplicado, coincideBusqueda } from '../lib/buscar-cola.js';
import { completarPlantilla, enlaceSocio } from '../lib/whatsapp.js';
import { loadRef, abrirRegistro } from './formularios.js';
import { bloqueDiferido } from '../ui/esqueleto.js';
import { abrirAltaSocio } from './_socios-forms.js';
import { menuAcciones, menuItem } from '../ui/menu.js';
import { tabsState, ayudaItem } from './_common.js';

const COLOR_ETIQUETA = (c) => 'etq etq-' + c;
export const etiquetaBadge = (clave) => { const e = ETIQUETAS[clave]; return h('span', { class: COLOR_ETIQUETA(clave), 'data-etiqueta': clave }, h('span', { 'aria-hidden': 'true' }, e.icono + ' '), e.texto); };

export default async function cola(app, q) {
  const hoy = app.hoy(), esAdmin = app.isAdmin(), yo = app.user.id, P = app.params;
  // Rendimiento 2: todo sale a la vez. Las tablas (catálogos, socios, mensajes y, para el administrador, el DNI) van en UNA petición por lote junto con las membresías y los datos de la cola; los resultados
  // de los contactos se piden en paralelo y se pintan cuando llegan, sin frenar la cola. La primera línea arma el lote antes de que nadie pida esas tablas sueltas.
  if (app.db.leerLote) app.db.leerLote(['catalogs', 'members', 'messages', ...(esAdmin ? ['member_dni'] : [])]).catch(() => {});
  const pDatos = app.db.rpc('datos_cola', { p_hoy: hoy });
  const pMensajes = app.db.list('messages');
  const pDni = esAdmin ? app.db.list('member_dni').catch(() => []) : Promise.resolve([]);   // sin DNI: la cola sigue sin él
  const pResultados = cargarResultados(app).catch(() => []);
  const [ref, datos, mensajes, dniFilas] = await Promise.all([loadRef({ tablas: ['catalogs', 'members'], visitantes: false }), pDatos, pMensajes, pDni]);   // la cola solo usa los catálogos, los socios y sus membresías; los formularios que se abren desde aquí cargan lo suyo al abrirse
  const catalogo = ref.catalogs.filter((c) => c.tipo === 'resultado_contacto' && c.activo);
  const msgDe = (codigo) => mensajes.find((m) => m.codigo === codigo);
  const filasSocios = armarFilasSocios(ref.members, ref.membresias, [], hoy, Number(P.dias_por_vencer ?? 10));
  const items = construirCola({ hoy, params: P, catalogo: ref.catalogs, filasSocios, prospectos: datos.prospectos, pases: datos.pases, leads: datos.leads, resultados: datos.resultados, reservas: datos.reservas, noContactar: datos.no_contactar, cierres: datos.cierres || [], candados: datos.candados || [], uid: yo });
  const inscritos = items.inscritos || [];   // ronda 7: inscritos (bloqueados); solo se ven al buscarlos
  const topes = resumenTopes({ reservas: datos.reservas, items, params: P, personas: datos.personas_activas ?? 2 });   // ronda 5: tope por persona y etiqueta (la base lo impone; aquí se explica)
  const topeMsg = (it) => (esAdmin ? null : topeAlcanzado(topes, it.etiqueta, yo, ETIQUETAS[it.etiqueta].texto));
  const horaLima = (ts) => new Date(ts).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\./g, '').replace(/\s/g, '').toLowerCase();
  const dmes = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }).split('-').reverse().slice(0, 2).join('/');
  // ronda 6: el tope es POR PERSONA (20 por defecto; la excepción de hoy la pone el admin); el administrador no tiene tope
  const tope = contactosQuedan(datos.reservas, { tope: esAdmin ? null : topeDiarioDe({ params: P, topesHoy: datos.topes_hoy, uid: yo }), uid: yo });
  const frios = P.frios_modo ?? 'aprobar_antes', topeFrios = Number(P.tope_frios_dia ?? 5), friosUsados = friosHoy(datos.reservas);
  const equipo = app.perfiles.filter((p) => p.role === 'staff' && p.active && !esComercial(p));
  const dnis = new Map(ref.members.map((m) => [m.id, { ultimos4: m.dni_ultimos4 }]));
  for (const d of dniFilas) dnis.set(d.member_id, { ...(dnis.get(d.member_id) || {}), completo: d.dni });
  const buscar = String(q.buscar || '');
  const FILTROS_ADMIN = [...FILTROS_COLA, ...(esAdmin ? [['en_pausa', 'En pausa'], ['_frios', 'Fríos: aprobar'], ['_nocontactar', 'No contactar']] : [])];
  const filtro = tabsState(FILTROS_ADMIN, 'todos');
  const go = (f) => { const b = new URLSearchParams((location.hash.split('?')[1]) || '').get('buscar'); location.hash = '#/cola?tab=' + f + (b ? '&buscar=' + encodeURIComponent(b) : ''); };   // ronda 7: la búsqueda se conserva al cambiar de pestaña
  const refrescar = () => app.route();
  const fallo = (e) => toast(friendlyError(e), 'error');

  // ---------------------------------------------------------------- acciones
  const tomar = async (it) => { try { await app.db.rpc('tomar_contacto', { p_celular: it.celular9, p_etiqueta: it.etiqueta, p_fuente: it.fuente, p_fuente_id: it.fuenteId || null, p_nombre: it.nombre }); toast('Guardado ✔ · es tuyo: queda en "Los míos" hasta que lo cierres o lo sueltes.'); refrescar(); } catch (e) { fallo(e); refrescar(); } };
  // ronda 16B: Soltar (el responsable o el administrador) conserva las notas y devuelve el contacto a la cola general sin fecha. Pide confirmación con un diálogo de la página (no el del navegador).
  const soltar = async (it) => {
    const deOtra = esAdmin && it.candado && it.conPersona;
    if (!(await confirmDialog({ title: 'Soltar el contacto', message: `${it.nombre}: se conservan las notas y el historial, y vuelve a la cola general, sin fecha, para que lo tome cualquiera.${deOtra ? ` Se le avisará a ${it.conPersona}.` : ''} ¿Lo sueltas?`, confirmLabel: 'Sí, soltarlo' }))) return;
    try { if (it.candado) await app.db.rpc('soltar_candado', { p_celular9: it.celular9 }); else await app.db.rpc('soltar_contacto', { p_reserva: it.reserva.id }); toast('Lo soltaste: vuelve a la cola general y cualquiera puede tomarlo.'); refrescar(); } catch (e) { fallo(e); }
  };
  const repartir = async (it, usuario) => { try { await app.db.rpc('repartir_contacto', { p_usuario: usuario, p_celular: it.celular9, p_etiqueta: it.etiqueta, p_fuente: it.fuente, p_fuente_id: it.fuenteId || null, p_nombre: it.nombre }); toast('Guardado ✔ · contacto repartido.'); refrescar(); } catch (e) { fallo(e); } };
  const liberar = async (it) => { try { await app.db.rpc('liberar_contacto', { p_reserva: it.reserva.id }); toast('Reserva liberada.'); refrescar(); } catch (e) { fallo(e); } };
  const reasignar = async (it, usuario) => { try { if (it.candado) await app.db.rpc('reasignar_candado', { p_celular9: it.celular9, p_usuario: usuario }); else await app.db.rpc('reasignar_contacto', { p_reserva: it.reserva.id, p_usuario: usuario }); toast('Guardado ✔ · reasignado: se avisó a las dos personas.'); refrescar(); } catch (e) { fallo(e); } };
  const textoMensaje = (it) => { const m = msgDe(it.plantilla); return m ? completarPlantilla(mensajeConNombre(m.cuerpo, it.nombre), { params: P }) : ''; };
  const copiar = async (it) => { const t = textoMensaje(it); if (!t) return toast('No hay un texto para este paso.', 'error'); toast((await copyText(t)) ? 'Mensaje copiado, con el nombre ya puesto.' : 'No se pudo copiar. Selecciónalo y cópialo.', 'ok'); };
  const abrirWa = (it) => { const t = textoMensaje(it); window.open(enlaceSocio(it.celular9, t), '_blank', 'noopener'); };

  /** "Se inscribió o renovó": prospecto -> socio nuevo precargado; socio -> inscripción o pago. */
  async function seguirInscripcion(it) {
    if (it.fuente === 'member') return abrirRegistro('memberships', { prefill: { member_id: it.fuenteId, tipo: ['por_vencer', 'vencido'].includes(it.etiqueta) ? 'renovacion' : 'inscripcion_nueva' }, onDone: refrescar });
    if (['prospect', 'lead', 'pase'].includes(it.fuente)) {
      const [nombres, ...resto] = String(it.nombre).replace(/\s*\(demo\)\s*$/, '').split(' ');
      return abrirAltaSocio({ ref: await loadRef({ tablas: ['channels'], membresias: false, visitantes: false }), prefill: { nombres, apellidos: resto.join(' '), celular: it.celular9 }, onDone: async (m) => {
        try { if (it.fuente === 'prospect') await app.db.rpc('prospecto_se_inscribio', { p_prospect: it.fuenteId, p_member: m.id }); if (it.fuente === 'pase') await app.db.rpc('convertir_pase_en_socio', { p_celular: it.celular9, p_member: m.id }); } catch (e) { fallo(e); }
        refrescar();
      } });
    }
    refrescar();
  }
  async function convertirEnConsulta(it) { try { await app.db.rpc('convertir_contacto_en_consulta', { p_lead: it.fuenteId }); toast('Guardado ✔ · ahora es una consulta (cuenta cuando el administrador la apruebe).'); refrescar(); } catch (e) { fallo(e); } }

  function agregarContacto() {
    const canales = ref.catalogs.filter((c) => c.tipo === 'como_conocio' && c.activo).map((c) => ({ value: c.etiqueta, label: c.etiqueta }));
    openForm({
      title: 'Agregar contacto', size: 'lg', intro: 'Queda tuyo hasta que lo cierres o lo sueltes. No cuenta como consulta hasta que la persona responda: ahí usas "Convertir en consulta".',
      fields: [
        { name: 'nombre', label: 'Nombre', type: 'text', required: true, maxlength: 80 },
        { name: 'telefono', label: 'Celular (9 dígitos)', type: 'tel', required: true, maxlength: 20 },
        { name: 'tipo', label: 'Tipo de contacto', type: 'select', required: true, options: [{ value: 'tibio', label: 'Tibio: lo conozco y aceptó que le escriba' }, { value: 'externo', label: 'Externo: me lo pasó un socio u otra persona' }, ...(frios !== 'apagado' ? [{ value: 'frio', label: 'Frío: sin relación previa (con advertencia)' }] : [])],
          onChange: (v, c) => { c.show('consentimiento', v !== 'frio'); c.show('aviso_frio', v === 'frio'); } },
        { name: 'como_conocio', label: 'Cómo lo conociste', type: 'select', required: true, options: canales, help: 'Si no está en la lista, elige "Otro".' },
        { name: 'consentimiento', label: 'La persona aceptó que le escribamos (consentimiento)', type: 'checkbox', full: true },
        { name: 'aviso_frio', label: 'Contacto frío', type: 'custom', full: true, noSave: true, build: () => ({ el: h('div', { class: 'aviso-frio', role: 'note' }, h('strong', {}, '⚠ ' + ADVERTENCIA_FRIO), h('p', {}, frios === 'aprobar_antes' ? 'Antes del primer mensaje, el administrador debe aprobarlo. Es un solo intento: si no responde, no se insiste.' : 'Es un solo intento: si no responde, no se insiste. El administrador lo revisará después.')), get: () => null, set: () => {} }) },
        { name: 'notas', label: 'Notas (opcional)', type: 'textarea', rows: 2, full: true },
      ],
      afterBuild: (f) => { f.ctx.show('aviso_frio', false); },
      onSubmit: async (v) => {
        const dup = avisoDuplicado({ celular: v.telefono, nombre: v.nombre, items, inscritos, socios: ref.members, prospectos: datos.prospectos, pases: datos.pases, leads: datos.leads, yo });
        if (dup) { mostrarDuplicado(dup, v); throw new Error(dup.texto + (dup.confirmar ? ' ' + dup.confirmar : '')); }
        await app.db.rpc('agregar_contacto', { p: { ...v, consentimiento: v.tipo === 'frio' ? false : !!v.consentimiento } }); toast(v.tipo === 'frio' && frios === 'aprobar_antes' ? 'Guardado ✔ · el contacto frío espera la aprobación del administrador.' : 'Guardado ✔ · contacto agregado: es tuyo y está en "Los míos".'); refrescar(); },
    });
  }

  // ---------------------------------------------------------------- atención directa: alguien llega cuando no hay Recepción
  // Ronda 11: las personas del equipo salen de los PERFILES (apodo actual: si alguien cambia su apodo, aquí cambia solo); el catálogo solo aporta lo que no es una persona del equipo (Instructor, Otro...).
  const personasEquipo = app.perfiles.filter((p) => p.active).map((p) => ({ value: apodo(p), label: apodo(p), perfil: p.id })).filter((o) => o.value);
  const quienes = [...personasEquipo, ...ref.catalogs.filter((c) => c.tipo === 'atendido_por' && c.activo && !personasEquipo.some((o) => o.value.toLowerCase() === String(c.etiqueta).toLowerCase())).map((c) => ({ value: c.etiqueta, label: c.etiqueta }))];
  const perfilDeAtendido = (nombre) => personasEquipo.find((o) => o.value === nombre)?.perfil;
  /** Quién atendió, mostrado con el apodo ACTUAL del perfil (el texto guardado es el historial). */
  const atendidoPorActual = (r) => { const p = r && r.atendido_por_id ? app.perfiles.find((x) => x.id === r.atendido_por_id) : null; return (p && apodo(p)) || (r && r.atendido_por) || ''; };
  // Por defecto: la persona que inició sesión (su apodo en la lista de "Atendido por"); nada si no está en la lista. Los nombres salen de los perfiles, no del código.
  const quienPorDefecto = quienDeLaLista(quienes, app.perfiles.find((p) => p.id === yo) || app.profile);
  const resultadosAtencion = catalogo.map((c) => ({ value: c.clave, label: c.etiqueta }));   // ronda 16A: los nueve, también "Posponer hasta"
  const hechoAtencion = async (it, rr) => {
    toast(rr?.nota_cambio ? `Guardado ✔ · atendido. Aviso: ${rr.nota_cambio}.` : rr?.modo === 'atencion_directa' ? 'Guardado ✔ · atendido en persona: sale de la cola.' : 'Guardado ✔ · resultado registrado.');
    if (rr?.etiqueta && (rr.resultado === 'se_inscribio_renovo')) return seguirInscripcion(it);
    refrescar();
  };
  /** Botones del aviso de duplicado: "Atender ahora, vino al negocio" y "Ver en la cola" (la reserva no bloquea la atención en persona). */
  function mostrarDuplicado(dup, v) {
    setTimeout(() => {
      const caja = document.querySelector('.modal .form-error'); if (!caja || caja.querySelector('[data-duplicado-acciones]')) return; caja.querySelectorAll('button').forEach((b) => { b.hidden = true; });
      const cerrar = () => document.querySelector('.modal [aria-label="Cerrar"]')?.click();
      const c9 = dup.item?.celular9 || String(v.telefono).replace(/\D/g, '').slice(-9);
      caja.append(h('div', { class: 'btn-row', 'data-duplicado-acciones': '' },
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-duplicado-atender': '', onclick: () => { cerrar(); if (dup.item && !dup.item.inscrito) atenderAhora(dup.item); else visitaPresencial({ nombre: v.nombre, telefono: v.telefono }); } }, 'Atender ahora, vino al negocio'),
        h('a', { class: 'btn btn-sm', href: `#/cola?tab=todos&buscar=${encodeURIComponent(c9)}&foco=${c9}`, 'data-duplicado-ver': '', onclick: () => cerrar() }, 'Ver en la cola')));
    }, 0);
  }
  // Ronda 16A: UN solo flujo, "Atender ahora". Qué se pide de la fecha, la nota y el aviso del contacto frío salen de lib/atender.js (las mismas reglas de la base y de la demo).
  const efectoDe = (clave) => catalogo.find((c) => c.clave === clave)?.efecto || null;
  const miPerfil = app.perfiles.find((p) => p.id === yo) || app.profile;
  let sugeridaAntes = '';
  /** Al cambiar el resultado: muestra u oculta la fecha, le cambia el nombre, deja escrita la fecha sugerida (solo "No contestó") y avisa si un frío pasará a consulta. */
  const alCambiarResultado = (clave, c, frio) => {
    const ef = efectoDe(clave), regla = reglaFecha(clave, ef);
    c.show('fecha', regla !== 'ninguna'); c.setLabel('fecha', nombreFecha(clave, ef) + (regla === 'opcional' ? ' (opcional)' : ''));
    const sug = fechaSugerida(clave, hoy, P.dias_sugeridos_no_contesto ?? 2), actual = c.get('fecha');
    if (!actual || actual === sugeridaAntes) c.set('fecha', sug);
    sugeridaAntes = sug;
    c.setHelp('resultado', frio && RESULTADOS_QUE_CONVIERTEN.includes(clave) ? AVISO_FRIO_A_CONSULTA : '');
  };
  /** Los campos de "Cómo salió" que comparten Atender ahora y Visita presencial. Quien no es administrador figura siempre como él mismo (no puede elegir a otra persona). */
  const camposAtencion = (defecto, frio = false) => [
    esAdmin ? { name: 'atendido_por', label: 'Atendido por', type: 'select', required: true, options: quienes, default: quienPorDefecto }
      : { name: 'atendido_por', label: 'Atendido por', type: 'text', readonly: true, noSave: true, default: (miPerfil && apodo(miPerfil)) || 'Yo', help: 'Queda a tu nombre.' },
    { name: 'resultado', label: 'Cómo salió', type: 'select', required: true, options: resultadosAtencion, default: defecto, help: ' ', onChange: (v, c) => alCambiarResultado(v, c, frio) },
    { name: 'fecha', label: 'Fecha', type: 'date', min: hoy, validate: (val, out) => validarAtencion({ clave: out.resultado, efecto: efectoDe(out.resultado), fecha: val, nota: null, hoy }) },
    { name: 'nota', label: 'Nota (opcional)', type: 'textarea', rows: 2, maxlength: MAX_NOTA, full: true, help: `0/${MAX_NOTA}`, validate: (val) => (cuentaCaracteres(val) > MAX_NOTA ? `La nota admite hasta ${MAX_NOTA} caracteres (escribiste ${cuentaCaracteres(val)}).` : '') },
    ...(esAdmin ? [{ name: 'atribuido_a', label: 'Contar a favor de (opcional)', type: 'select', options: equipo.map((p) => ({ value: p.id, label: p.full_name.replace(' (demo)', '') })), full: true, help: 'Solo tú puedes atribuirlo a una persona de Recepción (cuenta en SUS metas).' }] : []),
  ];
  const armarAtencion = (f, defecto, frio = false) => {
    sugeridaAntes = ''; alCambiarResultado(defecto, f.ctx, frio);
    const caja = f.controls.get('nota')?.ctl; caja && caja.addEventListener('input', () => f.ctx.setHelp('nota', `${cuentaCaracteres(caja.value)}/${MAX_NOTA}`));
  };
  /** Lo que se manda a la base: resultado, fecha, nota y (solo el administrador) quién atendió. La base decide si es tu reserva, un contacto libre o de otra persona. */
  const datosAtencion = (v) => ({ resultado: v.resultado, fecha: v.fecha || undefined, nota: v.nota || undefined, ...(esAdmin ? { atendido_por: v.atendido_por, atendido_por_id: perfilDeAtendido(v.atendido_por) || undefined } : {}), atribuido_a: v.atribuido_a || undefined });
  const confirmarNoContactar = async (clave, nombre) => {
    if (efectoDe(clave) === 'no_contactar' && !(await confirmDialog({ title: 'Pidió no ser contactado', message: `${nombre} saldrá de toda cola y de toda campaña. Solo el administrador puede devolverlo. ¿Confirmas?`, danger: true, confirmLabel: 'Sí, no contactar' }))) throw new Error('No confirmaste, así que no se guardó nada.');
  };
  async function atenderAhora(it) {
    if (it.reserva && !it.mio && it.reserva.estado === 'activa' && !(await confirmDialog({ title: 'Atender ahora', message: `${it.reservadoPor || 'Otra persona'} lo tenía reservado. Si lo atiendes tú, su reserva se cierra como "Atendido por otra persona" y queda constancia. ¿Continuar?`, confirmLabel: 'Sí, atenderlo yo' }))) return;
    const frio = it.etiqueta === 'frio';
    openForm({ title: 'Atender ahora', intro: `${it.nombre} · ${celularBonito(it.celular9)}. Registra aquí cómo salió. No se le escribe antes de ${P.dias_sin_recontacto ?? 1} día(s) y no gasta el tope de mensajes de hoy.`, size: 'md',
      fields: camposAtencion('contesto_interesa', frio), afterBuild: (f) => armarAtencion(f, 'contesto_interesa', frio),
      onSubmit: async (v) => {
        await confirmarNoContactar(v.resultado, it.nombre);
        const rr = await app.db.rpc('tomar_contacto', { p_celular: it.celular9, p_etiqueta: it.etiqueta, p_fuente: it.fuente, p_fuente_id: it.fuenteId || null, p_nombre: it.nombre, p_modo: 'atencion_directa', p_datos: datosAtencion(v) });
        await hechoAtencion(it, { ...rr, resultado: v.resultado });
      } });
  }
  function visitaPresencial(pre = {}) {
    openForm({ title: 'Visita presencial', values: { nombre: pre.nombre || '', telefono: pre.telefono || '' }, intro: 'Para quien llega y no está en la cola. Si el celular ya existe en el sistema, se usa ese contacto; si no, se crea la consulta o a quien vino a probar.', size: 'lg',
      fields: [
        { name: 'nombre', label: 'Nombre', type: 'text', required: true, maxlength: 80 },
        { name: 'telefono', label: 'Celular (9 dígitos)', type: 'tel', required: true, maxlength: 20 },
        { name: 'tipo', label: 'Es', type: 'select', required: true, default: 'consulta', options: [{ value: 'consulta', label: 'Una consulta (preguntó y se fue)' }, { value: 'vino_a_probar', label: 'Vino a probar' }], onChange: (v, c) => c.show('tipo_visita', v === 'vino_a_probar') },
        { name: 'tipo_visita', label: 'Tipo de visita', type: 'select', default: 'visita_sin_clase', options: [{ value: 'visita_sin_clase', label: 'Visita sin clase' }, { value: 'clase_prueba', label: 'Clase de prueba' }, { value: 'pase_prueba_3_dias', label: 'Pase de prueba de 3 días' }], onChange: (v, c) => { c.show('trae_volante', v === 'pase_prueba_3_dias'); c.show('volante_amigo', v === 'pase_prueba_3_dias'); c.show('volante_de', v === 'pase_prueba_3_dias'); } },
        { name: 'trae_volante', label: 'Trae volante (el pase de prueba solo se entrega con volante)', type: 'checkbox', full: true },
        { name: 'volante_amigo', label: 'Se lo trajo un amigo', type: 'checkbox', full: true },
        { name: 'volante_de', label: 'Quién se lo trajo', type: 'text', maxlength: 120, full: true },
        ...camposAtencion('vino'),
      ],
      afterBuild: (f) => { f.ctx.show('tipo_visita', false); f.ctx.show('trae_volante', false); f.ctx.show('volante_amigo', false); f.ctx.show('volante_de', false); armarAtencion(f, 'vino'); },
      onSubmit: async (v) => {
        const c9 = celularBonito(v.telefono) && String(v.telefono).replace(/\D/g, '').slice(-9);
        const ya = items.find((i) => i.celular9 === c9);
        if (ya?.conPersona && !(await confirmDialog({ title: 'Visita presencial', message: `${ya.conPersona} lo tiene tomado. Se registra tu atención y se le avisa; el contacto sigue siendo suyo (solo cambia si el resultado lo cierra). ¿Continuar?`, confirmLabel: 'Sí, registrarla' }))) throw new Error('No confirmaste, así que no se guardó nada.');
        await confirmarNoContactar(v.resultado, v.nombre);
        const rr = await app.db.rpc('tomar_contacto', { p_celular: v.telefono, p_etiqueta: ya?.etiqueta || (v.tipo === 'vino_a_probar' ? 'tibio_probo' : 'tibio_consulto'), p_fuente: ya?.fuente || 'otro', p_fuente_id: ya?.fuenteId || null, p_nombre: v.nombre, p_modo: 'atencion_directa',
          p_datos: { ...datosAtencion(v), tipo: v.tipo, tipo_visita: v.tipo === 'vino_a_probar' ? v.tipo_visita : undefined, trae_volante: v.tipo === 'vino_a_probar' && v.tipo_visita === 'pase_prueba_3_dias' ? !!v.trae_volante : undefined, volante_amigo: v.tipo === 'vino_a_probar' && v.tipo_visita === 'pase_prueba_3_dias' && !!v.trae_volante ? !!v.volante_amigo : undefined, volante_de: v.volante_amigo ? v.volante_de || undefined : undefined, nombre: v.nombre } });
        await hechoAtencion(ya || { nombre: v.nombre, celular9: c9, fuente: 'prospect', fuenteId: rr?.fuente_id, etiqueta: rr?.etiqueta }, { ...rr, resultado: v.resultado });
      } });
  }
  /** Historial de un contacto: todas las atenciones con su fecha, quién, cómo salió, el próximo contacto y la nota (la más reciente primero). Todo el texto va como texto, nunca como HTML. */
  async function historial(it) {
    let lista = [];
    try { lista = await app.db.rpc('notas_contacto', { p_celular9: it.celular9 }); } catch (e) { return fallo(e); }
    const nombreRes = (k) => catalogo.find((c) => c.clave === k)?.etiqueta || k;
    openModal({ title: `Historial: ${it.nombre}`, size: 'md', content: h('div', { 'data-historial': it.celular9 }, h('p', { class: 'muted' }, `${celularBonito(it.celular9)}. Lo más reciente primero.`),
      lista.length ? h('ul', { class: 'historial-lista' }, lista.map((r) => h('li', { 'data-historial-fila': '' }, h('strong', {}, `${fmtDate(r.fecha)} · ${nombreRes(r.resultado)}`), h('div', { class: 'muted' }, `Atendió: ${r.autor}${r.proximo_contacto ? ' · Próximo: ' + fmtDay(r.proximo_contacto) : ''}${r.posponer_hasta ? ' · Pospuesto hasta ' + fmtDate(r.posponer_hasta) : ''}`), r.nota ? h('div', { class: 'historial-nota' }, '«', r.nota, '»') : null)))
        : h('p', {}, 'Todavía no hay atenciones registradas.')), actions: [{ label: 'Cerrar', variant: 'ghost' }] });
  }

  // ---------------------------------------------------------------- tabla de la cola
  // ronda 16B: el estado sale del CANDADO: tuyo ("Tuyo por hoy", "Pendiente por ti · dd/mm", "Atrasado desde dd/mm") o de otra persona ("Con [persona] desde dd/mm"). Todo el texto va con ícono (el color nunca es el único aviso).
  const ICONO_PROPIO = { tomado_hoy: '★ ', hoy: '◔ ', atrasado: '⚠ ', futuro: '◷ ', sin_fecha: '○ ' }, TONO_PROPIO = { tomado_hoy: 'info', hoy: 'amarillo', atrasado: 'rojo', futuro: 'info', sin_fecha: 'neutral' };
  const estadoCelda = (it) => {
    if (it.inscrito) return h('span', { 'data-inscrito': it.celular9 }, badge('✔ ' + it.bloqueo.motivo, 'verde'), esAdmin && it.inscrito.reservado_por ? h('div', { class: 'muted' }, `Estaba reservada por ${it.inscrito.reservado_por}`) : null);
    if (it.reserva?.modo === 'atencion_directa') return h('span', { 'data-atencion-directa': it.celular9 }, badge(`✔ Atendido por ${atendidoPorActual(it.reserva)} a las ${horaLima(it.reserva.atendido_en)}`, 'verde'), it.reserva.nota_cambio ? h('div', { class: 'muted' }, it.reserva.nota_cambio) : null, it.conPersona ? h('div', { class: 'muted' }, `Sigue con ${it.conPersona}`) : null);
    if (it.esperaAprobacion) return badge('⏳ Espera aprobación', 'amarillo');
    if (it.candado && it.conPersona) return h('span', { class: 'reservado', 'data-con': it.conPersona, 'data-reservado-por': it.conPersona }, badge(`🔒 Con ${it.conPersona} desde ${dmes(it.candado.tomado_en)}`, 'neutral'), esAdmin && it.candado.usuario_activo === false ? h('div', { class: 'muted' }, '⚠ Persona desactivada') : null);
    if (it.candado && it.mio) return h('span', { 'data-propio': it.propio.clave }, badge((ICONO_PROPIO[it.propio.clave] || '') + textoEstadoPropio(it.propio), TONO_PROPIO[it.propio.clave] || 'info'), it.hechoHoy ? h('div', { class: 'muted', 'data-hecho-hoy': it.celular9 }, '✔ hecho hoy') : null);
    if (it.candado) return h('span', { 'data-propio': 'escondido' }, badge('⏸ ' + (it.bloqueo?.motivo || 'Escondido'), 'neutral'), h('div', { class: 'muted' }, 'Es tuyo: vuelve a Los míos cuando termine'));
    if (it.reserva?.estado === 'trabajada') return badge(it.mio ? '✔ Hecho por ti' : `✔ Hecho por ${it.reservadoPor || 'otra persona'}`, 'verde');
    if (it.mio) return badge('★ Tuyo por hoy', 'info');
    if (it.reservadoPor) return h('span', { class: 'reservado', 'data-reservado-por': it.reservadoPor }, badge('🔒 Reservado por ' + it.reservadoPor, 'neutral'));
    if (it.bloqueo) return badge('⏸ ' + it.bloqueo.motivo, 'neutral');
    return badge('○ Libre', 'verde');
  };
  const reabrir = (it) => openForm({ title: 'Reabrir en la cola', intro: `${it.nombre} volverá a la cola. Queda en el historial quién, cuándo y por qué.`, fields: [{ name: 'motivo', label: 'Motivo (obligatorio)', type: 'text', required: true, maxlength: 200, help: 'Por ejemplo: inscripción mal hecha, o ya la estaba atendiendo otra persona.' }], submitLabel: 'Reabrir en la cola',
    onSubmit: async (v) => { await app.db.rpc('reabrir_cola_cierre', { p_cierre: it.inscrito.id, p_motivo: v.motivo }); toast('Guardado ✔ · vuelve a la cola.'); refrescar(); } });
  // ronda 16B: botones por fila. Libre: solo Tomar. Tuyo: Atender ahora (si toca: de hoy, atrasado, sin fecha o tomado hoy sin resultado), Copiar mensaje y Más (Abrir WhatsApp, Historial, Soltar). De otra persona: sin botones, solo se ve quién lo tiene.
  // El administrador ve en lo ajeno Reasignar, Soltar e Historial. Para atender a quien no está en la cola (visita presencial) queda el botón general "Visita presencial".
  const acciones = (it) => {
    if (it.inscrito) return esAdmin ? h('button', { type: 'button', class: 'btn btn-sm', 'data-reabrir-cola': it.celular9, onclick: () => reabrir(it) }, 'Reabrir en la cola') : h('span', { class: 'muted' }, 'Sin acciones');
    if (it.sinNumero) return h('span', { class: 'muted', 'data-sin-numero': it.fuenteId }, 'Sin acciones: pide el número y agrégalo en la ficha');   // ronda 13: sin número no hay reserva ni WhatsApp
    const out = [];
    const libre = !it.reserva && !it.candado && !it.bloqueo && !it.esperaAprobacion;
    if (libre) {
      out.push(h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-tomar': it.celular9, disabled: tope.llegoAlTope || !!topeMsg(it), title: tope.llegoAlTope ? MENSAJE_TOPE(tope.tope) : topeMsg(it) || 'Tomarlo: queda tuyo hasta que lo cierres o lo sueltes', onclick: () => tomar(it) }, 'Tomar'));
      if (esAdmin && equipo.length) out.push(h('select', { class: 'sel-sm', 'aria-label': 'Repartir a…', 'data-repartir': it.celular9, onchange: (e) => { if (e.target.value) repartir(it, e.target.value); } }, h('option', { value: '' }, 'Repartir a…'), equipo.map((p) => h('option', { value: p.id }, p.full_name.replace(' (demo)', '')))));
      return h('div', { class: 'btn-row' }, out);
    }
    const mioAbierto = it.mio && !it.bloqueo?.permanente && it.reserva?.estado !== 'trabajada' && !it.hechoHoy;   // lo tuyo que todavía se puede atender hoy
    const tocaAtender = botonesFila(it, { esAdmin, yo }).includes('atender');   // la regla vive en lib/cola.js (botonesFila) y la prueba unitaria la fija
    if (it.mio) {
      if (tocaAtender) out.push(h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-atender': it.celular9, title: 'Registra cómo salió: fecha, nota y resultado, en un solo paso', onclick: () => atenderAhora(it) }, 'Atender ahora'));
      out.push(h('button', { type: 'button', class: 'btn btn-sm', 'data-copiar': it.celular9, onclick: () => copiar(it) }, 'Copiar mensaje'));
      const mas = [menuItem('Abrir WhatsApp', () => abrirWa(it)), menuItem('Historial', () => historial(it))];
      if (mioAbierto && !tocaAtender) mas.push(menuItem('Atender ahora (adelantarlo)', () => atenderAhora(it)));
      if (it.fuente === 'lead' && (!it.lead?.prospect_id || it.etiqueta === 'frio')) mas.push(menuItem('Convertir en consulta', () => convertirEnConsulta(it)));
      if (['prospect', 'lead', 'pase'].includes(it.fuente)) mas.push(menuItem('Se inscribió', () => seguirInscripcion(it)));
      mas.push(menuItem('Soltar', () => soltar(it)));
      out.push(menuAcciones(mas, { label: 'Más' }));
    } else if (it.candado && it.candado.usuario_id === yo) {   // tuyo pero escondido (pospuesto o en pausa): solo el historial y Soltar
      out.push(menuAcciones([menuItem('Historial', () => historial(it)), menuItem('Soltar', () => soltar(it))], { label: 'Más' }));
    }
    if (esAdmin && (it.candado || it.reserva?.estado === 'activa')) {
      // el administrador: Reasignar, Soltar e Historial en lo ajeno (con candado) o la liberación y reasignación de una reserva suelta, como antes
      if (it.candado) out.push(h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-soltar-admin': it.celular9, onclick: () => soltar(it) }, 'Soltar'));
      else out.push(h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-liberar': it.celular9, onclick: () => liberar(it) }, 'Liberar'));
      const duenoId = it.candado?.usuario_id || it.reserva?.usuario_id;
      if (equipo.length) out.push(h('select', { class: 'sel-sm', 'aria-label': 'Reasignar a…', 'data-reasignar': it.celular9, onchange: (e) => { if (e.target.value) reasignar(it, e.target.value); } }, h('option', { value: '' }, 'Reasignar a…'), equipo.filter((p) => p.id !== duenoId).map((p) => h('option', { value: p.id }, p.full_name.replace(' (demo)', '')))));
      if (!it.mio) out.push(menuAcciones([menuItem('Historial', () => historial(it))], { label: 'Más' }));
    }
    return h('div', { class: 'btn-row' }, out);
  };
  // ronda 7: "Ir a la cola" de la alerta (por vencer en 3 días o menos y sin contactar) filtra a esas personas, baja a la lista y resalta sus filas
  const soloUrgentes = q.urgentes === '1';
  const baseFilas = filtrarCola(items, filtro, { filasSocios, hoy }).filter((r) => !soloUrgentes || esUrgente(r, hoy));
  // ronda 7: buscador por nombre, DNI o celular, junto con la pestaña activa (los inscritos solo aparecen al buscar en "Todos")
  const aplicarBusqueda = (txt) => (txt ? [...baseFilas.filter((i) => coincideBusqueda(i, txt, dnis)), ...(filtro === 'todos' ? inscritos.filter((i) => coincideBusqueda(i, txt, dnis)) : [])] : baseFilas);
  let filas = aplicarBusqueda(buscar);
  let buscarAhora = buscar;
  const tabla = () => dataTable({
    filaId: (r) => r.clave || r.celular9, rowClass: (r) => (soloUrgentes ? 'fila-resaltada fila-urgente' : ''),
    rows: filas, pageSize: 15, caption: 'Cola de contactos', codigo: (r) => r.nombre,
    empty: { get title() { return buscarAhora ? 'No hay coincidencias en esta pestaña' : filtro === 'mios' ? 'Todavía no tienes contactos' : 'No hay contactos en esta lista'; }, get action() { return buscarAhora && filtro !== 'todos' ? h('a', { class: 'btn', href: '#/cola?tab=todos&buscar=' + encodeURIComponent(buscarAhora), 'data-buscar-en-todos': '' }, 'Buscar en Todos') : null; }, text: 'Aparecen cuando alguien está por vencer, vencido, es ex socio, probó una clase, viene seguido con un pase de día o lo agregas con "Agregar contacto".', example: 'Rosa Quispe: por vencer en 3 días → "Copiar mensaje" y "Registrar resultado".' },
    columns: [
      { key: 'etiqueta', label: 'Etiqueta', valor: (r) => ETIQUETAS[r.etiqueta].prioridad, tipo: 'numero', render: (r) => h('div', {}, soloUrgentes ? h('div', { class: 'marca-vence', 'data-vence': r.celular9 }, h('span', { 'aria-hidden': 'true' }, '⏰ '), textoVence(r)) : null, etiquetaBadge(r.etiqueta), r.advertencia && h('div', { class: 'aviso-frio-mini' }, '⚠ ' + r.advertencia), r.sinConsentimientoNovedades && r.fuente === 'member' && h('span', { class: 'etq-mini', title: 'Sin consentimiento de novedades: solo avisos de su membresía', 'data-sin-novedades': '' }, 'Sin novedades')) },
      { key: 'nombre', label: 'Nombre y celular', class: 'col-nombre', render: (r) => h('div', {}, h('strong', {}, r.nombre), h('div', { class: 'muted' }, r.sinNumero ? SIN_NUMERO : celularBonito(r.celular9))) },
      { key: 'porQue', label: 'Por qué y último contacto', render: (r) => h('div', {}, r.porQue, h('div', { class: 'muted', 'data-ultimo': r.celular9 }, 'Último: ', r.ultimo ? `${fmtDate(r.ultimo.fecha)} · ${catalogo.find((c) => c.clave === r.ultimo.resultado)?.etiqueta || r.ultimo.resultado}` : 'nunca', r.ultimo?.nota ? ` · «${r.ultimo.nota}»` : '', r.ultimo?.proximo && r.candado ? ` · Próximo: ${fmtDay(r.ultimo.proximo)}` : '', r.ultimo?.hasta ? ` · Pospuesto hasta ${fmtDay(r.ultimo.hasta)}` : '')) },
      { key: 'paso', label: 'Siguiente paso', render: (r) => h('span', {}, r.paso, ' ', h('span', { class: 'muted nowrap' }, `(texto ${r.plantilla.replace('A', '')})`)) },
      { key: 'estado', label: 'Estado', class: 'col-estado', sortable: false, render: estadoCelda },
      { key: '_a', label: 'Acciones', class: 'col-acciones', sortable: false, render: acciones },
    ],
  });

  // ---------------------------------------------------------------- solo admin: aprobar fríos y lista No contactar
  const vistaFrios = () => {
    const lista = datos.leads.filter((l) => l.tipo === 'frio').sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
    return card('Contactos fríos: quién, cuándo y de dónde salió', h('p', { class: 'aviso-frio' }, '⚠ ' + ADVERTENCIA_FRIO + ` Modo actual: ${{ aprobar_antes: 'aprobar antes del primer mensaje', revisar_despues: 'revisar después', apagado: 'apagado' }[frios]} (se cambia en Ajustes).`),
      dataTable({ rows: lista, pageSize: 15, empty: { title: 'No hay contactos fríos', text: 'Aparecen cuando alguien los agrega con "Agregar contacto" (tipo frío).' }, columns: [
        { key: 'nombre', label: 'Nombre' }, { key: 'telefono', label: 'Celular', render: (l) => celularBonito(l.telefono) }, { key: 'como_conocio', label: 'De dónde salió' },
        { key: 'creado_por', label: 'Lo agregó', render: (l) => app.persona(l.creado_por) }, { key: 'creado_en', label: 'Cuándo', render: (l) => fmtDate(String(l.creado_en).slice(0, 10)), tipo: 'fecha' },
        { key: 'aprobacion', label: 'Estado', render: (l) => (l.no_insistir ? badge('✖ No insistir', 'neutral') : { pendiente: badge('⏳ Por aprobar', 'amarillo'), aprobado: badge('✔ Aprobado', 'verde'), rechazado: badge('✖ Rechazado', 'rojo') }[l.aprobacion] || l.aprobacion) },
        { key: '_a', label: '', sortable: false, render: (l) => (l.aprobacion === 'pendiente' ? h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-aprobar-frio': l.id, onclick: async () => { try { await app.db.rpc('aprobar_frio', { p_lead: l.id, p_aprobar: true }); toast('Guardado ✔ · contacto frío aprobado.'); refrescar(); } catch (e) { fallo(e); } } }, 'Aprobar'),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => { try { await app.db.rpc('aprobar_frio', { p_lead: l.id, p_aprobar: false }); toast('Contacto frío rechazado.'); refrescar(); } catch (e) { fallo(e); } } }, 'Rechazar')) : '') },
      ] }));
  };
  const vistaNoContactar = async () => {
    const lista = await app.db.list('no_contact');
    return card('No contactar', h('p', { class: 'muted' }, 'Quien pidió no ser contactado sale de toda cola y de toda campaña. Solo tú editas esta lista.'),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-nc-agregar': '', onclick: () => openForm({ title: 'Agregar a "No contactar"', fields: [{ name: 'celular9', label: 'Celular (9 dígitos)', type: 'tel', required: true }, { name: 'nombre', label: 'Nombre (opcional)', type: 'text' }, { name: 'motivo', label: 'Motivo (opcional)', type: 'text' }], onSubmit: async (v) => { const c = (String(v.celular9).replace(/\D/g, '').replace(/^51(?=\d{9}$)/, '')); if (!/^\d{9}$/.test(c)) throw new Error('El celular debe tener 9 dígitos.'); await app.db.insert('no_contact', { celular9: c, nombre: v.nombre, motivo: v.motivo }); toast('Guardado ✔'); refrescar(); } }) }, '+ Agregar')),
      dataTable({ rows: lista, pageSize: 20, empty: { title: 'La lista está vacía', text: 'Aquí aparece quien pidió no ser contactado.' }, columns: [
        { key: 'celular9', label: 'Celular', render: (r) => celularBonito(r.celular9) }, { key: 'nombre', label: 'Nombre' }, { key: 'motivo', label: 'Motivo' }, { key: 'agregado_en', label: 'Desde', render: (r) => fmtDate(String(r.agregado_en).slice(0, 10)) },
        { key: '_a', label: '', sortable: false, render: (r) => h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => { if (await confirmDialog({ title: 'Sacar de "No contactar"', message: 'Volverá a poder aparecer en la cola. ¿Seguro?', danger: true, confirmLabel: 'Sí, sacar' })) { try { await app.db.remove('no_contact', r.celular9); toast('Guardado ✔'); refrescar(); } catch (e) { fallo(e); } } } }, 'Sacar') },
      ] }));
  };
  const barraFiltro = soloUrgentes ? h('div', { class: 'barra-filtro', id: 'barra-filtro-cola', role: 'status' }, h('strong', {}, `Mostrando: por vencer en 3 días o menos y sin contactar (${filas.length})`), ' · ', h('a', { href: '#/cola?tab=por_vencer', class: 'btn btn-sm', 'data-quitar-filtro': '' }, 'Quitar filtro')) : null;
  if (q.foco && q.foco !== 'resultados' && !soloUrgentes) app.alMontar = (main) => { resaltarFoco(main.querySelector(`#cola-lista [data-fila-id="${CSS.escape(q.foco)}"]`), '◀ Aquí está'); };
  if (q.foco === 'resultados' && !soloUrgentes) app.alMontar = (main) => { resaltarFoco(main.querySelector('#resultados-contactos')?.closest('.card'), '◀ Resultados'); };
  if (soloUrgentes) app.alMontar = (main) => { const f = main.querySelector('#cola-lista tr[data-fila-id]'); const lista = main.querySelector('#cola-lista'); if (lista) lista.scrollIntoView({ block: 'start', behavior: 'auto' }); if (f) { f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); } };
  let cuerpo, nodoTabla = null;
  const resumenBusqueda = h('span', { class: 'muted', id: 'buscar-resumen', role: 'status' }, buscar ? `${filas.length} resultado${filas.length === 1 ? '' : 's'}` : '');
  const quitarBusqueda = h('button', { type: 'button', class: 'btn btn-sm', id: 'buscar-quitar', hidden: !buscar, onclick: () => { entrada.value = ''; entrada.dispatchEvent(new Event('input')); entrada.focus(); } }, 'Quitar búsqueda');
  const entrada = h('input', { type: 'search', id: 'buscar-cola', value: buscar, placeholder: 'Nombre, DNI o celular', autocomplete: 'off', 'aria-describedby': 'buscar-resumen' });
  entrada.addEventListener('input', () => {
    buscarAhora = entrada.value.trim(); filas = aplicarBusqueda(buscarAhora); if (nodoTabla) nodoTabla.redraw(filas);
    resumenBusqueda.textContent = buscarAhora ? `${filas.length} resultado${filas.length === 1 ? '' : 's'}` : ''; quitarBusqueda.hidden = !buscarAhora;
    const p = new URLSearchParams((location.hash.split('?')[1]) || ''); if (buscarAhora) p.set('buscar', buscarAhora); else p.delete('buscar'); history.replaceState(null, '', '#/cola' + (p.toString() ? '?' + p : ''));
  });
  const buscadorEl = h('div', { class: 'buscador-cola filters', role: 'search' }, h('div', { class: 'field' }, h('label', { for: 'buscar-cola' }, 'Buscar por nombre, DNI o celular'), entrada), resumenBusqueda, quitarBusqueda);
  if (filtro === '_frios' && esAdmin) cuerpo = vistaFrios();
  else if (filtro === '_nocontactar' && esAdmin) cuerpo = await vistaNoContactar();
  else { nodoTabla = tabla(); cuerpo = h('div', { id: 'cola-lista' }, barraFiltro, card(null, nodoTabla)); }

  const contar = (f) => filtrarCola(items, f, { filasSocios, hoy }).length;
  const atrasados = items.filter((i) => i.mio && i.propio?.clave === 'atrasado').length;
  // ronda 6: estado de la cola (admin) y resultados reales (cada persona los suyos; el admin todos)
  const estado = esAdmin ? tarjetaEstadoCola(app, { items, datos, equipo: app.perfiles.filter((p) => p.role === 'staff' && p.active) }) : null;
  const tarjetaRes = (filasRes) => tarjetaResultados(app, filasRes, { titulo: esAdmin ? 'Resultados de los contactos (todo el equipo)' : 'Mis resultados', ayuda: esAdmin ? 'Lo que pasó con los contactos que se trabajaron: sirve para decidir si subir o bajar el tope.' : 'Solo lo tuyo. Si pocos contestan, avisa al administrador antes de seguir.' });
  const resultados = bloqueDiferido();   // la tarjeta de resultados se pinta cuando llegan sus datos (salvo si se abrió con foco en ella: entonces se espera, para poder resaltarla al montar)
  if (q.foco === 'resultados') resultados.poner(tarjetaRes(await pResultados)); else pResultados.then((f) => resultados.poner(tarjetaRes(f)));
  return h('div', {},
    pageHeader('Cola de contactos', { subtitle: fmtDayLong(hoy), help: 'Una sola lista para todo el equipo. Toma un contacto ("Tomar") y es tuyo hasta que se cierre (se inscribe, no le interesa...) o lo sueltes: nadie más puede escribirle, aunque pasen los días. Lo tuyo está en "Los míos": "Pendiente por ti" con su fecha, o "Atrasado" si la fecha pasó. Copia el mensaje (ya trae el nombre), escríbele por WhatsApp y registra cómo salió con "Atender ahora". Si no lo vas a trabajar, suéltalo. Solo cuenta en tus 20 del día el contacto NUEVO que tomas; volver a atender uno que ya es tuyo no gasta cupo.',
      actions: [h('button', { type: 'button', class: 'btn', 'data-visita-presencial': '', onclick: visitaPresencial }, 'Visita presencial'), h('button', { type: 'button', class: 'btn btn-primary', 'data-agregar-contacto': '', onclick: agregarContacto }, '+ Agregar contacto')] }),
    ayudaItem('Los textos que se sugieren son los del Anexo A del informe; el nombre ya viene puesto.', '3.1'),
    h('p', { class: 'nota-tope', id: 'nota-tope', role: 'note' }, 'ℹ ' + NOTA_TOPE),
    h('div', { class: 'grid grid-3' },
      card('Contactos de hoy', h('p', { class: 'kpi-value', id: 'quedan-contactos' }, tope.sinTope ? `Llevas ${tope.usados}` : `Quedan ${tope.quedan} de ${tope.tope}`), h('p', { class: 'muted' }, tope.sinTope ? 'Sin tope: el administrador no tiene tope diario.' : `Llevas ${tope.usados} de ${tope.tope} (tu tope de hoy).${tope.llegoAlTope ? ' ' + MENSAJE_TOPE(tope.tope) : ''}`)),
      frios !== 'apagado' ? card('Contactos fríos de hoy', h('p', { class: 'kpi-value' }, `${friosUsados} de ${topeFrios}`), h('p', { class: 'muted' }, 'Sub-tope dentro del tope general. Un solo intento por contacto.')) : null,
      etiquetasConTope(P).length ? card('Tope por persona', h('div', { id: 'topes-persona' }, etiquetasConTope(P).filter((e) => topes[e]).map((e) => { const r = topes[e]; return h('div', { class: 'stat-row', 'data-tope': e },
        h('span', {}, `${ETIQUETAS[e].texto} · ${r.disponibles} disponibles hoy`, esAdmin ? h('div', { class: 'muted' }, equipo.map((p) => `${p.full_name.replace(' (demo)', '')}: ${r.personas[p.id] || 0}`).join(' · ')) : null),
        h('strong', {}, esAdmin ? `tope ${r.tope} por persona` : `llevas ${r.personas[yo] || 0} de ${r.tope}`)); })),
        h('p', { class: 'muted' }, `Cada persona puede tomar como máximo lo disponible de cada etiqueta dividido entre ${divisorReparto({ params: P, personas: datos.personas_activas ?? 2 })} (redondeado hacia arriba), para dejarles a las demás. Los seguimientos de contactos que ya tienes no gastan este cupo. El administrador puede repartir por encima.`)) : null,
      card('Tus contactos', h('p', { class: 'kpi-value', id: 'mios-total' }, String(items.filter((i) => i.mio).length)), h('p', { class: 'muted' }, `${items.filter((i) => i.mio && i.hechoHoy).length} con resultado registrado hoy.`), atrasados ? h('p', { class: 'alerta-cola', id: 'mios-atrasados', 'data-atrasados': String(atrasados) }, h('span', { 'aria-hidden': 'true' }, '⚠ '), h('strong', {}, `${atrasados} atrasado${atrasados === 1 ? '' : 's'}`), ' · pasó su fecha y siguen siendo tuyos') : null)),
    estado,
    resultados.nodo,
    buscadorEl,
    tabs(FILTROS_ADMIN.map(([k, l]) => [k, k.startsWith('_') ? l : k === 'mios' && atrasados ? `${l} (${contar(k)} · ⚠ ${atrasados} atrasado${atrasados === 1 ? '' : 's'})` : `${l} (${contar(k)})`]), filtro, go),
    cuerpo);
}
