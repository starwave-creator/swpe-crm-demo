// Horario de clases: huecos (valle). (La ocupación contra el conteo por hora se quitó en la ronda 6: el conteo es general, no por clase.)
import { hhmm } from './dates.js';

const mins = (t) => { const [h, m] = hhmm(t).split(':').map(Number); return h * 60 + (m || 0); };
export const bloqueProgramado = (b) => b.dia != null && b.hora_inicio && b.hora_fin;

/** Horas completas sin clase dentro del horario de atención, por día (1 a 7). Ayuda a ver el valle. */
export function huecosPorDia(bloques, atencion, desdeH = 6, hastaH = 22) {
  const res = {};
  for (let d = 1; d <= 7; d++) {
    const at = atencion.find((a) => a.dia === d);
    res[d] = [];
    if (!at || !at.abre || !at.cierra) continue;
    const ab = Math.max(mins(at.abre), desdeH * 60), ci = Math.min(mins(at.cierra), hastaH * 60);
    for (let h = Math.ceil(ab / 60); (h + 1) * 60 <= ci; h++) {
      const ocupado = bloques.some((b) => b.activa !== false && bloqueProgramado(b) && b.dia === d && mins(b.hora_inicio) < (h + 1) * 60 && mins(b.hora_fin) > h * 60);
      if (!ocupado) res[d].push(h);
    }
  }
  return res;
}
export const esPico = (b) => bloqueProgramado(b) && mins(b.hora_inicio) >= 19 * 60 && mins(b.hora_inicio) < 20 * 60;
export { mins };
