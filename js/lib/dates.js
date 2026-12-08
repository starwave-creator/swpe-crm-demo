// Fechas en formato ISO (aaaa-mm-dd) y zona horaria de Lima. Sin dependencias.
export const TZ = 'America/Lima';
export const DOW = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DOW_CORTO = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const parseISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const toISO = (dt) => dt.toISOString().slice(0, 10);
export const isISO = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseISO(s).getTime()) && toISO(parseISO(s)) === s;
export const addDays = (iso, n) => toISO(new Date(parseISO(iso).getTime() + n * 864e5));
export const diffDays = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Fecha de hoy en Lima como aaaa-mm-dd. */
export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
/** Día de la semana 1 = lunes ... 7 = domingo. */
export const dow = (iso) => { const d = parseISO(iso).getUTCDay(); return d === 0 ? 7 : d; };
/** Lunes de la semana de esa fecha. */
export const weekStart = (iso) => addDays(iso, -(dow(iso) - 1));
export const weekEnd = (iso) => addDays(weekStart(iso), 6);
export function dateRange(a, b) { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; }
export function weeksBetween(a, b) { const out = []; for (let w = weekStart(a); w <= b; w = addDays(w, 7)) out.push(w); return out; }
export const inRange = (d, a, b) => d >= a && (b == null || d <= b);

/** dd/mm/aaaa */
export function fmtDate(iso) { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; }
/** dd/mm */
export function fmtDay(iso) { if (!iso) return ''; const [, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}`; }
export function fmtDayLong(iso) { if (!iso) return ''; const d = parseISO(iso); return `${DOW[dow(iso)].toLowerCase()} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; }
export function fmtMonthYear(iso) { const d = parseISO(iso); return `${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; }
/** '19:30' -> '7:30 pm' */
export function fmtTime(t) {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  const suf = h >= 12 ? 'pm' : 'am';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${suf}` : `${hh} ${suf}`;
}
export const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
/** Marca de tiempo -> '20/11 3:45 pm' (hora de Lima). */
export function fmtDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('es-PE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute} ${String(parts.dayPeriod || '').replace(/\./g, '').replace(/\s/g, '').toLowerCase()}`;
}
/** Marca de tiempo -> '20/11/2026 15:45' (dd/mm/aaaa hh:mm, hora de Lima, siempre con año). */
export function fmtDateTimeFull(ts) {
  if (!ts) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('es-PE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}
/** Marca de tiempo -> fecha ISO de Lima. */
export const tsToISO = (ts) => (ts ? todayISO(new Date(ts)) : null);
/** 'dd/mm/aaaa' (o 'dd/mm' con año por defecto) -> ISO o null. */
export function parseDMY(s, defaultYear) {
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!m) return null;
  let y = m[3] ? Number(m[3]) : defaultYear;
  if (!y) return null;
  if (y < 100) y += 2000;
  const iso = `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  return isISO(iso) ? iso : null;
}
