// Importar y exportar socios por CSV (solo administrador). Sirve para pasar los socios del cuaderno (informe 2.1).
// Antes de guardar se revisan duplicados por DNI y celular, y solo se importan las filas válidas.
import { h, downloadText } from '../ui/dom.js';
import { openModal, toast, friendlyError } from '../ui/modal.js';
import { toCSV, parseCSV } from '../lib/csv.js';
import { CAMPOS_SOCIO, socioDesdeFila } from '../lib/socio-campos.js';
import { normalizarCelular, nombreCompleto, estadoSocio } from '../lib/socios.js';
import { isISO, parseDMY, fmtDate } from '../lib/dates.js';

const EXTRA = ['plan', 'fecha_inicio', 'fecha_fin', 'monto', 'matricula'];   // matricula es OPCIONAL: si falta, 0
const cols = () => [...CAMPOS_SOCIO.filter((c) => c.csv).map((c) => c.name), ...EXTRA];
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function descargarPlantilla() {
  const ejemplo = { nombres: 'Ana', apellidos: 'Pérez', dni: '12345678', fecha_nacimiento: '14/03/1990', celular: '987654321', correo: '', distrito: 'Los Olivos', contacto_emergencia_nombre: 'Luis Pérez', contacto_emergencia_celular: '911222333', como_llego: 'No sabe / no dijo', autoriza_novedades: 'si', notas: '', plan: '3 meses más 15 días', fecha_inicio: '20/10/2026', fecha_fin: '04/02/2027', monto: '250' };
  downloadText('plantilla-socios.csv', toCSV([ejemplo], cols().map((key) => ({ key }))), 'text/csv;charset=utf-8');
}

export async function exportarSocios(app, { socios, dnis, filasPorId }) {
  const rows = socios.map((s) => { const f = filasPorId.get(s.id); return { ...s, dni: dnis.get(s.id) || '', autoriza_novedades: s.autoriza_novedades ? 'si' : 'no', situacion: s.situacion === 'baja' ? 'baja' : 'activo', vence: f?.est.fin || '', estado: f?.est.etiqueta || '', detalle_estado: [f?.est.texto, f?.est.detalle].filter(Boolean).join(' · ') }; });
  downloadText(`socios-${app.hoy()}.csv`, toCSV(rows, [...CAMPOS_SOCIO.filter((c) => c.csv).map((c) => ({ key: c.name })), { key: 'situacion' }, { key: 'vence' }, { key: 'estado' }, { key: 'detalle_estado' }]), 'text/csv;charset=utf-8');
  toast('Guardado ✔ · archivo descargado.');
}

export function abrirImportacion(app, { socios, dnis, planes, onDone }) {
  const file = h('input', { type: 'file', accept: '.csv,text/csv', id: 'imp-socios' });
  const salida = h('div', {});
  let validas = [];
  const dniExistentes = new Set([...dnis.values()]);
  const celExistentes = new Map(socios.filter((s) => s.celular).map((s) => [s.celular, nombreCompleto(s)]));
  const analizar = async () => {
    salida.replaceChildren(); validas = [];
    const f = file.files[0]; if (!f) return;
    const { headers, rows } = parseCSV(await f.text());
    const falta = ['nombres', 'apellidos', 'dni'].filter((c) => !headers.includes(c));
    if (falta.length) { salida.append(h('div', { class: 'form-error' }, 'Faltan columnas: ' + falta.join(', ') + '. Descarga la plantilla.')); return; }
    const vistoDni = new Set(), vistoCel = new Set();
    const avisos = [], dupDni = [], dupCel = [], malas = [];
    rows.forEach((r, i) => {
      const n = i + 2;
      const { datos, errores } = socioDesdeFila(r, { normalizarCelular, isISO, parseDMY });
      if (errores.length) return malas.push(`Fila ${n} (${datos.nombres || '¿?'}): ${errores.join(', ')}.`);
      if (dniExistentes.has(datos.dni) || vistoDni.has(datos.dni)) return dupDni.push(`Fila ${n}: ${datos.nombres} ${datos.apellidos} · el DNI ya existe${vistoDni.has(datos.dni) ? ' en el mismo archivo' : ''}.`);
      vistoDni.add(datos.dni);
      const celRep = datos.celular && (celExistentes.get(datos.celular) || (vistoCel.has(datos.celular) ? 'otra fila del archivo' : null));
      if (celRep) dupCel.push(`Fila ${n}: ${datos.nombres} ${datos.apellidos} · el celular ya figura en ${celRep}.`);
      if (datos.celular) vistoCel.add(datos.celular);
      const p = r.plan ? planes.find((x) => norm(x.nombre) === norm(r.plan) || norm(x.nombre).startsWith(norm(r.plan))) : null;
      if (r.plan && !p) avisos.push(`Fila ${n}: no se encontró el plan "${r.plan}"; el socio se importa sin plan.`);
      const fin = r.fecha_fin ? (isISO(r.fecha_fin) ? r.fecha_fin : parseDMY(r.fecha_fin)) : null, ini = r.fecha_inicio ? (isISO(r.fecha_inicio) ? r.fecha_inicio : parseDMY(r.fecha_inicio)) : null;
      if ((r.fecha_fin && !fin) || (r.fecha_inicio && !ini)) return malas.push(`Fila ${n} (${datos.nombres}): fecha de inicio o fin no válida (usa dd/mm/aaaa).`);
      const monto = r.monto ? Number(r.monto) : 0, matricula = r.matricula ? Number(String(r.matricula).replace(',', '.')) : 0;
      if (Number.isNaN(monto) || Number.isNaN(matricula) || matricula < 0 || matricula > monto) return malas.push(`Fila ${n} (${datos.nombres}): la matrícula debe ser un número entre 0 y el monto.`);
      validas.push({ datos, plan: p, ini: ini || fin, fin, monto, matricula, celRep: !!celRep });
    });
    salida.append(h('p', {}, h('strong', {}, `${validas.length} socio(s) listos para importar`), ` · ${dupDni.length} con DNI repetido (se omiten) · ${dupCel.length} con celular repetido (se importan, revísalos) · ${malas.length} con errores (se omiten).`),
      ...[['Con errores', malas], ['DNI repetido', dupDni], ['Celular repetido', dupCel], ['Avisos', avisos]].filter(([, l]) => l.length).map(([t, l]) => h('details', {}, h('summary', {}, `${t} (${l.length})`), h('ul', {}, l.slice(0, 20).map((x) => h('li', {}, x))))));
  };
  file.addEventListener('change', analizar);
  return openModal({
    title: 'Importar socios desde CSV', size: 'lg',
    content: h('div', {}, h('p', {}, 'Para pasar los socios del cuaderno. Columnas: ', h('code', {}, cols().join(', '))),
      h('p', { class: 'muted' }, 'Las fechas van como dd/mm/aaaa. Si pones "fecha_fin" (y "plan" y "monto"), se crea también su membresía. La columna "matricula" es opcional (si falta, 0): es la parte del monto que fue matrícula. No incluyas datos de salud. Los socios importados quedan aprobados.'),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: descargarPlantilla }, 'Descargar plantilla'),
      h('div', { class: 'field', style: { marginTop: '.75rem' } }, h('label', { for: 'imp-socios' }, 'Archivo CSV'), file), salida),
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Importar los socios válidos', variant: 'primary', onClick: async (close) => {
      if (!validas.length) { toast('No hay filas válidas para importar.', 'error'); return; }
      let ok = 0; const fallos = [];
      for (const v of validas) {
        try {
          const m = await app.db.rpc('agregar_socio', { p: { ...v.datos, estado: 'aprobado', situacion: 'activo', autoriza_fecha: v.datos.autoriza_novedades ? app.hoy() : null, autoriza_origen: v.datos.autoriza_novedades ? 'Importado del cuaderno' : null } });
          if (v.fin) await app.db.insert('memberships', { member_id: m.id, offer_id: v.plan?.offer_id || null, plan_id: v.plan?.id || null, tipo: 'inscripcion_nueva', fecha_inicio: v.ini, fecha_fin: v.fin, precio_plan: v.plan ? Number(v.plan.precio) : null, monto_cobrado: v.monto, matricula_cobrada: v.matricula || 0, medio_pago: 'efectivo', fecha_pago: v.ini, notas: 'Importado del cuaderno', estado: 'aprobado' });
          ok++;
        } catch (e) { fallos.push(`${v.datos.nombres} ${v.datos.apellidos}: ${friendlyError(e)}`); }
      }
      if (fallos.length) { salida.append(h('div', { class: 'form-error' }, `Se importaron ${ok}. No se pudieron importar: ${fallos.slice(0, 5).join(' · ')}`)); if (ok) onDone && onDone(); return; }
      toast(`Guardado ✔ · ${ok} socio(s) importados.`); close(); onDone && onDone();
    } }],
  });
}
