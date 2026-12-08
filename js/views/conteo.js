// Conteo por hora (ronda 5, punto 9). Los instructores de turno cuentan a mano en una hoja impresa (las tomas configuradas, solo las tomas que caen dentro del
// horario de atención de ese día). El ADMINISTRADOR sube cada día la foto de la hoja y anota las cantidades; el dueño lee lo aprobado. El equipo no ve nada de esto.
// Una toma cuenta cuando tiene cantidad (la foto es obligatoria por DÍA, no por toma): un día con cantidades pero sin foto queda "sin evidencia" y se advierte.
import { h } from '../ui/dom.js';
import { pageHeader, card, dataTable, badge } from '../ui/table.js';
import { openModal, toast, friendlyError, confirmDialog } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { fmtDate, fmtTime, fmtDayLong, dateRange, DOW, dow, addDays } from '../lib/dates.js';
import { configHoja, tomasDelDia, tomasExigidasEntre } from '../lib/hoja.js';
import { resumenPorToma, NOTA_CONTEO_GENERAL } from '../lib/resumen-conteo.js';
import { verFoto } from './_foto.js';
import { estadoConteoDia, comprimirFoto, validarFoto, rutaFotoConteo, textoFaltaConteo, etiquetaDia } from '../lib/conteo.js';

const hm = (t) => String(t).slice(0, 5);
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'f' + Math.random().toString(16).slice(2) + Date.now().toString(16));

export { verFoto };

export default async function conteo(app, q) {
  const hoy = app.hoy(), esAdmin = app.isAdmin(), P = app.params, cfg = configHoja(P);
  const D = await loadTables(app.db, { headcount_counts: {}, evidence_files: {} });
  const conteos = D.headcount_counts.filter((c) => c.estado === 'aprobado');
  const fotos = D.evidence_files.filter((f) => f.tipo === 'conteo' && f.estado === 'aprobado');
  const refrescar = () => app.route();
  const dias = cfg.iniCon && cfg.finCon ? dateRange(cfg.iniCon, cfg.finCon) : [];
  const filas = dias.map((f) => ({ fecha: f, e: estadoConteoDia(cfg, f, { conteos, fotos }), cs: conteos.filter((c) => c.fecha === f).sort((a, b) => (a.hora < b.hora ? -1 : 1)), fs: fotos.filter((x) => x.fecha === f) }));
  const estadoDe = (r) => {
    if (r.e.opcional) return r.e.cargadas.length ? { clave: 'opcional_cargado', txt: 'Opcional (cargado)', badge: badge('✔ Opcional, cargado' + (r.e.foto ? '' : ' (sin foto)'), 'neutral') } : { clave: 'opcional', txt: 'Opcional', badge: badge('○ Opcional (domingo)', 'neutral') };
    if (!r.e.exige) return { clave: 'cerrado', txt: 'Sin tomas ese día', badge: badge('○ Sin tomas', 'neutral') };
    if (r.e.completo) return { clave: 'completo', txt: 'Completo', badge: badge('✔ Completo', 'verde') };
    if (r.e.sinEvidencia) return { clave: 'sin_evidencia', txt: 'Sin evidencia', badge: badge('⚠ Sin evidencia: falta la foto', 'amarillo') };
    if (r.fecha >= hoy) return { clave: 'pendiente', txt: 'Aún no', badge: badge('⏳ Aún no (se carga al día siguiente)', 'neutral') };
    return { clave: 'falta', txt: 'Falta', badge: badge('✖ Falta: ' + textoFaltaConteo(r.e).replace(/^falta /, ''), 'rojo') };
  };
  const completos = filas.filter((r) => r.e.completo).length, exigeDias = filas.filter((r) => r.e.exige).length;
  const totalTomas = dias.length ? tomasExigidasEntre(cfg, cfg.iniCon, cfg.finCon) : 0;
  const cargadas = filas.filter((r) => !r.e.opcional).reduce((n, r) => n + r.e.cargadas.length, 0), opcionalesCargadas = filas.filter((r) => r.e.opcional).reduce((n, r) => n + r.e.cargadas.length, 0), sinEv = filas.filter((r) => r.e.sinEvidencia).length;
  const porCargar = filas.filter((r) => r.fecha < hoy && r.e.exige && !r.e.completo).length;

  // ---------------------------------------------------------------- cargar el conteo de un día (admin)
  function cargar(fechaInicial) {
    const fecha0 = fechaInicial || (filas.find((r) => r.fecha < hoy && r.e.exige && !r.e.completo) || filas.find((r) => r.fecha <= addDays(hoy, -1)) || filas[0] || { fecha: hoy }).fecha;
    const fecha = h('input', { type: 'date', id: 'cc-fecha', value: fecha0, min: cfg.iniCon, max: cfg.finCon, 'aria-label': 'Fecha de la hoja' });
    const tomasBox = h('div', { class: 'cc-tomas', 'data-cc-tomas': '' });
    const instructor = h('input', { type: 'text', id: 'cc-instructor', maxlength: 80, placeholder: 'Quién contó (texto libre)', autocomplete: 'off' });
    const notas = h('textarea', { id: 'cc-notas', rows: 2, maxlength: 400 });
    const archivos = h('input', { type: 'file', id: 'cc-fotos', accept: 'image/jpeg,image/png,image/webp', multiple: true });
    const fotosYa = h('div', { class: 'cc-fotos-ya' });
    const lista = h('ul', { class: 'cc-fotos-nuevas muted', 'aria-live': 'polite' });
    const aviso = h('p', { class: 'muted', role: 'status' });
    const inputs = new Map();
    const pintar = () => {
      const f = fecha.value, e = estadoConteoDia(cfg, f, { conteos, fotos }), cs = conteos.filter((c) => c.fecha === f);
      tomasBox.replaceChildren(); inputs.clear();
      if (!e.posibles.length) tomasBox.append(h('p', { class: 'muted' }, `Ese día no tiene tomas (es un día cerrado o está fuera del ${fmtDate(cfg.iniCon)} al ${fmtDate(cfg.finCon)}). Elige otra fecha.`));
      if (e.opcional) tomasBox.append(h('p', { class: 'muted', 'data-cc-opcional': '' }, '○ Domingo: el conteo es opcional. Si los instructores lo hicieron, anótalo; si no, déjalo en blanco. No cuenta para el día lleno ni genera tarea atrasada.'));
      for (const t of e.posibles) {
        const ya = cs.find((c) => hm(c.hora) === t);
        const inp = h('input', { type: 'number', min: 0, step: 1, inputmode: 'numeric', id: 'cc-t-' + t.replace(':', ''), 'data-toma': t, value: ya ? ya.personas : '', 'aria-label': `Personas a las ${fmtTime(t)}` });
        inputs.set(t, { inp, ya });
        tomasBox.append(h('label', { class: 'cc-toma', for: inp.id }, h('span', {}, 'Toma de las ' + fmtTime(t)), inp, h('small', { class: 'muted' }, 'personas presentes')));
      }
      const ins = cs.find((c) => c.instructor)?.instructor; if (!instructor.value && ins) instructor.value = ins;
      fotosYa.replaceChildren(...fotos.filter((x) => x.fecha === f).map((x) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => verFoto(app, x, { alQuitar: () => { refrescar(); } }) }, '🖼 ' + (x.nombre || 'foto'))));
      aviso.textContent = e.opcional ? `${etiquetaDia(f)}: opcional.` : e.exige ? `${etiquetaDia(f)}: ${e.exigidas.length} toma(s) exigida(s). ${e.completo ? 'Ya está completo.' : 'Falta: ' + e.falta.join(', ') + '.'}` : '';
    };
    fecha.addEventListener('change', pintar);
    archivos.addEventListener('change', () => { lista.replaceChildren(...[...archivos.files].map((f) => h('li', {}, `${f.name} (${Math.round(f.size / 1024)} KB)${validarFoto(f) ? ' ✖ ' + validarFoto(f) : ' → se comprime antes de subir'}`))); });
    pintar();
    const form = h('div', { class: 'cc-form' },
      h('p', { class: 'form-intro' }, 'Anota lo que los instructores contaron a mano en la hoja impresa y sube la foto de la hoja como evidencia. Una toma cuenta cuando tiene cantidad; la foto es obligatoria por día.'),
      h('div', { class: 'field' }, h('label', { for: 'cc-fecha' }, 'Fecha de la hoja'), fecha), aviso, tomasBox,
      h('div', { class: 'field' }, h('label', { for: 'cc-instructor' }, 'Instructor que contó'), instructor),
      h('div', { class: 'field' }, h('label', { for: 'cc-notas' }, 'Notas'), notas),
      h('div', { class: 'field' }, h('label', { for: 'cc-fotos' }, 'Fotos de la hoja (una o más)'), archivos, h('small', { class: 'help' }, 'JPEG, PNG o WebP. Se comprimen aquí (lado mayor 1,600 px, calidad 0.7, hasta 400 KB); la original puede pesar hasta 5 MB.'), lista, fotosYa),
      h('div', { class: 'form-error', role: 'alert', hidden: true, id: 'cc-error' }));
    const error = form.querySelector('#cc-error');
    const fallo = (m) => { error.textContent = m; error.hidden = !m; };
    openModal({ title: 'Cargar conteo del día', size: 'lg', content: form, actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Guardar', variant: 'primary', onClick: async (close) => {
      fallo('');
      const f = fecha.value, e = estadoConteoDia(cfg, f, { conteos, fotos });
      if (!e.posibles.length) return fallo('Elige un día que tenga tomas.');
      const cantidades = [...inputs].map(([t, x]) => [t, x.ya, x.inp.value.trim()]).filter(([, , v]) => v !== '');
      for (const [t, , v] of cantidades) if (!/^\d+$/.test(v)) return fallo(`La cantidad de las ${fmtTime(t)} debe ser un número entero (cero si no había nadie).`);
      const nuevas = [...archivos.files];
      for (const n of nuevas) { const m = validarFoto(n); if (m) return fallo(`${n.name}: ${m}`); }
      if (!cantidades.length && !nuevas.length) return fallo('Anota al menos una cantidad o sube una foto.');
      try {
        for (const [t, ya, v] of cantidades) {
          const datos = { personas: Number(v), instructor: instructor.value.trim() || null, notas: notas.value.trim() || null };
          if (ya) await app.db.update('headcount_counts', ya.id, datos); else await app.db.insert('headcount_counts', { fecha: f, hora: t, ...datos, estado: 'aprobado' });
        }
        for (const n of nuevas) {
          const blob = await comprimirFoto(n);
          const path = rutaFotoConteo(f, uuid());
          await app.db.storage.subir(path, blob);
          await app.db.insert('evidence_files', { tipo: 'conteo', fecha: f, path, nombre: n.name, mime: 'image/jpeg', bytes: blob.size, estado: 'aprobado' });
        }
      } catch (err) { fallo('No se guardó. ' + friendlyError(err)); throw err; }
      const quedan = estadoConteoDia(cfg, f, { conteos: [...conteos.filter((c) => c.fecha !== f), ...[...inputs].filter(([, x]) => x.inp.value.trim() !== '' || x.ya).map(([t, x]) => ({ fecha: f, hora: t }))], fotos: [...fotos, ...nuevas.map(() => ({ fecha: f }))] });
      toast(quedan.completo ? 'Guardado ✔ · el día quedó completo.' : `Guardado ✔ · ${quedan.falta.length ? 'todavía ' + textoFaltaConteo(quedan) : ''}`);
      close(); refrescar();
    } }] });
  }

  const tabla = dataTable({
    rows: filas, pageSize: 20, codigo: (r) => r.fecha, caption: 'Conteo por hora, día por día',
    empty: { title: 'Aún no hay días de conteo', text: 'Ajustes define el primer y el último día del conteo (20/03 al 04/03).' },
    columns: [
      { key: 'fecha', label: 'Día', tipo: 'fecha', valor: (r) => r.fecha, class: 'col-nombre', render: (r) => h('div', {}, h('strong', {}, `${DOW[dow(r.fecha)]} ${fmtDate(r.fecha)}`), h('div', { class: 'muted' }, r.e.exige ? `${r.e.exigidas.length} toma(s): ${r.e.exigidas.map(fmtTime).join(', ')}` : r.e.opcional ? 'opcional (toma de las 8 am, si hay instructor)' : 'sin tomas')) },
      { key: 'tomas', label: 'Cantidades', sortable: false, render: (r) => (r.cs.length ? h('div', {}, r.cs.map((c) => h('div', { 'data-toma-cargada': hm(c.hora) }, c.desde_papel ? h('span', { class: 'etiqueta-papel', 'data-desde-papel': '' }, 'Desde hoja en papel ') : null, `${fmtTime(hm(c.hora))}: `, h('strong', {}, String(c.personas)), c.instructor ? h('span', { class: 'muted' }, ` · ${c.instructor}`) : null))) : h('span', { class: 'muted' }, r.e.exige ? 'sin cantidades' : r.e.opcional ? 'opcional' : '—')) },
      { key: 'fotos', label: 'Foto de la hoja', valor: (r) => r.fs.length, tipo: 'numero', render: (r) => (r.fs.length ? h('div', { class: 'btn-row' }, r.fs.map((x, i) => h('button', { type: 'button', class: 'btn btn-sm', 'data-ver-foto': r.fecha, onclick: () => verFoto(app, x, esAdmin ? { alQuitar: refrescar } : {}) }, `🖼 Ver foto ${r.fs.length > 1 ? i + 1 : ''}`.trim()))) : h('span', { class: 'muted', 'data-sin-evidencia': r.cs.some((c) => c.desde_papel) ? '' : null }, r.cs.some((c) => c.desde_papel) ? 'sin evidencia (agrega la foto de la hoja)' : r.e.exige ? 'sin foto' : r.e.opcional ? 'opcional' : '—')) },
      { key: 'estado', label: 'Estado', valor: (r) => estadoDe(r).txt, class: 'col-estado', render: (r) => h('span', { 'data-conteo-estado': estadoDe(r).clave }, estadoDe(r).badge) },
      ...(esAdmin ? [{ key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (r) => (r.e.posibles.length ? h('button', { type: 'button', class: ['btn', 'btn-sm', r.e.exige && 'btn-primary'], 'data-cargar-dia': r.fecha, onclick: () => cargar(r.fecha) }, r.cs.length || r.fs.length ? 'Editar' : r.e.opcional ? 'Cargar (opcional)' : 'Cargar') : '') }] : []),
    ],
  });

  // ---------------------------------------------------------------- resumen por toma (admin y dueño)
  function tarjetaResumen() {
    const filasR = resumenPorToma({ conteos, cfg, params: P, hoy });
    const fmtN = (n) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));
    const aforoCelda = (x) => {
      if (!x.esPico) return h('span', { class: 'muted' }, '—');
      if (!x.aforo.definido) return h('span', { 'data-aforo': 'sin_definir' }, h('span', { class: 'muted' }, 'Sin definir'), ' ', esAdmin ? h('a', { href: '#/ajustes' }, 'Definir en Ajustes') : null);
      const sem = x.aforo.semaforo;
      return sem ? h('span', { 'data-aforo': sem.clave }, badge(`${sem.icono} ${sem.texto}`, { dentro: 'verde', cerca: 'amarillo', superado: 'rojo' }[sem.clave]), h('small', { class: 'muted' }, ` máx. ${x.aforo.base} de ${x.aforo.valor}`)) : h('span', { class: 'muted', 'data-aforo': 'sin_datos' }, `Aforo ${x.aforo.valor}; aún sin conteos`);
    };
    return card('Resumen por toma',
      h('p', { class: 'muted', id: 'conteo-nota-general' }, NOTA_CONTEO_GENERAL),
      dataTable({ rows: filasR, pageSize: 10, dense: true, caption: 'Resumen del conteo por toma', empty: { title: 'Sin tomas definidas', text: 'Ajustes define las tomas del conteo.' },
        columns: [
          { key: 'toma', label: 'Toma', sortable: false, render: (x) => h('div', {}, h('strong', {}, fmtTime(x.toma)), x.pocosDatos ? h('div', { class: 'muted', 'data-pocos-datos': x.toma }, '⚠ Pocos datos (menos de 3 conteos)') : null) },
          { key: 'v', label: 'Veces contada', sortable: false, class: 'num', render: (x) => x.ventana.veces },
          { key: 'p', label: 'Promedio', sortable: false, class: 'num', render: (x) => fmtN(x.ventana.promedio) },
          { key: 'm', label: 'Máximo', sortable: false, class: 'num', render: (x) => fmtN(x.ventana.maximo) },
          { key: 'v7', label: 'Últimos 7 días: veces', sortable: false, class: 'num', render: (x) => x.ultimos7.veces },
          { key: 'p7', label: 'Últimos 7 días: promedio', sortable: false, class: 'num', render: (x) => fmtN(x.ultimos7.promedio) },
          { key: 'm7', label: 'Últimos 7 días: máximo', sortable: false, class: 'num', render: (x) => fmtN(x.ultimos7.maximo) },
          { key: 'a', label: 'Aforo seguro (solo hora pico)', sortable: false, render: aforoCelda },
        ] }));
  }

  return h('div', {},
    pageHeader('Conteo por hora', { subtitle: fmtDayLong(hoy), help: 'Los instructores de turno cuentan a mano a las las tomas configuradas (solo las tomas que caen dentro del horario de atención) en la hoja impresa, de lunes a sábado; el domingo es opcional. El conteo es el total de personas en el negocio, no por clase. Cada día, el administrador sube la foto de la hoja y anota las cantidades. Una toma cuenta cuando tiene cantidad; la foto es obligatoria por día. Con esto se calculan los días llenos de la hoja.',
      actions: esAdmin ? [h('a', { class: 'btn', href: '#/conteo-impreso', 'data-ir-impreso': '' }, 'Imprimir hoja para instructores'), h('button', { type: 'button', class: 'btn btn-primary', 'data-cargar-conteo': '', onclick: () => cargar() }, '+ Cargar conteo del día')] : null }),
    h('div', { class: 'grid grid-3' },
      card('Días completos', h('p', { class: 'kpi-value', id: 'conteo-completos' }, `${completos} de ${exigeDias}`), h('p', { class: 'muted' }, 'Con todas sus tomas y su foto. El domingo es opcional y no cuenta.')),
      card('Tomas con cantidad', h('p', { class: 'kpi-value', id: 'conteo-tomas' }, `${cargadas} de ${totalTomas}`), h('p', { class: 'muted' }, `Del ${fmtDate(cfg.iniCon)} al ${fmtDate(cfg.finCon)}, de lunes a sábado, según el horario de atención.${opcionalesCargadas ? ` Además, ${opcionalesCargadas} de domingo (opcional).` : ''}`)),
      card('Por revisar', h('p', { class: 'kpi-value', id: 'conteo-por-cargar' }, String(porCargar)), h('p', { class: 'muted' }, `${porCargar} día(s) por cargar o completar${sinEv ? ` · ${sinEv} sin evidencia (falta la foto)` : ''}.`))),
    tarjetaResumen(),
    card(null, tabla));
}
