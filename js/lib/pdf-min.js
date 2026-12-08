// Generador de PDF propio y mínimo (ronda 8, bloque 4): sin librerías ni internet. Solo texto, líneas y rectángulos (Helvetica, codificación WinAnsi), hojas A4.
// Se eligió esto en lugar de imprimir desde el navegador porque descarga un archivo real con el nombre exacto y se puede verificar en las pruebas.
import { NOMBRE_NEGOCIO_DEFECTO } from './parametros-negocio.js';   // solo el valor de respaldo: el nombre llega en modelo.negocio
const A4 = [595.28, 841.89];
// Anchos de Helvetica (por 1000 unidades) para los caracteres 32 a 126; el resto de letras acentuadas usa el ancho de su letra base.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BASE = (ch) => ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
export function anchoTexto(txt, size, bold = false) {
  let w = 0;
  for (const ch of String(txt)) { const c = BASE(ch).charCodeAt(0); w += c >= 32 && c <= 126 ? W[c - 32] : 556; }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}
/** Parte un texto en líneas que caben en `ancho`. */
export function partir(txt, ancho, size, bold = false) {
  const out = []; let linea = '';
  for (const palabra of String(txt).split(/\s+/).filter(Boolean)) {
    const prueba = linea ? linea + ' ' + palabra : palabra;
    if (anchoTexto(prueba, size, bold) <= ancho || !linea) linea = prueba; else { out.push(linea); linea = palabra; }
  }
  if (linea) out.push(linea);
  return out.length ? out : [''];
}
const ESPECIAL = { '–': 0x96, '—': 0x97, '•': 0x95, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x85 };
/** Cadena PDF en WinAnsi: letras con tilde y ñ salen como bytes 0x80-0xFF; lo que no existe en WinAnsi (íconos) se quita. */
function pdfStr(txt) {
  let out = '';
  for (const ch of String(txt)) {
    const cp = ch.codePointAt(0);
    let b = ESPECIAL[ch] ?? (cp < 256 ? cp : null);
    if (b == null) continue;
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += '\\' + String.fromCharCode(b);
    else if (b < 32) out += ' ';
    else if (b > 126) out += '\\' + b.toString(8).padStart(3, '0');
    else out += String.fromCharCode(b);
  }
  return out;
}
const f = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (c) => c.map(f).join(' ');

/**
 * Modelo → PDF (Uint8Array). modelo: { titulo, negocio, periodoTxt, generado, resumen:[{etiqueta,valor,nota}], detalle:{head,rows}, pendientesTexto, pie, nivel (verde|amarillo|rojo|none) }.
 */
export function generarPdf(modelo) {
  const [PW, PH] = A4, M = 48, ANCHO = PW - 2 * M;
  const paginas = []; let c = null, y = 0;
  const nueva = (primera) => { c = []; paginas.push(c); y = PH - M; if (primera) { c.push(`0.09 0.2 0.38 rg ${f(0)} ${f(PH - 92)} ${f(PW)} 92 re f`); } };
  const texto = (x, yy, t, size = 10, { bold = false, color = [0.1, 0.1, 0.1], derecha = false } = {}) => { const xx = derecha ? x - anchoTexto(t, size, bold) : x; c.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${f(xx)} ${f(yy)} Td (${pdfStr(t)}) Tj ET`); };
  const linea = (x1, y1, x2, y2, color = [0.8, 0.82, 0.86], gr = 0.6) => c.push(`${rgb(color)} RG ${gr} w ${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`);
  const asegura = (alto) => { if (y - alto < 70) nueva(false); };

  nueva(true);
  texto(M, PH - 40, modelo.negocio || NOMBRE_NEGOCIO_DEFECTO, 11, { bold: true, color: [0.75, 0.86, 1] });
  texto(M, PH - 64, 'Reporte para el dueño', 22, { bold: true, color: [1, 1, 1] });
  texto(M, PH - 82, `Ventas registradas ${modelo.periodoTxt}`, 10.5, { color: [0.9, 0.94, 1] });
  texto(PW - M, PH - 82, `Generado el ${modelo.generado}`, 9.5, { color: [0.9, 0.94, 1], derecha: true });
  y = PH - 92 - 30;

  texto(M, y, 'Resumen', 13, { bold: true }); y -= 8; linea(M, y, PW - M, y, [0.09, 0.2, 0.38], 1.2); y -= 18;
  const COLOR_NIVEL = { verde: [0.08, 0.44, 0.24], amarillo: [0.65, 0.42, 0], rojo: [0.65, 0.14, 0.11], none: [0.3, 0.3, 0.3] };
  for (const r of modelo.resumen) {
    const notas = r.nota ? partir(r.nota, ANCHO * 0.9, 8.5) : [];
    asegura(22 + notas.length * 11);
    const destacado = r.clave === 'ventas' || r.clave === 'por_cobrar';
    texto(M, y, r.etiqueta, 10.5, { bold: destacado });
    const col = r.clave === 'estado' ? COLOR_NIVEL[modelo.nivel || 'none'] : [0.1, 0.1, 0.1];
    texto(PW - M, y, r.valor, destacado ? 13 : 11, { bold: true, color: col, derecha: true });
    y -= 13;
    for (const n of notas) { texto(M, y, n, 8.5, { color: [0.4, 0.4, 0.4] }); y -= 11; }
    linea(M, y + 3, PW - M, y + 3); y -= 9;
  }
  y -= 8;
  asegura(60);
  texto(M, y, 'Socios nuevos y renovaciones del periodo', 13, { bold: true }); y -= 8; linea(M, y, PW - M, y, [0.09, 0.2, 0.38], 1.2); y -= 16;
  const cols = [M, M + 70, M + 300, PW - M]; const cabecera = () => { modelo.detalle.head.forEach((t, i) => texto(i === 3 ? cols[3] : cols[i], y, t, 9.5, { bold: true, color: [0.3, 0.3, 0.3], derecha: i === 3 })); y -= 5; linea(M, y, PW - M, y, [0.5, 0.5, 0.5]); y -= 13; };
  if (!modelo.detalle.rows.length) texto(M, y, 'No hay socios nuevos ni renovaciones aprobadas en este periodo.', 10, { color: [0.4, 0.4, 0.4] }), y -= 16;
  else {
    cabecera();
    for (const row of modelo.detalle.rows) {
      if (y - 16 < 70) { nueva(false); cabecera(); }
      row.forEach((t, i) => texto(i === 3 ? cols[3] : cols[i], y, i === 1 ? partir(t, 220, 10)[0] : t, 10, { derecha: i === 3 }));
      y -= 15;
    }
  }
  if (modelo.pendientesTexto) { y -= 4; for (const l of partir(modelo.pendientesTexto, ANCHO, 9)) { asegura(14); texto(M, y, l, 9, { color: [0.4, 0.4, 0.4] }); y -= 12; } }

  // pie y numeración en todas las hojas
  paginas.forEach((pg, i) => { c = pg; linea(M, 56, PW - M, 56); texto(M, 42, modelo.pie, 8.5, { color: [0.4, 0.4, 0.4] }); texto(PW - M, 30, `Página ${i + 1} de ${paginas.length}`, 8.5, { color: [0.4, 0.4, 0.4], derecha: true }); });

  // ---- armado del archivo
  const objs = [];   // cadenas
  const nPag = paginas.length;
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${paginas.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${nPag} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  paginas.forEach((pg, i) => {
    const cont = pg.join('\n');
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PW)} ${f(PH)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objs[6 + i * 2] = `<< /Length ${cont.length} >>\nstream\n${cont}\nendstream`;
  });
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info << /Title (${pdfStr(modelo.titulo || 'Reporte')}) /Producer (Centro de control CRM Demo) >> >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}
