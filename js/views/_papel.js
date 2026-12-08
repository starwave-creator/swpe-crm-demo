// "Cargar desde hoja en papel (CSV)" (ronda 7, punto 5), solo administrador, junto a los importadores de Ajustes › Importar datos antiguos.
// El CSV se procesa en el navegador y NO se guarda: solo queda el lote (quién, cuándo, cuántas filas) para poder anularlo entero.
import { h, downloadText } from '../ui/dom.js';
import { card, dataTable, badge } from '../ui/table.js';
import { openModal, toast, confirmDialog, friendlyError } from '../ui/modal.js';
import { fmtDate, fmtDateTime } from '../lib/dates.js';
import { celular9 } from '../lib/celular.js';
import { configHoja } from '../lib/hoja.js';
import { TIPOS_PAPEL, PLANTILLAS_PAPEL, plantillaPapel, analizarPapel, csvParaRevisar, resumenPapel } from '../lib/papel.js';

const NOMBRE_TIPO = Object.fromEntries(TIPOS_PAPEL);
const fallo = (e) => toast(friendlyError(e), 'error');

export async function tarjetaPapel(app) {
  const lotes = await app.db.list('paper_batches', { order: [['creado_en', 'desc']] });
  let tipo = 'prospectos';
  const selTipo = h('select', { id: 'papel-tipo', 'aria-label': 'Qué vas a cargar', onchange: (e) => { tipo = e.target.value; colsEl.replaceChildren(h('code', {}, PLANTILLAS_PAPEL[tipo].cols.join(', ')), h('p', { class: 'muted' }, PLANTILLAS_PAPEL[tipo].nota)); } },
    TIPOS_PAPEL.map(([k, l]) => h('option', { value: k }, l)));
  const colsEl = h('div', { id: 'papel-columnas' }, h('code', {}, PLANTILLAS_PAPEL[tipo].cols.join(', ')), h('p', { class: 'muted' }, PLANTILLAS_PAPEL[tipo].nota));

  async function contexto() {
    const [miembros, planes, canales, perfiles, prospectos, pases, conteos, membresias] = await Promise.all([app.db.list('members'), app.db.list('offer_plans'), app.db.list('channels'), app.db.list('profiles'),
      app.db.list('prospects'), app.db.list('day_passes'), app.db.list('headcount_counts'), app.db.list('memberships')]);
    const vivo = (x) => x.estado !== 'rechazado';
    const equipo = perfiles.filter((p) => p.active !== false && (p.role === 'staff' || p.role === 'admin'));
    const hora = (t) => String(t).slice(0, 5);
    return { hoy: app.hoy(), papelDesde: String(app.params.papel_desde || '2026-01-01'), equipo, planes, canales, miembros: miembros.filter(vivo), admin: equipo.find((p) => p.id === app.user.id) || equipo.find((p) => p.role === 'admin'),
      tomas: configHoja(app.params).tomas.map(hora),
      existentes: {
        prospectos: new Set(prospectos.filter((p) => vivo(p) && !p.sin_consultas && p.telefono).map((p) => celular9(p.telefono) + '|' + p.fecha)),
        sinConsultas: new Set(prospectos.filter((p) => vivo(p) && p.sin_consultas).map((p) => p.fecha)),
        consultasFecha: new Set(prospectos.filter((p) => vivo(p) && !p.sin_consultas).map((p) => p.fecha)),
        pases: new Set(pases.filter(vivo).map((p) => p.telefono + '|' + p.fecha)),
        conteos: new Set(conteos.filter(vivo).map((c) => c.fecha + '|' + hora(c.hora))),
        membresias: new Set(membresias.filter(vivo).map((m) => m.member_id + '|' + m.fecha_inicio)),
      } };
  }

  async function vistaPrevia(archivo, textoCsv) {
    const ctx = await contexto();
    const res = analizarPapel(tipo, textoCsv, ctx);
    if (res.error) return toast(res.error, 'error');
    const lista = (tit, items, clase) => (items.length ? h('div', { class: 'papel-lista' }, h('p', { class: clase }, `${tit} (${items.length})`), h('ul', {}, items.slice(0, 15).map((e) => h('li', {}, `Fila ${e.fila}: ${e.motivo}`)), items.length > 15 ? h('li', { class: 'muted' }, `y ${items.length - 15} más (descarga el CSV)`) : null)) : null);
    const mostrar = (f) => tipo === 'prospectos' ? [fmtDate(f.fecha), f.nombre, f.telefono || '—', f.persona] : tipo === 'pases' ? [fmtDate(f.fecha), f.nombre, `S/ ${f.monto}`, f.persona]
      : tipo === 'inscripciones' ? [fmtDate(f.fecha), `${f.nombres} ${f.apellidos}`, `${f.plan} · ${f.tipo_texto} · S/ ${f.monto_cobrado}`, f.persona] : [fmtDate(f.fecha), `Toma de las ${f.hora}`, `${f.personas} personas`, f.persona];
    openModal({ title: `Vista previa: ${archivo}`, size: 'lg', content: h('div', { id: 'papel-vista' },
      h('p', { id: 'papel-resumen' }, h('strong', {}, `${res.filas.length} fila(s) listas para cargar`), ` · ${res.paraRevisar.length} para revisar (no se cargan) · ${res.duplicados.length} duplicada(s) (no se cargan) · ${res.totalFilas} en el archivo.`),
      res.sinConsultas ? h('p', { class: 'muted' }, `${res.sinConsultas} día(s) quedan como "Hoy no hubo consultas".`) : null,
      res.filas.length ? h('div', { class: 'papel-ejemplo' }, h('p', { class: 'muted' }, 'Así se cargará (primeras filas):'), h('ul', {}, res.filas.slice(0, 6).map((f) => h('li', {}, mostrar(f).join(' · '))))) : null,
      lista('Para revisar', res.paraRevisar, 'trend-down'), lista('Duplicadas', res.duplicados, 'muted'),
      (res.paraRevisar.length || res.duplicados.length) ? h('button', { type: 'button', class: 'btn btn-sm', id: 'papel-descargar-revisar', onclick: () => downloadText('papel-para-revisar.csv', csvParaRevisar(res), 'text/csv;charset=utf-8') }, 'Descargar lo que hay que revisar (CSV)') : null,
      h('p', { class: 'muted' }, 'Lo cargado desde papel cuenta normalmente (consultas, visitas, cierres, caja, día lleno) y queda aprobado, a nombre de la persona que lo anotó. Si algo sale mal, puedes anular la carga entera desde el historial.')),
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Confirmar carga', variant: 'primary', onClick: async (close) => {
      if (!res.filas.length) { toast('No hay filas para cargar.', 'error'); return; }
      try { const n = await confirmar(archivo, res, ctx); toast(`Guardado ✔ · ${n} fila(s) cargadas desde papel.`); close(); app.route(); } catch (e) { fallo(e); }
    } }] });
  }

  async function confirmar(archivo, res, ctx) {
    const [lote] = await app.db.insert('paper_batches', { tipo, archivo, filas: 0, resumen: resumenPapel(tipo, res) });
    const base = { desde_papel: true, paper_batch_id: lote.id, estado: 'aprobado' };
    let n = 0;
    try {
      if (tipo === 'prospectos') {
        await app.db.insert('prospects', res.filas.map((f) => ({ ...base, fecha: f.fecha, nombre: f.nombre, telefono: f.telefono || null, canal_id: f.canal_id || null, consulta: f.consulta || null, sin_consultas: !!f.sin_consultas, vino_a_probar: !!f.vino_a_probar,
          tipo_visita: f.tipo_visita || null, fecha_prueba: f.fecha_prueba || null, se_inscribio: !!f.se_inscribio, plan: f.se_inscribio ? f.plan : null, proximo_contacto: f.proximo_contacto || null, consentimiento_seguimiento: !!f.consentimiento_seguimiento, atribuido_a: f.atribuido_a })));
      } else if (tipo === 'pases') {
        await app.db.insert('day_passes', res.filas.map((f) => ({ ...base, fecha: f.fecha, nombre: f.nombre, telefono: f.telefono, monto: f.monto, medio_pago: f.medio_pago, autoriza_novedades: false, atribuido_a: f.atribuido_a })));
      } else if (tipo === 'conteos') {
        await app.db.insert('headcount_counts', res.filas.map((f) => ({ ...base, fecha: f.fecha, hora: f.hora, personas: f.personas, instructor: f.instructor, notas: f.notas, atribuido_a: f.atribuido_a })));
      } else {
        for (const f of res.filas) {
          let miembro = f.member_id;
          if (!miembro) {
            const nuevo = await app.db.rpc('agregar_socio', { p: { dni: 'SD-' + f.celular, nombres: f.nombres, apellidos: f.apellidos || '(sin apellido)', celular: f.celular, situacion: 'activo', estado: 'aprobado', autoriza_novedades: false, notas: 'Cargado desde la hoja en papel · sin DNI' } });
            miembro = nuevo.id; await app.db.update('members', miembro, { paper_batch_id: lote.id });
          }
          await app.db.insert('memberships', { ...base, member_id: miembro, offer_id: f.offer_id, plan_id: f.plan_id, tipo: f.tipo, fecha_inicio: f.fecha_inicio, fecha_fin: f.fecha_fin, precio_plan: f.precio_plan, monto_cobrado: f.monto_cobrado,
            matricula_cobrada: f.matricula_cobrada, medio_pago: f.medio_pago, fecha_pago: f.fecha, atribuido_a: f.atribuido_a, notas: `Cargado desde hoja en papel (${f.tipo_texto})` });
        }
      }
      n = res.filas.length;
      await app.db.update('paper_batches', lote.id, { filas: n });
      return n;
    } catch (e) { try { await app.db.rpc('anular_lote_papel', { p_batch: lote.id, p_motivo: 'La carga falló y se deshizo sola' }); } catch { /* sin datos */ } throw new Error('La carga se canceló y se deshizo lo avanzado: ' + friendlyError(e)); }
  }

  async function anular(l) {
    if (!(await confirmDialog({ title: 'Anular carga desde papel', message: `Se anulan las ${l.filas} fila(s) de esta carga (${NOMBRE_TIPO[l.tipo]}, ${fmtDateTime(l.creado_en)}). Quedan "rechazadas" con su constancia, no se borran, y las cajas que se cerraron solas se recalculan.`, danger: true, confirmLabel: 'Sí, anular la carga' }))) return;
    try { const r = await app.db.rpc('anular_lote_papel', { p_batch: l.id, p_motivo: 'Anulada por el administrador' }); toast(`Guardado ✔ · ${r.anuladas} fila(s) anuladas.`); app.route(); } catch (e) { fallo(e); }
  }

  return h('div', { id: 'papel-carga' },
    card('Cargar desde hoja en papel (CSV)',
      h('p', { class: 'muted' }, `Para lo que la recepción anotó en la hoja en papel desde el ${fmtDate(String(app.params.papel_desde || '2026-01-01'))}: consultas, pases de día, inscripciones y conteos. Cuenta normalmente, a nombre de la persona que lo anotó. Si trabajas en Excel: Guardar como → CSV UTF-8.`),
      h('div', { class: 'filters' }, h('div', { class: 'field' }, h('label', { for: 'papel-tipo' }, 'Qué vas a cargar'), selTipo)),
      colsEl,
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', id: 'papel-plantilla', onclick: () => downloadText(PLANTILLAS_PAPEL[tipo].archivo, plantillaPapel(tipo, app.perfiles), 'text/csv;charset=utf-8') }, 'Descargar plantilla CSV'),
        h('label', { class: 'btn btn-primary', for: 'papel-archivo' }, 'Elegir archivo…'),
        h('input', { id: 'papel-archivo', type: 'file', accept: '.csv,.txt,text/csv', hidden: true, 'data-papel-cargar': '', onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { try { await vistaPrevia(f.name, await f.text()); } catch (err) { fallo(err); } } } }))),
    card('Historial de cargas desde papel', dataTable({ rows: lotes, pageSize: 10, empty: { title: 'Todavía no hay cargas desde papel', text: 'Cuando cargues una hoja, aparecerá aquí y podrás anularla entera.' }, columns: [
      { key: 'creado_en', label: 'Cuándo', tipo: 'fecha', render: (l) => fmtDateTime(l.creado_en), nowrap: true }, { key: 'creado_por', label: 'Quién', render: (l) => app.persona(l.creado_por) || '—' },
      { key: 'tipo', label: 'Qué', render: (l) => NOMBRE_TIPO[l.tipo] || l.tipo }, { key: 'archivo', label: 'Archivo' }, { key: 'filas', label: 'Filas', tipo: 'numero' },
      { key: 'est', label: 'Estado', sortable: false, render: (l) => (l.anulado_en ? h('span', {}, badge('↺ Anulada', 'neutral'), l.motivo_anulacion ? h('div', { class: 'muted' }, l.motivo_anulacion) : '') : badge('✔ Vigente', 'verde')) },
      { key: 'a', label: '', sortable: false, render: (l) => (l.anulado_en ? '' : h('button', { type: 'button', class: 'btn btn-sm', 'data-anular-papel': l.id, onclick: () => anular(l) }, 'Anular carga')) }] })));
}
