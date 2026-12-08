// Moneda en soles: S/ 1,234.50 (sin decimales si el monto es entero y dec = 'auto').
export function fmtSoles(n, dec = 'auto') {
  if (n == null || n === '' || Number.isNaN(Number(n))) return '—';
  const x = Number(n);
  const d = dec === 'auto' ? (Number.isInteger(x) ? 0 : 2) : dec;
  return 'S/ ' + x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
export const fmtInt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }));
export const fmtDec = (n, d = 1) => (n == null ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
