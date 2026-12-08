// Buscador de la cola de contactos y aviso de número duplicado (ronda 7, punto 7). Funciones puras.
import { celular9 } from './celular.js';
import { fmtDate } from './dates.js';

/** Minúsculas y sin tildes. */
export const normBusqueda = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/**
 * ¿La fila coincide con lo escrito? Por nombre (sin tildes ni mayúsculas), por celular (3 o más dígitos) o por DNI: el administrador busca por el DNI completo y el equipo
 * por los últimos 4 dígitos (lo único que ve). dnis: Map de member_id -> { completo?, ultimos4? }.
 */
export function coincideBusqueda(item, texto, dnis = new Map()) {
  const t = normBusqueda(texto);
  if (!t) return true;
  if (normBusqueda(item.nombre).includes(t)) return true;
  const dig = String(texto).replace(/\D/g, '');
  if (dig.length >= 3 && String(item.celular9 || '').includes(dig)) return true;
  const d = dnis.get(item.fuenteId);
  if (d && dig.length >= 4) { if (d.completo && String(d.completo).includes(dig)) return true; if (dig.length === 4 && d.ultimos4 === dig) return true; }
  return false;
}

/** Cómo está hoy una persona de la base, en palabras simples (libre, reservada por X, en pausa hasta el dd/mm, atendida hoy, inscrita el dd/mm). */
export function estadoEnPalabras(item, { yo = null } = {}) {
  if (!item) return 'ya figura en nuestra base';
  if (item.inscrito) return `inscrita el ${fmtDate(item.inscrito.fecha)} (registrado por ${item.inscrito.por || 'alguien del equipo'}); está bloqueada en la cola`;
  if (item.enPausa) return `en pausa hasta el ${fmtDate(item.pausaHasta)}`;
  if (item.reserva?.modo === 'atencion_directa') return 'atendida hoy en persona';
  if (item.reserva?.estado === 'trabajada') return 'atendida hoy (ya tiene su resultado)';
  if (item.reserva) return item.reserva.usuario_id === yo ? 'reservada por ti' : `reservada por ${item.reservadoPor || item.reserva.usuario || 'otra persona'}`;
  if (item.bloqueo) return item.bloqueo.motivo.charAt(0).toLowerCase() + item.bloqueo.motivo.slice(1);
  return item.ultimo ? 'libre' : 'libre, nunca contactada';
}
/**
 * Aviso útil cuando se intenta agregar un número que ya está en la base. Devuelve null si el celular no está, o
 * { texto, item, nombreBase, nombreDistinto }. Busca en la cola (items e inscritos) y, si no, en los socios, prospectos, pases y contactos.
 */
export function avisoDuplicado({ celular, nombre = '', items = [], inscritos = [], socios = [], prospectos = [], pases = [], leads = [], yo = null }) {
  const c = celular9(celular);
  if (!c) return null;
  const item = items.find((i) => i.celular9 === c) || inscritos.find((i) => i.celular9 === c) || null;
  const base = item?.nombre
    || (() => { const s = socios.find((x) => celular9(x.celular) === c); return s ? `${s.nombres} ${s.apellidos}`.trim() : null; })()
    || prospectos.find((p) => (p.telefono || p.celular9) && celular9(p.telefono ?? p.celular9) === c)?.nombre
    || pases.find((p) => celular9(p.celular9 ?? p.telefono) === c)?.nombre
    || leads.find((l) => celular9(l.telefono) === c)?.nombre || null;
  if (!base) return null;
  const distinto = !!nombre && normBusqueda(base) !== normBusqueda(nombre) && !normBusqueda(base).includes(normBusqueda(nombre)) && !normBusqueda(nombre).includes(normBusqueda(base));
  const estado = item ? estadoEnPalabras(item, { yo }) : 'figura como socio o contacto, fuera de la cola de trabajo de hoy';
  return { texto: `Este número ya está en nuestra base como ${base} (${estado}).`, item, nombreBase: base, nombreDistinto: distinto,
    confirmar: distinto ? `Escribiste "${nombre}" y en la base figura "${base}": confirma que es la misma persona o corrige el celular.` : null };
}
