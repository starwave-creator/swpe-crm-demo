// Utilidad ÚNICA de ordenamiento. Todas las tablas con encabezados ordenables la usan (ui/table.js), para que el error no vuelva a pasar.
//  - Código "X.Y-NN": se compara como NÚMEROS (X, luego Y, luego NN). 1.10-01 va después de 1.9-01, nunca antes de 1.2-01.
//    Un código que no encaje va al final, ordenado como texto.
//  - Fechas: como fechas. Valores vacíos (sin fecha, sin responsable...): SIEMPRE al final, en ambos sentidos.
//  - Desempate SIEMPRE por código natural ascendente (el orden del plan). El orden es estable.
const FORMATO = /^(\d+)\.(\d+)-(\d+)$/;
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/** ¿Encaja en el formato X.Y-NN? */
export const esCodigoValido = (c) => FORMATO.test(String(c ?? '').trim());
/** Compara dos códigos: válidos por X, Y, NN (numérico); los no válidos van después, como texto. */
export function compararCodigo(a, b) {
  const x = String(a ?? '').trim().match(FORMATO), y = String(b ?? '').trim().match(FORMATO);
  if (x && y) return (Number(x[1]) - Number(y[1])) || (Number(x[2]) - Number(y[2])) || (Number(x[3]) - Number(y[3]));
  if (x) return -1;
  if (y) return 1;
  return collator.compare(String(a ?? ''), String(b ?? ''));
}
/** Separa "1.5-03" en sección "1.5" y paso 3 (para los enlaces al informe). */
export function partirCodigo(codigo) {
  const m = String(codigo ?? '').trim().match(/^(\d+(?:\.\d+)?)(?:-(\d+))?$/);
  return m ? { seccion: m[1], paso: m[2] ? Number(m[2]) : null } : null;
}

const vacio = (v) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));
const ISO = /^\d{4}-\d{2}-\d{2}/;
/** Tipo de valor: 'codigo' | 'fecha' | 'numero' | 'texto'. Si no se indica, se deduce del primer valor no vacío. */
export function deducirTipo(valores) {
  const v = valores.find((x) => !vacio(x));
  if (v == null) return 'texto';
  if (typeof v === 'number' || typeof v === 'boolean') return 'numero';
  if (ISO.test(String(v))) return 'fecha';
  return 'texto';
}
function comparar(a, b, tipo) {
  if (tipo === 'codigo') return compararCodigo(a, b);
  if (tipo === 'fecha') return String(a).slice(0, 10) < String(b).slice(0, 10) ? -1 : String(a).slice(0, 10) > String(b).slice(0, 10) ? 1 : 0;
  if (tipo === 'numero') return Number(a) - Number(b);
  return collator.compare(String(a), String(b));
}

/**
 * Ordena una copia de `filas`.
 * opciones: { valor(fila) | clave, tipo, dir: 1|-1, codigo(fila): código para el desempate }.
 * Sin `valor`/`clave` solo se ordena por código (el orden del plan).
 */
export function ordenar(filas, { valor, clave, tipo, dir = 1, codigo } = {}) {
  const get = valor || (clave ? (r) => r[clave] : null);
  const cod = codigo || ((r) => r.codigo);
  const tipoReal = tipo || (get ? deducirTipo(filas.map(get)) : 'codigo');
  const idx = filas.map((r, i) => [r, i]);
  idx.sort((A, B) => {
    if (get) {
      const va = get(A[0]), vb = get(B[0]);
      const ea = vacio(va), eb = vacio(vb);
      if (ea !== eb) return ea ? 1 : -1;                 // vacíos siempre al final, sin importar el sentido
      if (!ea) { const c = comparar(va, vb, tipoReal); if (c) return c * dir; }
    }
    return compararCodigo(cod(A[0]), cod(B[0])) || A[1] - B[1];   // desempate: código natural ascendente; luego estable
  });
  return idx.map((x) => x[0]);
}
/** Orden por defecto: por código natural ascendente. */
export const ordenarPorCodigo = (filas, codigo = (r) => r.codigo) => ordenar(filas, { codigo });
