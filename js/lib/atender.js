// Ronda 16A: reglas del formulario "Atender ahora" (funciones puras; las mismas que aplica la base en public._preparar_resultado y la demo en prepararResultado, con los mismos mensajes).
//   Contestó, le interesa  -> fecha OBLIGATORIA = próximo contacto (sigue abierto)        Agendó visita -> fecha OBLIGATORIA = de la visita (sigue abierto)
//   Vino                   -> fecha OPCIONAL = cuándo se inscribiría (sigue abierto)      No contestó   -> fecha OBLIGATORIA = próximo intento (la pantalla sugiere hoy + N días)
//   Posponer hasta         -> fecha OBLIGATORIA, el contacto se esconde para todos hasta esa fecha
//   Se inscribió o renovó, no le interesa, número equivocado, pidió no ser contactado -> sin fecha (cierran; si llega una fecha se ignora)
import { addDays } from './dates.js';

export const MAX_NOTA = 300;
/** Qué pide cada resultado: 'obligatoria', 'opcional' o 'ninguna'. */
export function reglaFecha(clave, efecto) {
  if (efecto === 'posponer') return 'obligatoria';
  if (['contesto_interesa', 'agendo_visita', 'no_contesto'].includes(clave)) return 'obligatoria';
  return clave === 'vino' ? 'opcional' : 'ninguna';
}
/** Cómo se llama la fecha en cada resultado (en palabras de todos los días). */
export function nombreFecha(clave, efecto) {
  if (efecto === 'posponer') return 'No escribirle hasta';
  return { contesto_interesa: 'Próximo contacto', agendo_visita: 'Fecha de la visita', no_contesto: 'Fecha del próximo intento', vino: 'Cuándo se inscribiría (si lo sabes)' }[clave] || 'Fecha';
}
/** Fecha que la pantalla deja escrita de antemano: solo "No contestó" (hoy + días sugeridos del parámetro). */
export function fechaSugerida(clave, hoy, dias = 2) {
  return clave === 'no_contesto' ? addDays(hoy, Math.max(0, Math.round(Number(dias) || 0))) : '';
}
/** Qué dice la pantalla cuando el contacto es frío y el resultado lo convierte en consulta (la base lo hace en la misma operación). */
export const RESULTADOS_QUE_CONVIERTEN = ['contesto_interesa', 'agendo_visita', 'vino'];
export const AVISO_FRIO_A_CONSULTA = 'Es un contacto frío: pasará a consulta por 30 días';
export const cuentaCaracteres = (t) => [...String(t ?? '').trim()].length;
/** Mensaje (en español simple) si la fecha o la nota no sirven; '' si todo está bien. */
export function validarAtencion({ clave, efecto, fecha, nota, hoy }) {
  const largo = cuentaCaracteres(nota);
  if (largo > MAX_NOTA) return `La nota admite hasta ${MAX_NOTA} caracteres (escribiste ${largo}).`;
  const regla = reglaFecha(clave, efecto);
  if (efecto === 'posponer') return fecha ? '' : 'Pon la fecha hasta la que se pospone.';
  if (regla === 'obligatoria' && !fecha) return clave === 'agendo_visita' ? 'Pon la fecha de la visita.' : clave === 'no_contesto' ? 'Pon la fecha del próximo intento.' : 'Pon la fecha del próximo contacto.';
  if (regla !== 'ninguna' && fecha && fecha < hoy) return 'La fecha no puede ser anterior a hoy.';
  return '';
}
