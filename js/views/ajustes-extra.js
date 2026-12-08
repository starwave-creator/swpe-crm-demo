// Ajustes (solo admin), pestañas de la ronda 4: Correr cronograma, Catálogos, Importar datos antiguos y Respaldo completo en CSV.
import { h, downloadText } from '../ui/dom.js';
import { card, dataTable, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { crudTable } from '../ui/crud.js';
import { openModal, toast, confirmDialog, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { TABLAS_RESPALDO } from '../data/meta.js';
import { toCSV } from '../lib/csv.js';
import { fmtDate, fmtDateTime, tsToISO, diffDays } from '../lib/dates.js';
import { planCorrimiento, cambiosParaServidor, avisoFinDeSemana } from '../lib/cronograma.js';
import { PLANTILLAS_IMPORTAR, plantillaCSV, analizarSocios, analizarPases, analizarProspectos, csvErrores } from '../lib/importar.js';
import { celular9 } from '../lib/celular.js';
import { ESTADOS } from '../lib/socios.js';
import { ayudaItem } from './_common.js';
import { tarjetaPapel } from './_papel.js';

const fallo = (e) => toast(friendlyError(e), 'error');
const nombreTabla = { tasks: 'Tarea', deliverables: 'Entregable', gates: 'Puerta', decisions: 'Decisión', suppliers: 'Proveedor', settings: 'Ajuste de fecha' };

// ================================================================ CORRER CRONOGRAMA
export async function cronogramaTab(app) {
  const D = await loadTables(app.db, { tasks: {}, deliverables: {}, gates: {}, gate_items: {}, decisions: {}, suppliers: {}, settings: {}, schedule_shifts: { order: [['en', 'desc']] } });
  const dias = h('input', { id: 'cr-dias', type: 'number', step: 1, value: 2, 'aria-label': 'Días a correr' });
  const salida = h('div', { id: 'cr-vista' });
  const params = app.params;
  const ultimo = D.schedule_shifts[0];
  const tabla = (cambios) => dataTable({ rows: cambios, pageSize: 100, dense: true, caption: 'Vista previa del corrimiento', codigo: (c) => c.codigo, columns: [
    { key: 'tabla', label: 'Qué', valor: (c) => nombreTabla[c.tabla], render: (c) => nombreTabla[c.tabla] }, { key: 'codigo', label: 'Código', render: (c) => c.codigo || '—', nowrap: true },
    { key: 'etiqueta', label: 'Detalle', render: (c) => c.etiqueta, sortable: false }, { key: 'campo', label: 'Fecha', render: (c) => ({ fecha_inicio: 'desde', fecha_limite: 'límite', fecha: 'puerta', se_necesita_el: 'se necesita el', pedir_antes_el: 'pedir antes del', valor: 'ajuste' }[c.campo] || c.campo), sortable: false },
    { key: 'antes', label: 'Antes', tipo: 'fecha', render: (c) => fmtDate(c.antes), nowrap: true }, { key: 'ahora', label: 'Ahora', tipo: 'fecha', render: (c) => fmtDate(c.ahora), nowrap: true },
    { key: 'ancla', label: 'Tipo', sortable: false, render: () => badge('↔ Se corre', 'info') },
    { key: 'finDeSemana', label: 'Aviso', render: (c) => (c.finDeSemana ? badge('⚠ Cae ' + c.finDeSemana, 'amarillo') : ''), valor: (c) => c.finDeSemana || '', tipo: 'texto' }] });

  const vistaPrevia = () => {
    salida.replaceChildren();
    const n = Number(dias.value);
    const plan = planCorrimiento({ dias: n, tareas: D.tasks, entregables: D.deliverables, puertas: D.gates, puertasItems: D.gate_items, decisiones: D.decisions, proveedores: D.suppliers, ajustes: D.settings });
    if (plan.error) { salida.append(h('p', { class: 'form-error', role: 'alert' }, plan.error)); return; }
    const fin = plan.cambios.filter((c) => c.finDeSemana).length;
    salida.append(h('div', { class: 'cr-resumen' },
      h('p', { id: 'cr-resumen' }, h('strong', {}, `${plan.cambios.length} fecha(s) se moverían ${n > 0 ? '+' : ''}${n} día(s)`), ` · ${plan.omitidas.fijas} fija(s) no se tocan · ${plan.omitidas.hechas} ya hecha(s) no se tocan.`, fin ? h('span', { class: 'trend-down' }, ` ⚠ ${fin} cae(n) en sábado o domingo.`) : ''),
      plan.cambios.length ? tabla(plan.cambios) : h('p', { class: 'muted' }, 'No hay nada para mover.'),
      h('div', { class: 'btn-row', style: { marginTop: '.6rem' } },
        h('button', { type: 'button', class: 'btn btn-primary', id: 'cr-confirmar', disabled: !plan.cambios.length, onclick: async () => {
          if (!(await confirmDialog({ title: 'Correr el cronograma', message: `Se moverán ${plan.cambios.length} fecha(s) ${n > 0 ? 'hacia adelante' : 'hacia atrás'} ${Math.abs(n)} día(s). Las olas y todo lo atado a ellas no se mueven. Podrás deshacerlo (solo el último corrimiento). ¿Confirmas?`, confirmLabel: 'Sí, correr el cronograma' }))) return;
          try { await app.db.rpc('aplicar_corrimiento', { p_dias: n, p_cambios: cambiosParaServidor(plan.cambios) }); await app.refreshParams(); toast('Guardado ✔ · cronograma corrido.'); app.route(); } catch (e) { fallo(e); }
        } }, `Confirmar: correr ${n > 0 ? '+' : ''}${n} día(s)`),
        h('button', { type: 'button', class: 'btn', onclick: () => salida.replaceChildren() }, 'Cancelar'))));
  };
  const deshacer = async () => {
    if (!ultimo || ultimo.deshecho_en) return;
    if (!(await confirmDialog({ title: 'Deshacer el último corrimiento', message: 'Se devuelven las fechas anteriores solo de las filas que nadie editó a mano después. Las que sí cambiaron se listan como conflicto y no se tocan.', confirmLabel: 'Sí, deshacer' }))) return;
    try {
      const r = await app.db.rpc('deshacer_corrimiento'); await app.refreshParams();
      const m = openModal({ title: 'Corrimiento deshecho', size: 'md', content: h('div', {}, h('p', { id: 'cr-deshecho' }, h('strong', {}, `${r.revertidos} fecha(s) volvieron a su valor anterior.`)),
        r.conflictos.length ? h('div', {}, h('p', { class: 'trend-down' }, `${r.conflictos.length} no se tocaron porque se editaron después:`), h('ul', {}, r.conflictos.map((c) => h('li', {}, `${nombreTabla[c.tabla]} ${c.codigo || ''}: quedó en ${fmtDate(c.ahora)} (el corrimiento la había dejado en esa fecha).`)))) : h('p', { class: 'muted' }, 'Sin conflictos.')), actions: [{ label: 'Entendido', variant: 'primary' }], onClose: () => app.route() });
      return m;
    } catch (e) { fallo(e); }
  };
  const nombrePers = (id) => app.persona(id) || 'alguien';
  return h('div', {},
    card('Correr cronograma', h('p', { class: 'muted' }, 'Todo lo que depende del arranque se corre los días que indiques. Las olas y todo lo atado a ellas quedan fijos. Solo se mueven las filas "Se corre" que no están terminadas. Los compromisos del plan solo se mueven por aquí.'),
      ayudaItem('El informe fija las olas y las puertas 2, 3 y 4; lo demás se corre si la reunión de decisiones se retrasa.', '1.4'),
      h('p', {}, h('strong', {}, 'Fecha de arranque actual: '), h('span', { id: 'cr-arranque' }, fmtDate(params.fecha_arranque))),
      h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'cr-dias' }, 'Días a correr (positivo o negativo)'), dias), h('div', { class: 'field' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-primary', id: 'cr-ver', onclick: vistaPrevia }, 'Ver vista previa'))), salida),
    card('Historial de corrimientos', h('p', { class: 'muted' }, 'Queda constancia de quién, cuándo, cuántos días y qué fechas cambiaron. El historial no se edita.'),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', id: 'cr-deshacer', disabled: !ultimo || !!ultimo.deshecho_en, onclick: deshacer, title: 'Solo se puede deshacer el último corrimiento' }, 'Deshacer último corrimiento')),
      dataTable({ rows: D.schedule_shifts, pageSize: 10, empty: { title: 'Todavía no se corrió el cronograma', text: 'Cuando lo hagas, aparecerá aquí.' }, columns: [
        { key: 'en', label: 'Cuándo', tipo: 'fecha', render: (r) => fmtDateTime(r.en), nowrap: true }, { key: 'hecho_por', label: 'Quién', render: (r) => nombrePers(r.hecho_por) }, { key: 'dias', label: 'Días', tipo: 'numero', render: (r) => (r.dias > 0 ? '+' : '') + r.dias },
        { key: 'n', label: 'Fechas', sortable: false, render: (r) => String((r.cambios || []).length) }, { key: 'estado', label: 'Estado', sortable: false, render: (r) => (r.deshecho_en ? badge('↺ Deshecho el ' + fmtDate(tsToISO(r.deshecho_en)), 'neutral') : badge('✔ Vigente', 'verde')) },
        { key: 'det', label: 'Detalle', sortable: false, render: (r) => h('details', {}, h('summary', {}, 'Ver fechas'), h('ul', {}, (r.cambios || []).slice(0, 60).map((c) => h('li', {}, `${nombreTabla[c.tabla]} ${c.codigo || ''}: ${fmtDate(c.antes)} → ${fmtDate(c.ahora)}`)), (r.cambios || []).length > 60 ? h('li', { class: 'muted' }, `y ${(r.cambios || []).length - 60} más`) : null)) }] })));
}

// ================================================================ CATÁLOGOS
const TIPOS_CAT = { como_conocio: 'Cómo lo conoció (contactos agregados)', clase_probada: 'Clases probadas (prospectos que vinieron a probar)', resultado_contacto: 'Resultados de un contacto (cola)', atendido_por: 'Quién atendió una visita presencial' };
export async function catalogosTab(app, q, go) {
  const tipo = TIPOS_CAT[q.cat] ? q.cat : 'como_conocio';
  const rows = (await app.db.list('catalogs', { order: ['orden'] })).filter((c) => c.tipo === tipo);
  const clave = (t) => String(t).trim();
  const tabla = crudTable({
    table: 'catalogs', rows, addLabel: 'Agregar', canDuplicate: false, itemName: (r) => r.etiqueta, defaults: { tipo, activo: true, orden: rows.length + 1 },
    prepare: (v, existing) => ({ ...v, tipo, clave: existing ? existing.clave : clave(v.etiqueta).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || clave(v.etiqueta), efecto: tipo === 'resultado_contacto' ? (v.efecto || null) : null }),
    empty: { title: 'La lista está vacía', text: 'Agrega las opciones que quieras ofrecer.' },
    fields: [{ name: 'etiqueta', label: 'Texto que se ve', type: 'text', required: true, maxlength: 80, full: true },
      ...(tipo === 'resultado_contacto' ? [{ name: 'efecto', label: 'Qué hace', type: 'select', options: [{ value: 'posponer', label: 'Pospone (pide una fecha)' }, { value: 'no_contactar', label: 'Pasa a "No contactar"' }, { value: 'invalido', label: 'Número equivocado (sale de la cola)' }, { value: 'cierra', label: 'Cierra: se inscribió, renovó o ya no le interesa' }], help: 'Vacío = solo se registra el resultado.' }] : []),
      { name: 'orden', label: 'Orden', type: 'number', integer: true, min: 0 }, { name: 'activo', label: 'Activo', type: 'checkbox', default: true }],
    columns: [{ key: 'etiqueta', label: 'Opción', render: (r) => h('strong', {}, r.etiqueta) }, ...(tipo === 'resultado_contacto' ? [{ key: 'efecto', label: 'Qué hace', render: (r) => ({ posponer: 'Pospone', no_contactar: 'No contactar', invalido: 'Número equivocado', cierra: 'Cierra (se inscribió o renovó)' }[r.efecto] || 'Solo se registra') }] : []),
      { key: 'orden', label: 'Orden', tipo: 'numero' }, { key: 'activo', label: 'Estado', render: (r) => (r.activo ? badge('✔ Activo', 'verde') : badge('— Inactivo', 'neutral')) }],
  });
  return card('Catálogos editables', h('p', { class: 'muted' }, 'Las opciones de estas listas se cambian aquí, sin tocar código.'),
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'cat-tipo' }, 'Lista'), h('select', { id: 'cat-tipo', onchange: (e) => go({ tab: 'catalogos', cat: e.target.value }) }, Object.entries(TIPOS_CAT).map(([k, l]) => h('option', { value: k, selected: k === tipo }, l))))), tabla);
}

// ================================================================ IMPORTAR DATOS ANTIGUOS
export async function importarTab(app) {
  const lotes = await app.db.list('import_batches', { order: [['creado_en', 'desc']] });
  const tarjeta = (tipo, titulo, texto) => card(titulo, h('p', { class: 'muted' }, texto),
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', 'data-plantilla': tipo, onclick: () => downloadText(PLANTILLAS_IMPORTAR[tipo].archivo, plantillaCSV(tipo), 'text/csv;charset=utf-8') }, 'Descargar plantilla CSV'),
      h('label', { class: 'btn btn-primary', for: 'imp-' + tipo }, 'Elegir archivo…'), h('input', { id: 'imp-' + tipo, type: 'file', accept: '.csv,.txt,text/csv', hidden: true, 'data-importar': tipo, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) vistaPrevia(tipo, f.name, await f.text()); } })),
    h('p', { class: 'muted' }, 'Columnas: ', h('code', {}, PLANTILLAS_IMPORTAR[tipo].cols.join(', '))));

  async function vistaPrevia(tipo, archivo, texto) {
    let res, modo = 'omitir';
    const hoy = app.hoy();
    if (tipo === 'socios') {
      const dnis = new Set((await app.db.list('member_dni')).map((d) => String(d.dni))), celulares = new Set((await app.db.list('members')).map((m) => celular9(m.celular)).filter(Boolean));
      res = analizarSocios(texto, { hoy, diasPorVencer: Number(app.params.dias_por_vencer ?? 10), existentes: { dnis, celulares } });
    } else if (tipo === 'pases') {
      const ex = new Set((await app.db.list('day_passes')).filter((p) => p.estado !== 'rechazado').map((p) => p.telefono + '|' + p.fecha)); res = analizarPases(texto, { existentes: ex });
    } else {
      const ex = new Set((await app.db.list('prospects')).filter((p) => p.estado !== 'rechazado' && p.telefono).map((p) => celular9(p.telefono) + '|' + p.fecha)); res = analizarProspectos(texto, { existentes: ex });
    }
    if (res.error) return toast(res.error, 'error');
    const nValidas = tipo === 'socios' ? res.socios.filter((s) => !s.duplicado).length : res.filasValidas;
    const estados = tipo === 'socios' ? h('div', { id: 'imp-estados' }, h('p', {}, h('strong', {}, 'Así quedarían los socios (con la regla de estado de siempre):')), h('ul', {}, Object.keys(ESTADOS).filter((k) => res.estados[k]).map((k) => h('li', { 'data-estado': k }, `${ESTADOS[k].icono} ${ESTADOS[k].etiqueta}: ${res.estados[k]}`)))) : null;
    const dupModo = tipo === 'socios' && res.duplicados.length ? h('div', { class: 'field' }, h('label', { for: 'imp-dup' }, 'Duplicados (socios que ya existen)'), h('select', { id: 'imp-dup', onchange: (e) => { modo = e.target.value; } }, h('option', { value: 'omitir' }, 'Omitirlos (por defecto)'), h('option', { value: 'completar' }, 'Completar solo los campos vacíos'))) : null;
    const m = openModal({ title: `Vista previa: ${archivo}`, size: 'lg', content: h('div', { id: 'imp-vista' },
      h('p', { id: 'imp-resumen' }, h('strong', {}, `${nValidas} ${tipo === 'socios' ? 'socio(s)' : 'fila(s)'} listos`), ` · ${res.errores.length} fila(s) con error · ${res.duplicados.length} duplicado(s) · ${res.totalFilas} fila(s) en el archivo.`),
      estados, dupModo,
      res.errores.length ? h('div', {}, h('p', { class: 'trend-down' }, 'Filas con error (no se importan):'), h('ul', {}, res.errores.slice(0, 12).map((e) => h('li', {}, `Fila ${e.fila}: ${e.motivo}`)), res.errores.length > 12 ? h('li', { class: 'muted' }, `y ${res.errores.length - 12} más (descarga el reporte)`) : null)) : null,
      (res.errores.length || res.duplicados.length) ? h('button', { type: 'button', class: 'btn btn-sm', id: 'imp-errores', onclick: () => downloadText('errores-importacion.csv', csvErrores(res.errores, res.duplicados), 'text/csv;charset=utf-8') }, 'Descargar errores y duplicados (CSV)') : null,
      h('p', { class: 'muted' }, 'Lo importado se marca "importado": cuenta para el estado de los socios, pero NO para caja, indicadores, cupos ni metas. Queda aprobado y sin autorización de novedades.')),
      actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Confirmar importación', variant: 'primary', onClick: async (close) => { if (!nValidas && !(tipo === 'socios' && modo === 'completar' && res.socios.some((s) => s.duplicado))) { toast('No hay filas para importar.', 'error'); return; } try { await confirmar(tipo, archivo, res, modo); close(); } catch (e) { fallo(e); } } }] });
    return m;
  }
  async function confirmar(tipo, archivo, res, modo) {
    const resumen = tipo === 'socios' ? res.estados : { filas: res.filasValidas };
    const [lote] = await app.db.insert('import_batches', { tipo, archivo, filas: 0, resumen });
    let n = 0;
    try {
      if (tipo === 'socios') {
        for (const s of res.socios) {
          if (s.duplicado) { if (modo === 'completar') await completarExistente(s); continue; }
          const dni = s.dni || 'SD-' + s.celular;
          const nuevo = await app.db.rpc('agregar_socio', { p: { dni, nombres: s.nombres, apellidos: s.apellidos, celular: s.celular, fecha_nacimiento: s.fecha_nacimiento, situacion: s.baja ? 'baja' : 'activo', fecha_baja: s.baja ? (s.fecha_baja || null) : null,
            notas: [s.observaciones, !s.dni ? 'Sin DNI (importado)' : ''].filter(Boolean).join(' · ') || null, autoriza_novedades: false, autoriza_origen: 'importado', estado: 'aprobado', importado: true, import_batch_id: lote.id } });
          await app.db.insert('memberships', s.membresias.map((m) => ({ member_id: nuevo.id, tipo: m.tipo, fecha_inicio: m.fecha_inicio, fecha_fin: m.fecha_fin, monto_cobrado: m.monto, matricula_cobrada: m.matricula || 0, medio_pago: 'efectivo', fecha_pago: m.fecha_inicio, notas: m.plan ? 'Plan: ' + m.plan : null, estado: 'aprobado', importado: true, import_batch_id: lote.id })));
          n++;
        }
      } else if (tipo === 'pases') {
        await app.db.insert('day_passes', res.filas.map((f) => ({ fecha: f.fecha, nombre: f.nombre, telefono: f.telefono, monto: f.monto, medio_pago: 'efectivo', autoriza_novedades: false, estado: 'aprobado', importado: true, import_batch_id: lote.id }))); n = res.filas.length;
      } else {
        await app.db.insert('prospects', res.filas.map((f) => ({ fecha: f.fecha, nombre: f.nombre, telefono: f.telefono, vino_a_probar: f.vino_a_probar, tipo_visita: f.tipo_visita, fecha_prueba: f.fecha_prueba, clase_probada: f.clase_probada, visito: f.vino_a_probar, se_inscribio: f.se_inscribio, consentimiento_seguimiento: false, estado: 'aprobado', importado: true, import_batch_id: lote.id }))); n = res.filas.length;
      }
      await app.db.update('import_batches', lote.id, { filas: n });
      toast(`Guardado ✔ · ${n} ${tipo === 'socios' ? 'socio(s)' : 'fila(s)'} importados.`);
      app.route();
    } catch (e) { try { await app.db.rpc('deshacer_importacion', { p_batch: lote.id }); } catch { /* ya sin datos */ } throw new Error('La importación se canceló y se deshizo lo avanzado: ' + friendlyError(e)); }
  }
  async function completarExistente(s) {
    const todos = await app.db.list('members');
    const existente = todos.find((m) => celular9(m.celular) === s.celular) || null;
    if (!existente) return;
    const patch = {}; if (!existente.fecha_nacimiento && s.fecha_nacimiento) patch.fecha_nacimiento = s.fecha_nacimiento; if (!existente.notas && s.observaciones) patch.notas = s.observaciones;
    if (Object.keys(patch).length) await app.db.update('members', existente.id, patch);
  }
  async function deshacer(l) {
    // Ronda 15: primero se CUENTA lo que se quitaría (modo de prueba: no borra nada) y los números van en la pregunta; solo si el administrador confirma se deshace de verdad.
    let prueba;
    try { prueba = await app.db.rpc('deshacer_importacion', { p_batch: l.id, p_probar: true }); } catch (e) { return fallo(e); }
    const quitaria = [[prueba.socios_eliminados, 'socio(s) con sus membresías'], [prueba.prospectos_eliminados, 'prospecto(s)'], [prueba.pases_eliminados, 'pase(s) de día'], [prueba.frios_eliminados, 'contacto(s) frío(s)']].filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(', ') || 'nada';
    const conserva = prueba.omitidos.length ? ` Se conservan ${prueba.omitidos.length} que ya tuvieron actividad${prueba.frios_conservados ? ` (${prueba.frios_conservados} contacto(s) frío(s) ya trabajados)` : ''}.` : '';
    if (!(await confirmDialog({ title: 'Deshacer importación', message: `Lote "${l.archivo}". Se eliminarían: ${quitaria}.${conserva} Lo que tenga actividad posterior (un pago, un contacto, una conversión o un contacto frío ya trabajado) no se toca y se lista.`, danger: true, confirmLabel: 'Sí, deshacer' }))) return;
    try {
      const r = await app.db.rpc('deshacer_importacion', { p_batch: l.id });
      openModal({ title: 'Importación deshecha', content: h('div', {}, h('p', { id: 'imp-deshecho' }, h('strong', {}, `${r.eliminados} registro(s) eliminados.`), r.frios_eliminados != null ? h('span', { class: 'muted' }, ` (contactos fríos: ${r.frios_eliminados} borrados, ${r.frios_conservados} conservados)`) : null), r.omitidos.length ? h('div', {}, h('p', { class: 'trend-down' }, `${r.omitidos.length} no se tocaron:`), h('ul', {}, r.omitidos.map((o) => h('li', {}, `${o.nombre}: ${o.motivo}`)))) : h('p', { class: 'muted' }, 'Todo el lote se quitó.')), actions: [{ label: 'Entendido', variant: 'primary' }], onClose: () => app.route() });
    } catch (e) { fallo(e); }
  }
  return h('div', {},
    tarjeta('socios', 'Socios con membresías históricas', 'Una fila por membresía; varias filas del mismo socio (mismo DNI, o mismo celular si no hay DNI) arman su historial. Cuenta para el estado del socio y para clasificar reactivaciones.'),
    tarjeta('pases', 'Pases de día', 'Un pase de día sin celular no se importa. Cuenta solo para saber quién viene seguido; no entra a caja ni a indicadores.'),
    tarjeta('prospectos', 'Prospectos o pruebas', 'Prospectos y quienes vinieron a probar. No inflan los indicadores ni entran a la cola de contactos.'),
    await tarjetaPapel(app),
    card('Historial de importaciones', dataTable({ rows: lotes, pageSize: 10, empty: { title: 'Todavía no hay importaciones', text: 'Cuando importes un archivo, aparecerá aquí.' }, columns: [
      { key: 'creado_en', label: 'Cuándo', tipo: 'fecha', render: (l) => fmtDateTime(l.creado_en), nowrap: true }, { key: 'creado_por', label: 'Quién', render: (l) => app.persona(l.creado_por) || '—' }, { key: 'tipo', label: 'Qué', render: (l) => ({ socios: 'Socios', pases: 'Pases de día', prospectos: 'Prospectos' }[l.tipo]) },
      { key: 'archivo', label: 'Archivo' }, { key: 'filas', label: 'Filas', tipo: 'numero' },
      { key: 'est', label: 'Estado', sortable: false, render: (l) => (l.deshecho_en ? h('span', {}, badge('↺ Deshecha', 'neutral'), l.deshecho_resultado?.omitidos?.length ? h('div', { class: 'muted' }, `${l.deshecho_resultado.omitidos.length} sin tocar`) : '') : badge('✔ Vigente', 'verde')) },
      { key: 'a', label: '', sortable: false, render: (l) => (l.deshecho_en ? '' : h('button', { type: 'button', class: 'btn btn-sm', 'data-deshacer-lote': l.id, onclick: () => deshacer(l) }, 'Deshacer importación')) }] })));
}

// ================================================================ RESPALDO COMPLETO EN CSV
export function respaldoCsvCard(app, marcar) {
  const descargar = async () => {
    try {
      let n = 0;
      for (const t of TABLAS_RESPALDO) {
        const rows = await app.db.list(t);
        const cols = rows.length ? Object.keys(rows[0]).map((key) => ({ key })) : [{ key: 'id' }];
        downloadText(`${t}-${app.hoy()}.csv`, toCSV(rows, cols), 'text/csv;charset=utf-8'); n++;
        await new Promise((r) => setTimeout(r, 120));
      }
      await marcar(); toast(`Respaldo completo: ${n} archivos CSV descargados.`); app.route();
    } catch (e) { fallo(e); }
  };
  return card('Respaldo completo (CSV)', h('p', { class: 'muted' }, 'Descarga un archivo CSV por cada tabla de datos (el DNI completo no va). Guárdalos fuera de esta carpeta. Si tu navegador pregunta si permites varias descargas, di que sí.'),
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-respaldo-csv', onclick: descargar }, 'Respaldo completo (CSV)')));
}
