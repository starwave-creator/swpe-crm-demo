// Generador de calendario iCalendar (RFC 5545) para el administrador (ronda 8, bloque 5): UNA sola función arma cada archivo .ics.
// El iPhone pone el color por CALENDARIO, no por evento, así que se descargan 4 archivos (uno por tipo) y se crea un calendario por cada uno.
// Cada evento: título con etiqueta, día completo en la fecha límite (o con hora solo si el ítem ya tiene hora), alarma, identificador fijo (UID) para que al importar
// otra vez se ACTUALICE y no se duplique, y descripción con responsable, estado y nota. Nunca lleva datos personales de socios.
import { addDays, weekStart } from './dates.js';
import { NOMBRE_NEGOCIO_DEFECTO } from './parametros-negocio.js';   // solo el valor de respaldo: el nombre llega como opción `negocio`

export const TZ = 'America/Lima';
export const TIPOS_ICS = {
  entregable: { etiqueta: 'Entregable', plural: 'entregables', archivo: 'AL-entregables.ics', calendario: 'AL Entregables', alarma: 'P1D', alarmaTxt: '1 día antes' },
  tarea: { etiqueta: 'Tarea', plural: 'tareas', archivo: 'AL-tareas.ics', calendario: 'AL Tareas', alarma: 'P1D', alarmaTxt: '1 día antes' },
  puerta: { etiqueta: 'Puerta', plural: 'puertas', archivo: 'AL-puertas.ics', calendario: 'AL Puertas', alarma: 'P1D', alarmaTxt: '1 día antes' },
  decision: { etiqueta: 'Decisión', plural: 'decisiones', archivo: 'AL-decisiones.ics', calendario: 'AL Decisiones', alarma: 'P3D', alarmaTxt: '3 días antes' },
};
export const ORDEN_TIPOS = ['entregable', 'tarea', 'puerta', 'decision'];
const enc = new TextEncoder();

/** Escapa un valor de texto: barra, punto y coma, coma y saltos de línea (RFC 5545 3.3.11). */
export const escapar = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
/** Parte una línea en trozos de máximo 75 octetos (UTF-8) sin cortar un carácter por la mitad; la continuación empieza con un espacio. */
export function plegar(linea) {
  if (enc.encode(linea).length <= 75) return linea;
  const partes = []; let actual = '', bytes = 0, limite = 75;
  for (const ch of linea) {
    const n = enc.encode(ch).length;
    if (bytes + n > limite) { partes.push(actual); actual = ''; bytes = 0; limite = 74; }   // la continuación gasta 1 octeto en el espacio inicial
    actual += ch; bytes += n;
  }
  partes.push(actual);
  return partes.join('\r\n ');
}
const sinGuiones = (iso) => iso.replace(/-/g, '');
const stamp = (ahoraIso) => new Date(ahoraIso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
/** Número de revisión creciente (SEQUENCE): minutos desde 2020-01-01 UTC del momento en que se genera el archivo, para que al reimportar se actualice. */
export const secuenciaDe = (ahoraIso) => Math.max(0, Math.floor((Date.parse(ahoraIso) - Date.UTC(2020, 0, 1)) / 60000));

const VTIMEZONE = ['BEGIN:VTIMEZONE', `TZID:${TZ}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0500', 'TZNAME:-05', 'END:STANDARD', 'END:VTIMEZONE'];

/**
 * item: { tipo, id, titulo, fecha (aaaa-mm-dd), hora? ('HH:MM'), responsable, estado, nota }. Devuelve las líneas (sin plegar) del VEVENT.
 */
export function lineasEvento(item, { ahora, sequence }) {
  const t = TIPOS_ICS[item.tipo];
  if (!t) throw new Error('Tipo de pendiente no válido: ' + item.tipo);
  if (!item.fecha) throw new Error('Un evento necesita fecha: ' + item.titulo);
  const L = ['BEGIN:VEVENT', `UID:${item.tipo}-${item.id}@crmdemo`, `DTSTAMP:${stamp(ahora)}`, `SEQUENCE:${sequence}`];
  if (item.hora) {
    const [hh, mm] = item.hora.split(':').map(Number), fin = new Date(Date.UTC(2000, 0, 1, hh + 1, mm));
    L.push(`DTSTART;TZID=${TZ}:${sinGuiones(item.fecha)}T${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`);
    L.push(`DTEND;TZID=${TZ}:${sinGuiones(item.fecha)}T${String(fin.getUTCHours()).padStart(2, '0')}${String(fin.getUTCMinutes()).padStart(2, '0')}00`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${sinGuiones(item.fecha)}`, `DTEND;VALUE=DATE:${sinGuiones(addDays(item.fecha, 1))}`);   // día completo: el fin es el día siguiente (exclusivo)
  }
  L.push(`SUMMARY:${escapar(`[${t.etiqueta}] ${item.titulo}`)}`);
  const desc = [item.responsable ? `Responsable: ${item.responsable}` : null, item.estado ? `Estado: ${item.estado}` : null, item.nota ? `Nota: ${String(item.nota).trim().slice(0, 200)}` : null].filter(Boolean).join('\n');
  if (desc) L.push(`DESCRIPTION:${escapar(desc)}`);
  L.push(`CATEGORIES:${escapar(t.etiqueta)}`, 'TRANSP:TRANSPARENT', 'STATUS:CONFIRMED',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapar(`[${t.etiqueta}] ${item.titulo}`)}`, `TRIGGER:-${t.alarma}`, 'END:VALARM', 'END:VEVENT');
  return L;
}
/** Un archivo .ics con los eventos de un tipo (o de un solo ítem: calendarioIcs(tipo, [item])). Termina con CRLF. */
export function calendarioIcs(tipo, items, { ahora = new Date().toISOString(), nombre, negocio = NOMBRE_NEGOCIO_DEFECTO } = {}) {
  const t = TIPOS_ICS[tipo], sequence = secuenciaDe(ahora);
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${String(negocio).replace(/[\r\n/;]/g, ' ')}//Centro de control//ES`, 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapar(nombre || t.calendario)}`, `X-WR-TIMEZONE:${TZ}`, ...VTIMEZONE];
  for (const it of items) L.push(...lineasEvento({ ...it, tipo }, { ahora, sequence }));
  L.push('END:VCALENDAR');
  return L.map(plegar).join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------ de los datos de la herramienta a ítems de calendario
const ESTADO_TAREA = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho', bloqueado: 'Bloqueado' };
const ESTADO_ENT = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho' };
const SEMAFORO = { verde: 'Verde: adelante', amarillo: 'Amarillo: con ajustes', rojo: 'Rojo: no se avanza' };
/** Une tareas, entregables, puertas y decisiones en una sola lista: { tipo, id, titulo, fecha|null, responsable, estado, nota, pendiente }. nombre(id) da el nombre de una persona. */
export function itemsDePendientes({ tareas = [], entregables = [], puertas = [], decisiones = [], nombre = () => '' }) {
  return [
    ...entregables.map((d) => ({ tipo: 'entregable', id: d.id, titulo: d.nombre, fecha: d.fecha_limite || null, hora: null, responsable: nombre(d.responsable_id) || 'Sin asignar', estado: ESTADO_ENT[d.estado] || d.estado, nota: d.notas || null, pendiente: d.estado !== 'hecho' })),
    ...tareas.map((t) => ({ tipo: 'tarea', id: t.id, titulo: t.titulo, fecha: t.fecha_limite || null, hora: null, responsable: nombre(t.responsable_id) || 'Sin asignar', estado: ESTADO_TAREA[t.estado] || t.estado, nota: t.notas || null, pendiente: t.estado !== 'hecho' })),
    ...puertas.map((g) => ({ tipo: 'puerta', id: g.id, titulo: `Puerta ${g.numero}: ${g.nombre}`, fecha: g.fecha || null, hora: null, responsable: 'Administrador y dueño', estado: g.semaforo ? SEMAFORO[g.semaforo] : 'Sin decidir', nota: g.notas || null, pendiente: !g.semaforo })),
    ...decisiones.map((d) => ({ tipo: 'decision', id: d.id, titulo: d.titulo, fecha: d.fecha_limite || null, hora: null, responsable: 'Dueño', estado: d.estado === 'resuelta' ? 'Resuelta' : 'Pendiente', nota: d.nota || null, pendiente: d.estado !== 'resuelta' })),
  ];
}
export const PERIODOS = [['semana', 'Esta semana'], ['proximos30', 'Próximos 30 días'], ['todo', 'Todo']];
/** Filtros de "Agregar todo": tipo ('todos' o uno), periodo y solo pendientes. Lo que no tiene fecha NO entra (va a "Sin fecha"). */
export function filtrarItems(items, { tipo = 'todos', periodo = 'todo', soloPendientes = true, hoy }) {
  const desde = periodo === 'semana' ? weekStart(hoy) : periodo === 'proximos30' ? hoy : null, hasta = periodo === 'semana' ? addDays(weekStart(hoy), 6) : periodo === 'proximos30' ? addDays(hoy, 30) : null;
  return items.filter((i) => i.fecha && (tipo === 'todos' || i.tipo === tipo) && (!soloPendientes || i.pendiente) && (!desde || (i.fecha >= desde && i.fecha <= hasta)))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.titulo.localeCompare(b.titulo)));
}
/** Los ítems sin fecha (solo pueden ser tareas o entregables: las puertas y decisiones tienen fecha obligatoria). */
export const itemsSinFecha = (items, { soloPendientes = true } = {}) => items.filter((i) => !i.fecha && (!soloPendientes || i.pendiente));
/** Reparte los ítems en los 4 archivos: { entregable: [...], tarea: [...], puerta: [...], decision: [...] }. */
export const porTipo = (items) => Object.fromEntries(ORDEN_TIPOS.map((t) => [t, items.filter((i) => i.tipo === t)]));
/** Archivos a descargar: solo los tipos con eventos. [{ archivo, texto, n }]. */
export function archivosIcs(items, { ahora, negocio } = {}) {
  const g = porTipo(items);
  return ORDEN_TIPOS.filter((t) => g[t].length).map((t) => ({ tipo: t, archivo: TIPOS_ICS[t].archivo, texto: calendarioIcs(t, g[t], { ahora, negocio }), n: g[t].length }));
}
