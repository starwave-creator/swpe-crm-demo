// Entregables (admin y dueño): ordenados por fecha límite y, si empatan, por código; cada uno muestra el título de su tarea.
// Los nombres de los entregables no se cambian: son los del informe.
import { h } from '../ui/dom.js';
import { pageHeader, card, badge, dataTable } from '../ui/table.js';
import { crudTable } from '../ui/crud.js';
import { loadTables } from '../data/index.js';
import { fmtDate } from '../lib/dates.js';
import { fmtPct } from '../lib/calc.js';
import { compararCodigo, ordenarPorCodigo } from '../sort.js';
import { byId, perfilOpts, codigoLink, anclaBadge, anclaCampo } from './_common.js';
import { proponerEntregables, ETIQUETA_INSTRUCTOR, excesoRecepcion } from '../lib/asignacion.js';
import { verFoto } from './_foto.js';
import { tieneInstrucciones, pasosDe } from './_entregable-panel.js';
import { openModal, toast, friendlyError, confirmDialog } from '../ui/modal.js';

const EST = { pendiente: ['Pendiente', 'neutral'], en_curso: ['En curso', 'info'], hecho: ['Hecho', 'verde'] };
export default async function entregables(app, q) {
  const D = await loadTables(app.db, { deliverables: {}, tasks: {}, evidence_files: {} });
  const fotosDe = (d) => D.evidence_files.filter((f) => f.tipo === 'entregable' && f.deliverable_id === d.id && f.estado === 'aprobado');
  const T = byId(D.tasks), hoy = app.hoy();
  const filtro = q.estado || '';
  const cod = (d) => T.get(d.task_id)?.codigo || '';
  const ref = (d) => d.informe_ref || T.get(d.task_id)?.informe_ref || cod(d);   // lo que abre el informe (el código de la tarea es solo un identificador)
  // por defecto, por código natural de su tarea (ascendente); cada encabezado reordena y "Restablecer orden" vuelve a este orden
  const todos = ordenarPorCodigo(D.deliverables, cod);
  const rows = todos.filter((d) => !filtro || d.estado === filtro);
  const hechos = D.deliverables.filter((d) => d.estado === 'hecho').length;
  // ---- Ronda 5: asignación sugerida de entregables (solo admin): vista previa, confirmación y todo editable después, entregable por entregable
  const maxDia = Number(app.params.max_tareas_dia_recepcion ?? 2);
  const nombreP = (id) => (id ? app.persona(id).replace(' (demo)', '') : '');
  async function asignacionSugerida() {
    const fresco = await loadTables(app.db, { deliverables: {}, tasks: {} });     // datos al momento (no los de cuando se abrió la pantalla)
    const prop = proponerEntregables({ entregables: fresco.deliverables, tareas: fresco.tasks, perfiles: app.perfiles, maxPorDia: maxDia });
    const aAsignar = prop.filter((p) => p.responsable_id);
    const exceso = excesoRecepcion({ tareas: fresco.tasks, entregables: fresco.deliverables.map((d) => { const p = prop.find((x) => x.entregable.id === d.id); return p && p.responsable_id ? { ...d, responsable_id: p.responsable_id } : d; }), perfiles: app.perfiles, maxPorDia: maxDia });
    const cuerpo = h('div', { id: 'ea-previa' },
      h('p', { id: 'ea-resumen' }, h('strong', {}, `${aAsignar.length} entregable(s) se asignarían`), ` · ${prop.length - aAsignar.length} quedan sin asignar (instructores, o a la espera de que se nombre al responsable). No se tocan los que ya asignaste a mano ni se inventan entregables nuevos.`),
      exceso.length ? h('p', { class: 'form-error', role: 'alert' }, `⚠ ${exceso.length} caso(s) pasan de ${maxDia} cosas por día en Recepción: ` + exceso.slice(0, 4).map((e) => `${nombreP(e.persona.id)} el ${fmtDate(e.fecha)}`).join('; ')) : null,
      dataTable({ rows: prop.map((p) => ({ ...p, id: p.entregable.id })), pageSize: 10, dense: true, caption: 'Vista previa de la asignación de entregables', codigo: (r) => r.entregable.fecha_limite || '', columns: [
        { key: 'e', label: 'Entregable', valor: (r) => r.entregable.nombre, render: (r) => h('strong', {}, r.entregable.nombre) },
        { key: 'f', label: 'Fecha', tipo: 'fecha', valor: (r) => r.entregable.fecha_limite, render: (r) => fmtDate(r.entregable.fecha_limite), class: 'nowrap' },
        { key: 'q', label: 'Responsable propuesto', valor: (r) => nombreP(r.responsable_id), class: 'col-nombre', render: (r) => (r.responsable_id ? h('strong', {}, nombreP(r.responsable_id)) : r.etiqueta ? h('span', { class: 'etq-mini' }, r.etiqueta) : h('span', { class: 'muted' }, 'Sin asignar')) },
        { key: 'm', label: 'Motivo', sortable: false, render: (r) => h('span', {}, r.advertencia ? '⚠ ' : '', r.motivo) },
        { key: 'w', label: 'Lo que verá (qué hacer)', sortable: false, render: (r) => (!r.responsable_id ? h('span', { class: 'muted' }, '—') : tieneInstrucciones(r.entregable) ? h('span', { 'data-que-hacer-resumen': r.entregable.id }, pasosDe(r.entregable)[0], pasosDe(r.entregable).length > 1 ? h('span', { class: 'muted' }, ` (+${pasosDe(r.entregable).length - 1} pasos)`) : null) : h('span', { class: 'aviso-sin-instrucciones', 'data-sin-instrucciones': r.entregable.id }, '⚠ Este entregable no tiene instrucciones para el equipo')) },
      ] }));
    openModal({ title: 'Aplicar asignación sugerida de entregables', size: 'lg', content: cuerpo, actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: `Aplicar a ${aAsignar.length}`, variant: 'primary', disabled: !aAsignar.length, onClick: async (close) => {
      let n = 0, fallos = 0;
      for (const p of aAsignar) { try { await app.db.update('deliverables', p.entregable.id, { responsable_id: p.responsable_id }); n++; } catch { fallos++; } }
      toast(`Guardado ✔ · ${n} entregable(s) asignados${fallos ? `; ${fallos} no se pudieron cambiar` : ''}.`, fallos ? 'error' : 'ok'); close(); app.route();
    } }] });
  }
  const tabla = crudTable({
    table: 'deliverables', rows, codigo: cod, canEdit: app.isAdmin(), addLabel: 'Agregar entregable', pageSize: 20, defaults: { estado: 'pendiente', orden: D.deliverables.length + 1 },
    toolbar: app.isAdmin() ? [h('button', { type: 'button', class: 'btn', id: 'ea-aplicar', 'data-asignacion-entregables': '', onclick: asignacionSugerida }, 'Aplicar asignación sugerida de entregables')] : [],
    rowClass: (d) => (d.estado !== 'hecho' && d.fecha_limite && d.fecha_limite < hoy ? 'row-bad' : d.estado === 'hecho' ? 'row-done' : ''),
    empty: { title: 'Aún no hay entregables', text: 'Cada entregable es algo concreto que debe quedar hecho: un cartel, una lista, una captura.', example: 'Cartel con QR colocado en recepción · vence 21/03' },
    fields: [
      { name: 'nombre', label: 'Entregable', type: 'text', required: true, full: true, maxlength: 250 }, { name: 'task_id', label: 'Tarea vinculada', type: 'select', full: true, options: D.tasks.slice().sort((a, b) => compararCodigo(a.codigo, b.codigo)).map((t) => ({ value: t.id, label: `${t.codigo} · ${t.titulo}` })) },
      { name: 'fecha_limite', label: 'Fecha límite', type: 'date' }, anclaCampo(), { name: 'responsable_id', label: 'Responsable', type: 'select', options: perfilOpts(app.perfiles, ['staff', 'admin', 'owner']) },
      { name: 'listo_cuando', label: 'Listo cuando…', type: 'text', full: true, maxlength: 300 }, { name: 'estado', label: 'Estado', type: 'select', required: true, options: Object.entries(EST).map(([value, [label]]) => ({ value, label })) },
      { name: 'evidencia', label: 'Evidencia entregada (enlace o texto)', type: 'text', full: true, maxlength: 500 },
      { type: 'section', label: 'Instrucciones para el equipo (Recepción y Comercial no ven el informe)' },
      { name: 'que_hacer', label: 'Qué hacer (2 a 4 pasos, uno por línea)', type: 'textarea', rows: 5, full: true, maxlength: 1500, help: 'Lenguaje simple y concreto, sin códigos del informe. Ejemplo: "1. Abre WhatsApp Business." una línea por paso.' },
      { name: 'donde', label: 'Dónde se hace', type: 'text', full: true, maxlength: 200, help: 'La pantalla o el lugar. Ejemplo: "Cola de contactos".' },
      { name: 'donde_ruta', label: 'Botón de la acción principal (enlace dentro de la herramienta)', type: 'select', full: true, options: [['', 'Sin botón'], ['#/', 'Mi día'], ['#/?registrar=prospects', 'Registrar: Consulta o prospecto'], ['#/?registrar=day_passes', 'Registrar: Pase de día'], ['#/?registrar=memberships', 'Registrar: Inscripción o pago'], ['#/cola', 'Cola de contactos'], ['#/cola?tab=por_vencer', 'Cola: Por vencer'], ['#/cola?tab=ex_socio', 'Cola: Ex socios'], ['#/socios', 'Socios'], ['#/cupos', 'Cupos de ofertas'], ['#/ofertas', 'Ofertas vigentes'], ['#/mis-pendientes?tab=entregables', 'Mis pendientes › Entregables']].map(([value, label]) => ({ value, label })) },
      { name: 'evidencia_tipo', label: 'Qué evidencia debe subir', type: 'select', options: [['', 'Sin definir'], ['foto', 'Una foto'], ['enlace', 'Un enlace'], ['ninguna', 'Nada: solo marcarlo como hecho']].map(([value, label]) => ({ value, label })) },
      { name: 'evidencia_ejemplo', label: 'Una línea de ejemplo de la evidencia', type: 'text', full: true, maxlength: 200 },
    ],
    prepare: (v) => ({ ...v, donde_ruta: v.donde_ruta || null, evidencia_tipo: v.evidencia_tipo || null, que_hacer: String(v.que_hacer || '').trim() || null, donde: String(v.donde || '').trim() || null }),
    afterSave: async (r) => { const fila = r && r.id ? r : null; if (fila && fila.responsable_id && app.perfiles.find((p) => p.id === fila.responsable_id)?.role === 'staff' && !tieneInstrucciones(fila)) toast('Aviso: este entregable no tiene instrucciones para el equipo (qué hacer, dónde, evidencia y listo cuando). Se asignó igual.', 'ok', 9000); },
    columns: [
      { key: 'nombre', label: 'Entregable', valor: (d) => d.nombre, render: (d) => h('div', {}, h('strong', {}, d.nombre), T.get(d.task_id) && h('div', { class: 'muted entregable-tarea' }, 'Tarea: ', T.get(d.task_id).titulo), d.listo_cuando && h('div', { class: 'muted' }, 'Listo cuando: ' + d.listo_cuando)) },
      { key: 'task_id', label: 'Código', tipo: 'codigo', valor: (d) => cod(d), render: (d) => codigoLink(ref(d), cod(d) || null) || '—', nowrap: true }, { key: 'fecha_limite', label: 'Fecha límite', tipo: 'fecha', valor: (d) => d.fecha_limite, render: (d) => h('div', {}, fmtDate(d.fecha_limite), h('div', {}, anclaBadge(d.ancla))), nowrap: true },
      { key: 'responsable_id', label: 'Responsable', class: 'col-nombre', valor: (d) => app.persona(d.responsable_id), render: (d) => (app.persona(d.responsable_id) ? h('div', {}, app.persona(d.responsable_id), app.perfiles.find((p) => p.id === d.responsable_id)?.role === 'staff' && !tieneInstrucciones(d) ? h('div', { class: 'aviso-sin-instrucciones', 'data-sin-instrucciones': d.id }, '⚠ No tiene instrucciones para el equipo') : null) : null) || h('span', { class: 'muted' }, 'Sin asignar', d.asignacion_sugerida === 'instructor' ? h('span', { class: 'etq-mini', title: 'Lo hacen los instructores de turno; no tienen usuario' }, ETIQUETA_INSTRUCTOR) : null) },
      { key: 'estado', label: 'Estado', valor: (d) => EST[d.estado]?.[0], render: (d) => badge(...EST[d.estado]) },
      { key: 'evidencia', label: 'Evidencia', sortable: false, render: (d) => h('div', {}, (/^https?:\/\//.test(d.evidencia || '') ? h('a', { href: d.evidencia, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir enlace') : d.evidencia || ''), fotosDe(d).length ? h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-evidencia': d.id, onclick: () => verFoto(app, fotosDe(d)[0], {}) }, `🖼 Ver foto${fotosDe(d).length > 1 ? 's (' + fotosDe(d).length + ')' : ''}`) : null) },
    ],
  });
  return h('div', {}, pageHeader('Entregables', { help: 'Un entregable es lo que debe quedar hecho de cada tarea. Van ordenados por código (el de su tarea); toca un encabezado para ordenar por otra columna (por ejemplo la fecha límite; si empatan, por código) y "Restablecer orden" vuelve al original; bajo cada uno ves el título de su tarea. Marca su estado y pega la evidencia (enlace o texto). Al aprobarse un avance de tarea como "hecho", sus entregables pasan a "hecho" solos.' }),
    card(null, h('p', {}, h('strong', {}, 'Entregables hechos: '), D.deliverables.length ? `${hechos} de ${D.deliverables.length} (${fmtPct((hechos / D.deliverables.length) * 100)})` : '—'), h('div', { class: 'bar' }, h('span', { style: { width: (D.deliverables.length ? (hechos / D.deliverables.length) * 100 : 0) + '%' } }))),
    h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'ef' }, 'Estado'), h('select', { id: 'ef', onchange: (e) => { location.hash = '#/entregables' + (e.target.value ? '?estado=' + e.target.value : ''); } }, [['', 'Todos'], ...Object.entries(EST).map(([k, [l]]) => [k, l])].map(([v, l]) => h('option', { value: v, selected: v === filtro }, l))))), tabla);
}
