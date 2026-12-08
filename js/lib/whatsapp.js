// El número de WhatsApp vive en UN solo lugar: Ajustes (whatsapp_numero). Todo texto lo escribe como {{whatsapp}}
// y se resuelve al mostrarlo. Mientras el dueño no lo confirme, sale "(provisional)".
export const MARCADOR = '{{whatsapp}}';

export const soloDigitos = (n) => String(n ?? '').replace(/\D/g, '').replace(/^51(?=\d{9}$)/, '');
export function formatearNumero(n) {
  const d = soloDigitos(n);
  return d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : d;
}
export const numeroConfirmado = (params) => params?.whatsapp_confirmado === true;
/** Número tal como se muestra: "999 999 999" o "999 999 999 (provisional)". Sin número cargado: "(sin número en Ajustes)". */
export function numeroVisible(params) {
  const n = formatearNumero(params?.whatsapp_numero);
  if (!n) return '(sin número en Ajustes)';
  return numeroConfirmado(params) ? n : `${n} (provisional)`;
}
/** Reemplaza {{whatsapp}} en un texto por el número de Ajustes (con "(provisional)" si hace falta). */
export function resolverWhatsapp(texto, params) {
  return String(texto ?? '').split(MARCADOR).join(numeroVisible(params));
}
export const contieneMarcador = (texto) => String(texto ?? '').includes(MARCADOR);
/** Enlace wa.me al número del negocio, con texto prellenado (el enlace lleva solo dígitos). */
export function enlaceNegocio(params, texto) {
  const d = soloDigitos(params?.whatsapp_numero);
  return `https://wa.me/51${d}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
}
/** Enlace wa.me al celular de un socio, con el mensaje de la plantilla ya completado. */
export function enlaceSocio(celular, texto) {
  const d = soloDigitos(celular);
  return `https://wa.me/51${d}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
}
/** Completa una plantilla con el nombre y resuelve el número. Lo que sigue entre [corchetes] lo completa quien envía. */
export function completarPlantilla(cuerpo, { nombre, params, mostrarProvisional = false } = {}) {
  // Para enviar a una persona se usa el número limpio; "(provisional)" solo se muestra en pantalla (mostrarProvisional).
  let t = mostrarProvisional ? resolverWhatsapp(cuerpo, params) : String(cuerpo ?? '').split(MARCADOR).join(formatearNumero(params?.whatsapp_numero));
  if (nombre) t = t.replace(/\[nombre\]/gi, nombre);
  return t;
}
/** ¿Hay que avisar que no se imprima todavía? */
export const avisoNoImprimir = (params) => !numeroConfirmado(params);
