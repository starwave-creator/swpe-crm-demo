// UNA sola lista de campos del socio: la usan el formulario de alta, la edición del admin, "Pedir corrección" y la importación y
// exportación CSV. Para agregar un campo nuevo que pida el negocio (y que NO sea de salud), agrégalo aquí y en supabase/schema.sql.
import { SIN_DATO } from './socios.js';
import { canalesParaFormulario } from './canales.js';
import { avisoEdadMinima } from './reglas-venta.js';
import { edadMinimaNegocio } from './parametros-negocio.js';

/**
 * name: columna en members (o "dni", que va aparte y solo lo ve el admin).
 * corregible: se puede pedir su corrección.  csv: se importa y exporta.  sensible: el dueño y el equipo solo ven una parte.
 */
export const CAMPOS_SOCIO = [
  { name: 'nombres', label: 'Nombres', type: 'text', required: true, maxlength: 80, corregible: true, csv: true },
  { name: 'apellidos', label: 'Apellidos', type: 'text', required: true, maxlength: 80, corregible: true, csv: true },
  { name: 'dni', label: 'DNI (opcional)', type: 'text', maxlength: 15, minlength: 6, corregible: true, csv: true, sensible: true, soloAlta: true, help: 'Si lo tienes, escríbelo completo (de 6 a 15 caracteres). Después solo se ve parte de él. Puede quedar vacío.' },
  { name: 'fecha_nacimiento', label: 'Fecha de nacimiento', type: 'date', corregible: true, csv: true },
  { name: 'permiso_apoderado', label: 'Permiso del apoderado (si tiene de 13 a 17 años)', type: 'checkbox', full: true, corregible: true, help: 'Las personas de 13 a 17 años se inscriben con el permiso de su apoderado. Es obligatorio si la fecha de nacimiento indica esa edad.' },
  { name: 'celular', label: 'Celular (opcional)', type: 'tel', maxlength: 20, corregible: true, csv: true, help: 'Con o sin +51. Sirve para avisarle de su renovación. Si no lo tienes, déjalo vacío: saldrá "Sin número" y se puede agregar después.' },
  { name: 'correo', label: 'Correo (opcional)', type: 'email', maxlength: 120, corregible: true, csv: true },
  { name: 'distrito', label: 'Distrito (opcional)', type: 'text', maxlength: 60, corregible: true, csv: true },
  { name: 'contacto_emergencia_nombre', label: 'Contacto de emergencia: nombre', type: 'text', maxlength: 80, corregible: true, csv: true },
  { name: 'contacto_emergencia_celular', label: 'Contacto de emergencia: celular', type: 'tel', maxlength: 20, corregible: true, csv: true },
  { name: 'como_llego', label: 'Cómo llegó (opcional)', type: 'select', corregible: true, csv: true, opcionesCanal: true },
  { name: 'autoriza_novedades', label: 'Autoriza recibir novedades y campañas por WhatsApp', type: 'checkbox', csv: true, help: 'Sin esta autorización solo se le pueden mandar avisos de su membresía (renovación y reactivación).' },
  { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, maxlength: 300, corregible: true, csv: true, full: true, help: 'No escribas datos de salud.' },
  { name: 'ultima_asistencia', label: 'Última vez que vino (opcional)', type: 'date', soloEdicion: true, help: 'Sirve para la etiqueta "Sin asistir" de la cola de contactos (14 días o más sin venir).' },
  { name: 'fecha_baja', label: 'Fecha de baja (se llena sola al dar de baja; puedes corregirla)', type: 'date', soloEdicion: true },
];
export const CAMPOS_CORREGIBLES = CAMPOS_SOCIO.filter((c) => c.corregible);

/** Campos del formulario de alta o edición. channels: lista de canales para "Cómo llegó". */
export function camposFormularioSocio({ canales = [], incluirDni = true, edicion = false, hoy = null, actual = null, params = null } = {}) {
  // Sin archivados ni fuera de vigencia (ronda 9); si el socio ya llegó por un canal que hoy no se ofrece, ese nombre se conserva al corregirlo.
  const opciones = [...canalesParaFormulario(canales, hoy, actual).filter((c) => c.nombre !== SIN_DATO).map((c) => c.nombre), SIN_DATO];
  if (actual && !opciones.includes(actual)) opciones.splice(opciones.length - 1, 0, actual);
  return CAMPOS_SOCIO.filter((c) => (incluirDni || c.name !== 'dni') && (!c.soloEdicion || edicion)).map((c) => {
    const f = { ...c };
    delete f.soloEdicion; delete f.csv; delete f.corregible; delete f.sensible; delete f.soloAlta; delete f.opcionesCanal;
    if (c.opcionesCanal) f.options = opciones;
    if (c.type === 'checkbox') f.default = false;
    if (c.name === 'fecha_nacimiento') {
      // Ronda 12: aviso SUAVE (no bloquea) para una persona menor de la edad mínima del negocio (parámetro, hoy 13 años); el texto sale de reglas-venta.js
      f.help = ' ';
      f.onChange = (v, ctx) => ctx.setHelp('fecha_nacimiento', (hoy && avisoEdadMinima(v, hoy, params)) ? '⚠ ' + avisoEdadMinima(v, hoy, params) : '');
    }
    if (c.name === 'permiso_apoderado') { const min = edadMinimaNegocio(params); f.label = `Permiso del apoderado (si tiene de ${min} a 17 años)`; f.help = `Las personas de ${min} a 17 años se inscriben con el permiso de su apoderado. Es obligatorio si la fecha de nacimiento indica esa edad.`; }
    return f;
  });
}
/** Fila CSV (texto) -> datos del socio. Devuelve { datos, errores }. */
export function socioDesdeFila(fila, { normalizarCelular, isISO, parseDMY }) {
  const errores = [];
  const t = (k) => String(fila[k] ?? '').trim();
  const datos = {};
  for (const c of CAMPOS_SOCIO.filter((x) => x.csv)) {
    const v = t(c.name);
    if (c.type === 'checkbox') datos[c.name] = ['si', 'sí', '1', 'true', 'x'].includes(v.toLowerCase());
    else if (c.type === 'date') { const d = !v ? null : isISO(v) ? v : parseDMY(v); if (v && !d) errores.push(`${c.label}: usa dd/mm/aaaa`); datos[c.name] = d; }
    else if (c.type === 'tel') datos[c.name] = v ? normalizarCelular(v) : null;
    else datos[c.name] = v || null;
  }
  for (const c of CAMPOS_SOCIO.filter((x) => x.required && x.csv && x.name !== 'celular')) if (!datos[c.name]) errores.push(`Falta ${c.label.toLowerCase()}`);
  if (datos.dni && (datos.dni.length < 6 || datos.dni.length > 15)) errores.push('DNI con largo no válido');
  return { datos, errores };
}
