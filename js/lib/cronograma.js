// Correr cronograma (ronda 4, punto 2). Funciones puras: calculan la vista previa y los conflictos al deshacer.
// Regla de Administrador: todo lo que depende del arranque se corre N días; las olas y todo lo atado a una ola quedan FIJOS ("ancla" = 'fija').
// Solo se mueven las filas "arranque" que NO estén terminadas. El texto del informe dentro de la herramienta no se corre.
import { addDays, dow, fmtDate } from './dates.js';

export const AJUSTES_ATADOS = ['fecha_arranque', 'hoja_inicio_seguimiento', 'hoja_inicio_conteo', 'hoja_fin_conteo'];
const FIN_DE_SEMANA = { 6: 'sábado', 7: 'domingo' };
export const avisoFinDeSemana = (iso) => FIN_DE_SEMANA[dow(iso)] || null;

/** ¿La puerta está terminada? (todos sus puntos hechos). */
const puertaTerminada = (g, items) => { const its = items.filter((i) => i.gate_id === g.id); return its.length > 0 && its.every((i) => i.hecho); };

/**
 * Calcula todos los cambios de fecha de un corrimiento de N días (entero, positivo o negativo).
 * Devuelve { cambios: [{ tabla, id, codigo, etiqueta, campo, antes, ahora, ancla, finDeSemana }], omitidas: { fijas, hechas } }.
 */
export function planCorrimiento({ dias, tareas = [], entregables = [], puertas = [], puertasItems = [], decisiones = [], proveedores = [], ajustes = [] }) {
  const n = Math.trunc(Number(dias));
  if (!Number.isInteger(n) || n === 0) return { cambios: [], omitidas: { fijas: 0, hechas: 0 }, error: 'Indica un número entero de días distinto de cero.' };
  const cambios = [], omitidas = { fijas: 0, hechas: 0 };
  const mover = (tabla, fila, campo, ancla, hecha, etiqueta, codigo) => {
    const antes = fila[campo]; if (!antes) return;
    if (ancla === 'fija') { omitidas.fijas++; return; }
    if (hecha) { omitidas.hechas++; return; }
    const ahora = addDays(antes, n);
    cambios.push({ tabla, id: fila.id, codigo: codigo || '', etiqueta, campo, antes, ahora, ancla: 'arranque', finDeSemana: avisoFinDeSemana(ahora) });
  };
  for (const t of tareas) for (const campo of ['fecha_inicio', 'fecha_limite']) mover('tasks', t, campo, t.ancla, t.estado === 'hecho', `${t.titulo}${t.compromiso_plan ? ' (compromiso del plan)' : ''}`, t.codigo);
  for (const d of entregables) mover('deliverables', d, 'fecha_limite', d.ancla, d.estado === 'hecho', d.nombre, '');
  for (const g of puertas) mover('gates', g, 'fecha', g.ancla, puertaTerminada(g, puertasItems), `Puerta ${g.numero}. ${g.nombre}`, `Puerta ${g.numero}`);
  for (const d of decisiones) mover('decisions', d, 'fecha_limite', d.ancla, d.estado === 'resuelta', d.titulo, '');
  for (const p of proveedores) {
    const hecho = p.estado === 'entregado';
    mover('suppliers', p, 'pedir_antes_el', p.ancla, hecho, `${p.necesidad} (pedir antes del)`, '');
    mover('suppliers', p, 'se_necesita_el', p.ancla_necesita, hecho, `${p.necesidad} (se necesita el)`, '');
  }
  for (const clave of AJUSTES_ATADOS) {
    const a = ajustes.find((x) => x.clave === clave); if (!a || !a.valor) continue;
    mover('settings', { id: a.clave, valor: a.valor }, 'valor', 'arranque', false, a.etiqueta || clave, clave);
  }
  return { cambios, omitidas };
}
export const cambiosParaServidor = (cambios) => cambios.map(({ tabla, id, codigo, campo, antes, ahora }) => ({ tabla, id, codigo, campo, antes, ahora }));

/** Al deshacer: devuelve las filas que no se editaron después (revertir) y las que sí cambiaron (conflicto). actual(tabla,id,campo) -> valor actual. */
export function conflictosAlDeshacer(corrimiento, actual) {
  const revertir = [], conflictos = [];
  for (const c of corrimiento?.cambios || []) (actual(c.tabla, c.id, c.campo) === c.ahora ? revertir : conflictos).push(c);
  return { revertir, conflictos };
}
export const textoCambio = (c) => `${fmtDate(c.antes)} → ${fmtDate(c.ahora)}`;
