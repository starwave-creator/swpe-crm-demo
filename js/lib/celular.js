// Celular normalizado a 9 dígitos (sin +51, espacios ni guiones). LA ÚNICA función en pantalla; el servidor tiene su equivalente public.celular9()
// y una prueba compara las dos con los mismos casos. Devuelve null si no son 9 dígitos (o 11 con el 51 delante).
export function celular9(s) {
  if (s == null) return null;
  const d = String(s).replace(/\D/g, '');
  if (/^51\d{9}$/.test(d)) return d.slice(2);
  if (/^\d{9}$/.test(d)) return d;
  return null;
}
/** Para escribir por WhatsApp (con el 51 delante). */
export const celularWa = (s) => { const c = celular9(s); return c ? '51' + c : null; };
/** 999 888 777 */
export const celularBonito = (s) => { const c = celular9(s); return c ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6)}` : String(s || ''); };
