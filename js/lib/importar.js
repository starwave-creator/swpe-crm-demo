// Importadores de datos antiguos (ronda 4, punto 11): socios con membresías históricas, pases de día y prospectos o pruebas.
// Funciones puras: leen un CSV (UTF-8 con o sin BOM; separador coma, punto y coma o tabulación detectado solo; fechas dd/mm/aaaa o aaaa-mm-dd),
// validan fila por fila y devuelven la vista previa. Lo importado lleva la marca `importado`: cuenta para el ESTADO de un socio y para
// clasificar una reactivación, pero NO para caja, seis indicadores, cupos ni cumplimiento del equipo.
import { parseCSV } from './csv.js';
import { isISO, parseDMY, addDays } from './dates.js';
import { celular9 } from './celular.js';
import { estadoSocio, ESTADOS } from './socios.js';

export const PLANTILLAS_IMPORTAR = {
  socios: { archivo: 'plantilla-socios.csv', cols: ['nombre', 'dni', 'celular', 'fecha_nacimiento', 'plan', 'fecha_inicio', 'fecha_fin', 'monto', 'matricula', 'baja', 'fecha_baja', 'observaciones'],
    ejemplo: ['Ana Torres Quispe (ejemplo)', '12345678', '987654321', '15/03/1990', '3 meses', '01/06/2026', '15/09/2026', '250', '0', 'no', '', ''], obligatorias: ['nombre', 'fecha_inicio', 'fecha_fin'] },
  pases: { archivo: 'plantilla-pases-de-dia.csv', cols: ['fecha', 'nombre', 'celular', 'monto'], ejemplo: ['05/03/2026', 'Luis Rojas (ejemplo)', '999888777', '10'], obligatorias: ['fecha', 'nombre', 'celular'] },
  prospectos: { archivo: 'plantilla-prospectos.csv', cols: ['fecha', 'nombre', 'celular', 'tipo_visita', 'fecha_prueba', 'clase', 'se_inscribio'],
    ejemplo: ['10/03/2026', 'Rosa León (ejemplo)', '955444333', 'clase de prueba', '12/03/2026', 'Clase de prueba', 'no'], obligatorias: ['fecha', 'nombre'] },
};
export const plantillaCSV = (tipo) => { const t = PLANTILLAS_IMPORTAR[tipo]; return '﻿' + [t.cols.join(','), t.ejemplo.join(',')].join('\r\n') + '\r\n'; };

const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const esSi = (s) => ['si', 's', '1', 'true', 'x', 'yes'].includes(norm(s));
/** dd/mm/aaaa o aaaa-mm-dd (estricto). Devuelve ISO o null. */
export const fechaImport = (s) => { const t = String(s || '').trim(); if (!t) return null; if (isISO(t)) return t; return parseDMY(t); };
export const dniValido = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length === 8 ? d : null; };
const TIPOS_VISITA = { 'visita': 'visita_sin_clase', 'visita sin clase': 'visita_sin_clase', 'clase de prueba': 'clase_prueba', 'clase': 'clase_prueba', 'pase de prueba de 3 dias': 'pase_prueba_3_dias', 'pase de prueba': 'pase_prueba_3_dias', 'pase 3 dias': 'pase_prueba_3_dias' };

/** Separa "Ana María Torres Quispe" en nombres y apellidos (los dos últimos nombres van a apellidos si hay 3 o más palabras). */
export function partirNombre(texto) {
  const p = String(texto || '').trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  if (!p.length) return { nombres: '', apellidos: '' };
  if (p.length === 1) return { nombres: p[0], apellidos: '(sin apellido)' };
  if (p.length === 2) return { nombres: p[0], apellidos: p[1] };
  return { nombres: p.slice(0, p.length - 2).join(' '), apellidos: p.slice(-2).join(' ') };
}
export function leerArchivo(texto) { return parseCSV(texto); }
const faltan = (headers, tipo) => PLANTILLAS_IMPORTAR[tipo].obligatorias.filter((c) => !headers.includes(c));
const fila = (i) => i + 2;   // fila 1 = encabezados

/**
 * SOCIOS: una fila por membresía. Varias filas del mismo socio (misma clave: DNI, o celular si no hay DNI) arman su historial.
 * existentes: { dnis: Set de DNI, celulares: Set de celular9 }. hoy y diasPorVencer: para "cuántos quedarían en cada estado".
 * Devuelve { error?, socios: [{ clave, nombres, apellidos, dni, celular, fecha_nacimiento, baja, fecha_baja, observaciones, membresias:[...], estado, duplicado }],
 *            errores: [{ fila, motivo, datos }], duplicados: [{ fila, motivo }], filasValidas, estados: { vigente.. } }.
 */
export function analizarSocios(texto, { hoy, diasPorVencer = 10, existentes = { dnis: new Set(), celulares: new Set() } } = {}) {
  const { headers, rows } = parseCSV(texto);
  const f = faltan(headers, 'socios');
  if (f.length) return { error: 'Faltan columnas: ' + f.join(', '), socios: [], errores: [], duplicados: [], filasValidas: 0, estados: {} };
  const errores = [], duplicados = [], porClave = new Map(), vistos = new Set();
  let validas = 0;
  rows.forEach((r, i) => {
    const n = fila(i), datos = r;
    const dni = dniValido(r.dni), cel = celular9(r.celular);
    if (String(r.dni || '').trim() && !dni) return errores.push({ fila: n, motivo: 'El DNI debe tener 8 dígitos.', datos });
    if (String(r.celular || '').trim() && !cel) return errores.push({ fila: n, motivo: 'El celular debe tener 9 dígitos.', datos });
    if (!dni && !cel) return errores.push({ fila: n, motivo: 'No se importa una fila sin celular y sin DNI.', datos });
    const { nombres, apellidos } = partirNombre(r.nombre);
    if (!nombres) return errores.push({ fila: n, motivo: 'Falta el nombre.', datos });
    const ini = fechaImport(r.fecha_inicio), fin = fechaImport(r.fecha_fin);
    if (!ini) return errores.push({ fila: n, motivo: 'La fecha de inicio no es válida (usa dd/mm/aaaa o aaaa-mm-dd).', datos });
    if (!fin) return errores.push({ fila: n, motivo: 'La fecha de fin no es válida (usa dd/mm/aaaa o aaaa-mm-dd).', datos });
    if (fin < ini) return errores.push({ fila: n, motivo: 'La fecha de fin es anterior a la de inicio.', datos });
    const nac = String(r.fecha_nacimiento || '').trim() ? fechaImport(r.fecha_nacimiento) : null;
    if (String(r.fecha_nacimiento || '').trim() && !nac) return errores.push({ fila: n, motivo: 'La fecha de nacimiento no es válida.', datos });
    const monto = String(r.monto || '').trim() === '' ? 0 : Number(String(r.monto).replace(',', '.'));
    if (Number.isNaN(monto) || monto < 0) return errores.push({ fila: n, motivo: 'El monto no es un número válido.', datos });
    // columna OPCIONAL "matricula" (la parte del monto que fue matrícula): vacía o ausente = 0
    const matricula = String(r.matricula || '').trim() === '' ? 0 : Number(String(r.matricula).replace(',', '.'));
    if (Number.isNaN(matricula) || matricula < 0) return errores.push({ fila: n, motivo: 'La matrícula no es un número válido.', datos });
    if (matricula > monto) return errores.push({ fila: n, motivo: 'La matrícula no puede ser mayor que el monto.', datos });
    const baja = esSi(r.baja), fb = baja ? (fechaImport(r.fecha_baja) || null) : null;
    if (baja && String(r.fecha_baja || '').trim() && !fb) return errores.push({ fila: n, motivo: 'La fecha de baja no es válida.', datos });
    const clave = dni ? 'dni:' + dni : 'cel:' + cel;
    const huella = `${clave}|${ini}|${fin}`;
    if (vistos.has(huella)) return duplicados.push({ fila: n, motivo: 'La misma membresía (mismo socio, inicio y fin) ya está en el archivo.' });
    vistos.add(huella);
    validas++;
    if (!porClave.has(clave)) porClave.set(clave, { clave, nombres, apellidos, dni, celular: cel, fecha_nacimiento: nac, baja: false, fecha_baja: null, observaciones: '', membresias: [], filas: [] });
    const s = porClave.get(clave);
    s.membresias.push({ plan: String(r.plan || '').trim(), fecha_inicio: ini, fecha_fin: fin, monto, matricula });
    s.filas.push(n);
    if (!s.dni && dni) s.dni = dni; if (!s.celular && cel) s.celular = cel; if (!s.fecha_nacimiento && nac) s.fecha_nacimiento = nac;
    if (baja) { s.baja = true; s.fecha_baja = fb || s.fecha_baja; }
    if (String(r.observaciones || '').trim()) s.observaciones = [s.observaciones, String(r.observaciones).trim()].filter(Boolean).join(' · ');
  });
  const socios = [...porClave.values()].map((s) => {
    s.membresias.sort((a, b) => (a.fecha_inicio < b.fecha_inicio ? -1 : a.fecha_inicio > b.fecha_inicio ? 1 : 0));
    s.membresias.forEach((m, k) => { m.tipo = k === 0 ? 'inscripcion_nueva' : 'renovacion'; });
    const duplicado = (s.dni && existentes.dnis.has(s.dni)) ? 'Ya existe un socio con ese DNI.' : (s.celular && existentes.celulares.has(s.celular)) ? 'Ya existe un socio con ese celular.' : null;
    const fake = { situacion: s.baja ? 'baja' : 'activo', fecha_baja: s.fecha_baja, estado: 'aprobado' };
    s.estado = estadoSocio(fake, s.membresias.map((m) => ({ ...m, estado: 'aprobado', fecha_fin: m.fecha_fin, tipo: m.tipo })), hoy, diasPorVencer);
    s.duplicado = duplicado;
    if (duplicado) s.filas.forEach((n) => duplicados.push({ fila: n, motivo: duplicado }));
    return s;
  });
  const estados = Object.fromEntries(Object.keys(ESTADOS).map((k) => [k, 0]));
  for (const s of socios.filter((x) => !x.duplicado)) estados[s.estado.clave]++;
  return { socios, errores, duplicados, filasValidas: validas, estados, totalFilas: rows.length };
}

/** PASES DE DÍA: fecha, nombre, celular, monto. Un pase sin celular no se importa. Duplicado = mismo celular y fecha. */
export function analizarPases(texto, { existentes = new Set() } = {}) {
  const { headers, rows } = parseCSV(texto);
  const f = faltan(headers, 'pases');
  if (f.length) return { error: 'Faltan columnas: ' + f.join(', '), filas: [], errores: [], duplicados: [], filasValidas: 0 };
  const errores = [], duplicados = [], filas = [], vistos = new Set(existentes);
  rows.forEach((r, i) => {
    const n = fila(i), datos = r, fecha = fechaImport(r.fecha), cel = celular9(r.celular);
    if (!fecha) return errores.push({ fila: n, motivo: 'La fecha no es válida (usa dd/mm/aaaa o aaaa-mm-dd).', datos });
    if (!String(r.nombre || '').trim()) return errores.push({ fila: n, motivo: 'Falta el nombre.', datos });
    if (!cel) return errores.push({ fila: n, motivo: 'Un pase de día sin celular de 9 dígitos no se importa.', datos });
    const monto = String(r.monto || '').trim() === '' ? 0 : Number(String(r.monto).replace(',', '.'));
    if (Number.isNaN(monto) || monto < 0) return errores.push({ fila: n, motivo: 'El monto no es un número válido.', datos });
    const k = cel + '|' + fecha;
    if (vistos.has(k)) return duplicados.push({ fila: n, motivo: 'Ya existe un pase de ese celular en esa fecha.' });
    vistos.add(k);
    filas.push({ fila: n, fecha, nombre: String(r.nombre).trim(), telefono: cel, monto });
  });
  return { filas, errores, duplicados, filasValidas: filas.length, totalFilas: rows.length };
}

/** PROSPECTOS O PRUEBAS: fecha, nombre, celular, tipo_visita, fecha_prueba, clase, se_inscribio. Duplicado = mismo celular y fecha. */
export function analizarProspectos(texto, { existentes = new Set() } = {}) {
  const { headers, rows } = parseCSV(texto);
  const f = faltan(headers, 'prospectos');
  if (f.length) return { error: 'Faltan columnas: ' + f.join(', '), filas: [], errores: [], duplicados: [], filasValidas: 0 };
  const errores = [], duplicados = [], filas = [], vistos = new Set(existentes);
  rows.forEach((r, i) => {
    const n = fila(i), datos = r, fecha = fechaImport(r.fecha), cel = celular9(r.celular);
    if (!fecha) return errores.push({ fila: n, motivo: 'La fecha no es válida (usa dd/mm/aaaa o aaaa-mm-dd).', datos });
    if (!String(r.nombre || '').trim()) return errores.push({ fila: n, motivo: 'Falta el nombre.', datos });
    if (String(r.celular || '').trim() && !cel) return errores.push({ fila: n, motivo: 'El celular debe tener 9 dígitos.', datos });
    const tv = String(r.tipo_visita || '').trim() ? TIPOS_VISITA[norm(r.tipo_visita)] : null;
    if (String(r.tipo_visita || '').trim() && !tv) return errores.push({ fila: n, motivo: 'El tipo de visita no es válido (visita sin clase, clase de prueba o pase de prueba de 3 días).', datos });
    const fp = String(r.fecha_prueba || '').trim() ? fechaImport(r.fecha_prueba) : null;
    if (String(r.fecha_prueba || '').trim() && !fp) return errores.push({ fila: n, motivo: 'La fecha de la prueba no es válida.', datos });
    if (tv && !fp) return errores.push({ fila: n, motivo: 'Con tipo de visita hace falta la fecha de la prueba.', datos });
    const k = (cel || 'sin-cel-' + norm(r.nombre)) + '|' + fecha;
    if (vistos.has(k)) return duplicados.push({ fila: n, motivo: 'Ya existe un prospecto con ese celular en esa fecha.' });
    vistos.add(k);
    filas.push({ fila: n, fecha, nombre: String(r.nombre).trim(), telefono: cel, vino_a_probar: !!tv, tipo_visita: tv, fecha_prueba: tv ? fp : null, clase_probada: String(r.clase || '').trim() || null, se_inscribio: esSi(r.se_inscribio) });
  });
  return { filas, errores, duplicados, filasValidas: filas.length, totalFilas: rows.length };
}
/** CSV descargable con las filas que no se importaron (con el número de fila y el motivo). */
export function csvErrores(errores, duplicados = []) {
  const esc = (v) => { const t = String(v ?? ''); return /[",;\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const lineas = [['fila', 'tipo', 'motivo', 'datos'].join(',')];
  for (const e of errores) lineas.push([e.fila, 'error', esc(e.motivo), esc(JSON.stringify(e.datos || {}))].join(','));
  for (const d of duplicados) lineas.push([d.fila, 'duplicado', esc(d.motivo), ''].join(','));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}
export { addDays };
