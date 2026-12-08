// Ajustes (solo administrador): parámetros, equipo, metas por ola, canales, visibilidad por fila, respaldo e importación de CSV.
import { h, downloadText } from '../ui/dom.js';
import { pageHeader, card, tabs, dataTable, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { openModal, toast, friendlyError, confirmDialog } from '../ui/modal.js';
import { cronogramaTab, catalogosTab, importarTab, respaldoCsvCard } from './ajustes-extra.js';
import { metasOlaTab } from './ajustes-olas.js';
import { mensajeTab } from './ajustes-mensaje.js';
import { canalesTab } from './ajustes-canales.js';
import { equipoTab } from './ajustes-equipo.js';
import { toCSV, parseCSV } from '../lib/csv.js';
import { loadTables } from '../data/index.js';
import { TODAS } from '../data/meta.js';
import { fmtDate, fmtDateTime, diffDays, parseDMY, isISO, DOW } from '../lib/dates.js';
import { fmtSoles } from '../lib/money.js';
import { formatearNumero } from '../lib/whatsapp.js';
import { resaltarFoco } from '../ui/foco.js';

// Solo lo que el EQUIPO puede leer (lo demás está cerrado por la base: plan, entregables, proveedores, listas, informe, caja, metas).
const VIS = { messages: 'Mensajes y materiales', class_blocks: 'Clases del horario', class_types: 'Tipos de clase', channels: 'Canales (Cómo llegó)', opening_hours: 'Horario de atención', settings: 'Parámetros' };
const etiquetaFila = (r) => [r.codigo, r.titulo || r.nombre || r.necesidad || r.momento || r.perfil || r.etiqueta || (r.dia ? 'Día ' + r.dia : '')].filter(Boolean).join(' · ') || r.id;

export default async function ajustes(app, q) {
  if (q.tab === 'usuarios') q = { ...q, tab: 'equipo' };   // enlaces viejos a "Usuarios y roles"
  const tab = ['parametros', 'metas_ola', 'canales', 'equipo', 'mensaje', 'visibilidad', 'cronograma', 'catalogos', 'importar', 'respaldo'].includes(q.tab) ? q.tab : 'parametros';
  const go = (patch) => { const p = new URLSearchParams({ tab, ...patch }); location.hash = '#/ajustes?' + p; };
  let cuerpo;
  if (tab === 'parametros') cuerpo = await parametros(app, go, q);
  else if (tab === 'metas_ola') cuerpo = await metasOlaTab(app);
  else if (tab === 'canales') cuerpo = await canalesTab(app, q, go);
  else if (tab === 'equipo') cuerpo = await equipoTab(app);
  else if (tab === 'mensaje') cuerpo = await mensajeTab(app);
  else if (tab === 'visibilidad') cuerpo = await visibilidad(app, q, go);
  else if (tab === 'cronograma') cuerpo = await cronogramaTab(app);
  else if (tab === 'catalogos') cuerpo = await catalogosTab(app, q, go);
  else if (tab === 'importar') cuerpo = await importarTab(app);
  else cuerpo = await respaldo(app);
  const ult = app.params.ultimo_respaldo;
  const dias = ult ? diffDays(ult, app.hoy()) : null;
  return h('div', {}, pageHeader('Ajustes', { help: 'Todo lo que cambia el comportamiento de la herramienta se edita aquí, sin tocar código: parámetros (piso de precio, umbrales, aforo, número de WhatsApp, días por vencer), qué ve el dueño, usuarios y cargos, qué ve el equipo y el respaldo mensual.' }),
    app.params.whatsapp_confirmado !== true ? h('div', { class: 'alert alert-amarillo', role: 'alert', id: 'aviso-numero' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, 'El número de WhatsApp es provisional: no imprimir todavía'), h('p', {}, 'Mientras el dueño no lo confirme, todo enlace, volante, anuncio y guion lo muestra como "(provisional)". Cámbialo y márcalo como confirmado en el grupo Contacto.'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go({ tab: 'parametros', grupo: 'Contacto' }) }, 'Ir al grupo Contacto'))) : null,
    dias == null || dias > Number(app.params.dias_aviso_respaldo ?? 7) ? h('div', { class: 'alert alert-amarillo', role: 'alert' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, 'Descarga un respaldo'), h('p', {}, dias == null ? 'Todavía no descargaste ningún respaldo.' : `Tu último respaldo fue hace ${dias} días (${fmtDate(ult)}).`), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go({ tab: 'respaldo' }) }, 'Ir a respaldo'))) : null,
    tabs([['parametros', 'Parámetros'], ['metas_ola', 'Metas por ola'], ['canales', 'Canales'], ['equipo', 'Equipo'], ['mensaje', 'Mensaje automático'], ['visibilidad', 'Qué ve el equipo'], ['cronograma', 'Correr cronograma'], ['catalogos', 'Catálogos'], ['importar', 'Importar datos antiguos'], ['respaldo', 'Respaldo']], tab, (t) => go({ tab: t })), cuerpo);
}

// ----------------------------------------------------------------- parámetros
const DIAS_CORTO = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const OPCION_TXT = { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo', equipo: 'Todo el equipo junto', persona: 'Cada persona', aprobar_antes: 'Aprobar antes del primer mensaje', revisar_despues: 'Revisar después', apagado: 'Apagado (no se pueden agregar fríos)' };
const textoHorario = (v) => (Array.isArray(v) ? v.map((d) => `${DIAS_CORTO[d.dia].slice(0, 3)} ${d.cerrado ? 'cerrado' : `${d.abre}–${d.cierra}`}`).join(' · ') : '');
function campoDe(s) {
  const base = { name: 'valor', label: s.etiqueta, help: s.ayuda || undefined };
  if (s.tipo === 'opcion') return { ...base, type: 'select', required: true, options: (s.opciones || []).map((o) => ({ value: o, label: OPCION_TXT[o] || o })) };
  if (s.tipo === 'lista_numeros') return { ...base, type: 'text', help: (s.ayuda ? s.ayuda + ' ' : '') + 'Escríbelos separados por coma, por ejemplo: 3, 7.' };
  if (s.tipo === 'moneda') return { ...base, type: 'money', min: 0 };
  if (s.tipo === 'numero' || s.tipo === 'porcentaje') return { ...base, type: 'number', min: 0 };
  if (s.tipo === 'hora') return { ...base, type: 'time' };
  if (s.tipo === 'fecha') return { ...base, type: 'date' };
  if (s.tipo === 'booleano') return { ...base, type: 'checkbox' };
  return { ...base, type: 'text', maxlength: 200 };
}
const verValor = (s) => (s.tipo === 'horario' ? h('span', { class: 'horario-txt' }, textoHorario(s.valor)) : s.tipo === 'lista_numeros' ? (Array.isArray(s.valor) ? s.valor.join(', ') : '') : s.tipo === 'opcion' ? (OPCION_TXT[s.valor] || s.valor) : s.valor == null || s.valor === '' ? h('span', { class: 'muted' }, 'vacío (por definir)') : s.tipo === 'moneda' ? fmtSoles(s.valor, Number.isInteger(s.valor) ? 0 : 2) : s.tipo === 'porcentaje' ? s.valor + '%' : s.tipo === 'booleano' ? (s.valor ? 'Sí' : 'No') : s.tipo === 'fecha' ? fmtDate(s.valor) : s.clave === 'whatsapp_numero' ? formatearNumero(s.valor) : String(s.valor));
async function parametros(app, go, q = {}) {
  const rows = (await app.db.list('settings', { order: ['grupo', 'etiqueta'] })).filter((s) => s.clave !== 'mensaje_automatico_whatsapp');   // el mensaje automático tiene su propia pestaña
  const editarHorario = (s) => openForm({ title: 'Horario de atención por día', size: 'lg', intro: s.ayuda,
    fields: (s.valor || []).flatMap((d) => [{ type: 'section', label: DIAS_CORTO[d.dia] }, { name: `d${d.dia}_cerrado`, label: 'Cerrado todo el día', type: 'checkbox' }, { name: `d${d.dia}_abre`, label: 'Abre', type: 'time' }, { name: `d${d.dia}_cierra`, label: 'Cierra', type: 'time' }]),
    values: Object.fromEntries((s.valor || []).flatMap((d) => [[`d${d.dia}_cerrado`, !!d.cerrado], [`d${d.dia}_abre`, d.abre], [`d${d.dia}_cierra`, d.cierra]])),
    onSubmit: async (v) => {
      const nuevo = (s.valor || []).map((d) => ({ dia: d.dia, abre: v[`d${d.dia}_abre`] || d.abre, cierra: v[`d${d.dia}_cierra`] || d.cierra, cerrado: !!v[`d${d.dia}_cerrado`] }));
      for (const d of nuevo) if (!d.cerrado && d.cierra <= d.abre) throw new Error(`${DIAS_CORTO[d.dia]}: la hora de cierre debe ser después de la de apertura.`);
      await app.db.update('settings', s.id, { valor: nuevo }); await app.refreshParams(); toast('Guardado ✔ · horario de atención actualizado.'); app.route();
    } });
  const editar = (s) => s.tipo === 'horario' ? editarHorario(s) : openForm({ title: 'Editar parámetro', intro: s.ayuda, fields: [campoDe(s)], values: { valor: s.tipo === 'lista_numeros' ? (s.valor || []).join(', ') : s.valor }, onSubmit: async (v) => {
    let valor = v.valor; if (s.tipo === 'booleano') valor = !!valor;
    if (s.tipo === 'lista_numeros') { valor = String(v.valor || '').split(/[,;\s]+/).filter(Boolean).map(Number); if (!valor.length || valor.some((n) => !Number.isInteger(n) || n < 0)) throw new Error('Escribe números enteros separados por coma, por ejemplo 3, 7.'); }
    if (/^exigir_2fa_/.test(s.clave) && valor !== s.valor && !(await confirmDialog({ title: 'Cuidado: puedes bloquearte', message: valor ? 'Al activar la verificación en dos pasos, tu sesión actual solo podrá leer datos después de cerrar sesión y entrar con el código de la app autenticadora. Si pierdes el teléfono, hay que resolverlo desde Supabase (no hay códigos de recuperación).' : 'Al apagarla, esa cuenta entra solo con contraseña y la base de datos ya no pedirá el segundo paso.', confirmLabel: 'Sí, cambiarlo' }))) throw new Error('Cancelado.');
    await app.db.update('settings', s.id, { valor }); await app.refreshParams(); toast('Guardado ✔ · parámetro actualizado.'); app.route(); } });
  const vis = async (s, on) => { try { await app.db.update('settings', s.id, { staff_visible: on }); toast('Guardado ✔ · visibilidad cambiada.'); } catch (e) { toast(friendlyError(e), 'error'); } };
  if (q.foco) app.alMontar = (main) => { resaltarFoco(main.querySelector(`[data-fila-id="${CSS.escape(q.foco)}"]`), '◀ Este ajuste'); };
  const grupos = [...new Set(rows.map((r) => r.grupo))].sort((a, b) => (a === q.grupo ? -1 : b === q.grupo ? 1 : 0));
  return h('div', {}, grupos.map((g) => card(g, dataTable({ rows: rows.filter((r) => r.grupo === g), pageSize: 50, dense: true, filaId: (s) => s.clave, columns: [
    { key: 'etiqueta', label: 'Parámetro', render: (s) => h('div', {}, h('strong', {}, s.etiqueta), s.supuesto && h('span', { class: 'badge badge-supuesto', style: { marginLeft: '.4rem' } }, 'supuesto'), s.ayuda && h('div', { class: 'muted' }, s.ayuda)) },
    { key: 'valor', label: 'Valor', sortable: false, render: verValor }, { key: 'v', label: 'Lo ve el equipo', sortable: false, render: (s) => h('input', { type: 'checkbox', checked: s.staff_visible, 'aria-label': 'Visible para el equipo: ' + s.etiqueta, onchange: (e) => vis(s, e.target.checked) }) },
    { key: 'a', label: '', sortable: false, class: 'right', render: (s) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editar(s) }, 'Editar') }] }))));
}

// ----------------------------------------------------------------- visibilidad
async function visibilidad(app, q, go) {
  const tabla = VIS[q.t] ? q.t : 'messages';
  const rows = await app.db.list(tabla);
  const set = async (r, on) => { try { await app.db.update(tabla, r.id, { staff_visible: on }); } catch (e) { toast(friendlyError(e), 'error'); } };
  const todo = async (on) => { try { for (const r of rows) if (r.staff_visible !== on) await app.db.update(tabla, r.id, { staff_visible: on }); toast('Listo.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  return card('Qué ve el equipo, fila por fila', h('p', { class: 'muted' }, 'El equipo (Recepción y Comercial) NO ve el plan de trabajo, entregables, proveedores, listas, informe, flujo de caja, metas, decisiones ni márgenes: la base de datos se lo cierra. Solo ve sus propias tareas asignadas, las ofertas activas y, de esta lista, lo que marques como visible. Un cambio aquí se aplica en el acto.'),
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'vt' }, 'Tabla'), h('select', { id: 'vt', onchange: (e) => go({ tab: 'visibilidad', t: e.target.value }) }, Object.entries(VIS).map(([k, l]) => h('option', { value: k, selected: k === tabla }, l)))),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => todo(true) }, 'Mostrar todo'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => todo(false) }, 'Ocultar todo')),
    dataTable({ rows, pageSize: 25, dense: true, columns: [{ key: 'x', label: 'Fila', sortable: false, render: etiquetaFila }, { key: 'staff_visible', label: 'Visible para el equipo', sortable: false, render: (r) => h('input', { type: 'checkbox', checked: r.staff_visible, 'aria-label': 'Visible: ' + etiquetaFila(r), onchange: (e) => set(r, e.target.checked) }) }] }));
}

// ----------------------------------------------------------------- respaldo e importación
/** Ronda 8: estado del respaldo automático al Drive de la cuenta exclusiva (se programa ahora y queda APAGADO hasta producción). Solo muestra; los interruptores se cambian en Parámetros. */
async function respaldoAutomaticoCard(app) {
  const corridas = await app.db.list('backup_runs', { order: [['creado_en', 'desc']] }).catch(() => []);
  const bloque = (tipo, titulo, activo, nota) => {
    const hechas = corridas.filter((c) => c.tipo === tipo && c.resultado !== 'omitido'), ult = hechas[0];
    const kb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    return h('div', { class: 'respaldo-auto', 'data-respaldo-auto': tipo },
      h('h3', {}, titulo),
      h('p', { class: ['frase-estado', activo ? 'estado-verde' : 'estado-amarillo'], 'data-estado-respaldo': activo ? 'encendido' : 'apagado' }, h('span', { 'aria-hidden': 'true' }, activo ? '● ' : '■ '), h('strong', {}, activo ? 'Encendido' : 'Apagado: se activa al pasar a producción')),
      h('p', { class: 'muted' }, nota),
      ult ? h('p', { 'data-ultimo-respaldo': tipo }, h('strong', {}, 'Último respaldo: '), fmtDateTime(ult.creado_en), ' · ', ult.resultado === 'ok' ? h('span', {}, '✔ Se guardó', ult.bytes ? ` (${kb(ult.bytes)})` : '') : h('span', { class: 'trend-down' }, '⚠ Falló: ', ult.mensaje || 'sin detalle'))
        : h('p', { class: 'muted', 'data-ultimo-respaldo': tipo }, 'Todavía no hay respaldos automáticos.'));
  };
  return card('Respaldo automático al Drive (cuenta exclusiva)',
    h('p', { class: 'muted' }, 'Cada día se guarda una copia cifrada de los datos (se conservan las últimas 30) y, si lo activas, cada mes otra de las fotos (las últimas 3). Hoy está programado pero apagado: se enciende al pasar a producción. Mientras esté apagado no se ejecuta nada ni se pide ninguna credencial. Los archivos contienen datos personales (DNI y celulares): protege esa cuenta con verificación en dos pasos.'),
    h('div', { class: 'grid grid-2' },
      bloque('datos', 'Datos (principal, diario)', app.params.respaldo_activo === true, 'Socios, registros, ventas, cola, tareas, entregables, ajustes, historiales, usuarios y cargos.'),
      bloque('fotos', 'Fotos (secundario, mensual y opcional)', app.params.respaldo_fotos_activo === true, 'Las fotos de evidencia y de las hojas de conteo.')),
    h('div', { class: 'btn-row' }, h('a', { class: 'btn', href: '#/ajustes?tab=parametros&grupo=Respaldo&foco=respaldo_activo', 'data-ir-interruptores-respaldo': '' }, 'Ver los interruptores'), h('span', { class: 'muted' }, 'Guía: docs/RESPALDO.md (crear la cuenta y la carpeta de Drive, configurar los secretos, activar y restaurar).')));
}
async function respaldo(app) {
  const marcar = async () => { const s = (await app.db.list('settings')).find((x) => x.clave === 'ultimo_respaldo'); if (s) await app.db.update('settings', s.id, { valor: app.hoy() }); await app.refreshParams(); };
  const todas = TODAS.filter((t) => t !== 'audit_log' || true);
  const json = async () => {
    try { const out = { exportado: new Date().toISOString(), version: 1, tablas: {} }; for (const t of todas) out.tablas[t] = await app.db.list(t); downloadText(`respaldo-crm-demo-${app.hoy()}.json`, JSON.stringify(out, null, 2), 'application/json'); await marcar(); toast('Respaldo descargado.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); }
  };
  const csvTabla = async (t) => { try { const rows = await app.db.list(t); const cols = rows.length ? Object.keys(rows[0]).map((key) => ({ key })) : [{ key: 'id' }]; downloadText(`${t}-${app.hoy()}.csv`, toCSV(rows, cols), 'text/csv;charset=utf-8'); await marcar(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const sel = h('select', { id: 'rt' }, todas.map((t) => h('option', { value: t }, t)));
  return h('div', {},
    await respaldoAutomaticoCard(app),
    respaldoCsvCard(app, marcar),
    card('Respaldo', h('p', { class: 'muted' }, 'Descarga una copia de todos los datos. Hazlo cada mes (y cada semana si el plan gratuito pausa el proyecto). Guárdala fuera de esta carpeta, por ejemplo en tu correo o en la nube.'),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-json', onclick: json }, 'Descargar todo (JSON)'), h('div', { class: 'inline-field' }, h('label', { for: 'rt' }, 'o una tabla en CSV:'), sel, h('button', { type: 'button', class: 'btn', onclick: () => csvTabla(sel.value) }, 'Descargar CSV'))),
      h('p', { class: 'muted' }, app.params.ultimo_respaldo ? 'Último respaldo: ' + fmtDate(app.params.ultimo_respaldo) : 'Aún no hay respaldo.')),
    card('Importar CSV', h('p', { class: 'muted' }, 'Sirve para cargar tareas o clases del horario desde una hoja de Excel guardada como CSV. Primero descarga la plantilla, llénala y súbela. Se revisa todo antes de guardar y puedes cancelar.'),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', onclick: () => importar(app, 'tasks') }, 'Importar tareas'), h('button', { type: 'button', class: 'btn', onclick: () => importar(app, 'class_blocks') }, 'Importar horario de clases'))));
}

const PLANTILLAS = {
  tasks: { cols: ['codigo', 'titulo', 'ola', 'frente', 'fecha_inicio', 'fecha_limite', 'responsable', 'rol_sugerido', 'entregable', 'listo_cuando', 'estado'], ejemplo: ['9.9-01', 'Ejemplo de tarea', 'Noviembre', 'Medición', '21/03/2026', '20/03/2026', '', 'Recepción', 'Hoja al día', 'Dos días llenos', 'pendiente'] },
  class_blocks: { cols: ['clase', 'dia', 'hora_inicio', 'hora_fin', 'instructor', 'cupo', 'activa'], ejemplo: ['Clase grupal', 'martes', '10:00', '11:00', '', '20', 'si'] },
};
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const fecha = (s) => (!s ? null : isISO(s) ? s : parseDMY(s));
async function importar(app, tabla) {
  const T = PLANTILLAS[tabla];
  const file = h('input', { type: 'file', accept: '.csv,text/csv', id: 'imp-file' });
  const salida = h('div', {});
  let listas = [];
  const analizar = async () => {
    salida.replaceChildren();
    const f = file.files[0]; if (!f) return;
    const { headers, rows } = parseCSV(await f.text());
    const falta = T.cols.filter((c) => !headers.includes(c) && !(['responsable', 'rol_sugerido', 'entregable', 'listo_cuando', 'fecha_inicio', 'estado', 'instructor', 'cupo', 'activa'].includes(c)));
    if (falta.length) { salida.append(h('div', { class: 'form-error' }, 'Faltan columnas: ' + falta.join(', '))); return; }
    const ref = await loadTables(app.db, tabla === 'tasks' ? { waves: {}, fronts: {}, tasks: {} } : { class_types: {}, class_blocks: {} });
    const errores = []; listas = [];
    rows.forEach((r, i) => {
      const n = i + 2;
      if (tabla === 'tasks') {
        if (!r.codigo || !r.titulo) return errores.push(`Fila ${n}: faltan código o título.`);
        if (ref.tasks.some((t) => t.codigo === r.codigo) || listas.some((t) => t.codigo === r.codigo)) return errores.push(`Fila ${n}: el código ${r.codigo} ya existe.`);
        const w = ref.waves.find((x) => norm(x.nombre) === norm(r.ola)), fr = ref.fronts.find((x) => norm(x.nombre) === norm(r.frente)), pr = app.perfiles.find((p) => norm(p.full_name) === norm(r.responsable) && r.responsable);
        const fl = fecha(r.fecha_limite), fi = fecha(r.fecha_inicio);
        if (r.fecha_limite && !fl) return errores.push(`Fila ${n}: fecha límite no válida (usa dd/mm/aaaa).`);
        if (r.ola && !w) return errores.push(`Fila ${n}: la ola "${r.ola}" no existe.`);
        if (r.frente && !fr) return errores.push(`Fila ${n}: el frente "${r.frente}" no existe.`);
        const est = r.estado ? norm(r.estado).replace(' ', '_') : 'pendiente';
        if (!['pendiente', 'en_curso', 'hecho', 'bloqueado'].includes(est)) return errores.push(`Fila ${n}: estado no válido.`);
        listas.push({ codigo: r.codigo, titulo: r.titulo, wave_id: w?.id || null, front_id: fr?.id || null, fecha_inicio: fi || fl, fecha_limite: fl, responsable_id: pr?.id || null, rol_sugerido: r.rol_sugerido || null, entregable: r.entregable || null, listo_cuando: r.listo_cuando || null, estado: est, orden: ref.tasks.length + listas.length + 1 });
      } else {
        const t = ref.class_types.find((x) => norm(x.nombre) === norm(r.clase));
        if (!t) return errores.push(`Fila ${n}: el tipo de clase "${r.clase}" no existe (créalo antes en Horario de clases).`);
        const d = /^[1-7]$/.test(r.dia) ? Number(r.dia) : DOW.findIndex((x) => norm(x) === norm(r.dia));
        if (r.dia && !(d >= 1 && d <= 7)) return errores.push(`Fila ${n}: día no válido.`);
        const activa = !['no', '0', 'false'].includes(norm(r.activa));
        if (activa && (!d || !r.hora_inicio || !r.hora_fin)) return errores.push(`Fila ${n}: una clase activa necesita día y horas.`);
        listas.push({ class_type_id: t.id, dia: d >= 1 ? d : null, hora_inicio: r.hora_inicio || null, hora_fin: r.hora_fin || null, instructor: r.instructor || null, cupo: r.cupo ? Number(r.cupo) : null, activa, staff_visible: true });
      }
    });
    salida.append(h('p', {}, h('strong', {}, `${listas.length} fila(s) listas para guardar`), errores.length ? ` · ${errores.length} con errores (no se guardarán):` : '.'), errores.length ? h('ul', {}, errores.slice(0, 15).map((e) => h('li', { class: 'trend-down' }, e))) : null);
  };
  file.addEventListener('change', analizar);
  const m = openModal({ title: tabla === 'tasks' ? 'Importar tareas desde CSV' : 'Importar horario desde CSV', size: 'lg',
    content: h('div', {}, h('p', {}, 'Columnas: ', h('code', {}, T.cols.join(', '))), h('p', { class: 'muted' }, 'Las fechas van como dd/mm/aaaa. "ola", "frente" y "responsable" se escriben igual que en la herramienta.'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadText(`plantilla-${tabla}.csv`, toCSV([Object.fromEntries(T.cols.map((c, i) => [c, T.ejemplo[i]]))], T.cols.map((key) => ({ key }))), 'text/csv;charset=utf-8') }, 'Descargar plantilla'), h('div', { class: 'field', style: { marginTop: '.75rem' } }, h('label', { for: 'imp-file' }, 'Archivo CSV'), file), salida),
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Guardar las filas válidas', variant: 'primary', onClick: async (close) => { if (!listas.length) { toast('No hay filas válidas para guardar.', 'error'); return; } try { await app.db.insert(tabla, listas); toast(`Guardado ✔ · ${listas.length} fila(s) importadas.`); close(); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } } }] });
  return m;
}
