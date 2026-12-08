// Rutas y menú por rol. Cada vista se carga solo cuando se entra a ella.
// El EQUIPO (Recepción y Comercial, rol técnico "staff") solo ve: Mi día, Mis pendientes, Mis registros, Resumen del día, Socios, Ofertas vigentes,
// Cupos, Horario, Mensajes y Ayuda. Esto es comodidad: lo que de verdad cierra el acceso es RLS en la base de datos.
const A = ['admin'], O = ['owner'], S = ['staff'];
export const ALL = ['admin', 'owner', 'staff'];
const AO = ['admin', 'owner'];

export const ROUTES = [
  // [ruta, etiqueta del menú, roles, módulo, icono, grupo, etiquetas por rol (opcional)]
  ['/', 'Inicio', ALL, () => import('./views/inicio.js'), '⌂', 'Principal'],
  ['/pendientes', 'Pendientes de revisión', A, () => import('./views/pendientes.js'), '✎', 'Principal'],
  ['/registros', 'Mis registros', S, () => import('./views/registros.js'), '✎', 'Principal'],
  ['/mis-pendientes', 'Mis pendientes', S, () => import('./views/mis-pendientes.js'), '✓', 'Principal'],
  ['/dia', 'Resumen del día', S, () => import('./views/resumen-dia.js'), '◔', 'Principal'],
  ['/socios', 'Socios', ALL, () => import('./views/socios.js'), '☺', 'Principal'],
  ['/cola', 'Cola de contactos', ['admin', 'staff'], () => import('./views/cola.js'), '✆', 'Principal'],
  ['/visitantes', 'Visitantes (pases de día)', ['admin', 'staff'], () => import('./views/visitantes.js'), '◐', 'Principal'],
  ['/plan', 'Plan de trabajo', AO, () => import('./views/plan.js'), '☰', 'Plan'],
  ['/entregables', 'Entregables', AO, () => import('./views/entregables.js'), '✓', 'Plan'],
  ['/puertas', 'Puertas y decisiones', AO, () => import('./views/puertas.js'), '⚑', 'Plan'],
  ['/responsable', 'Elección del responsable', AO, () => import('./views/responsable.js'), '★', 'Plan'],
  ['/proveedores', 'Proveedores e impresos', AO, () => import('./views/proveedores.js'), '✉', 'Plan'],
  ['/ofertas', 'Ofertas y precios', ALL, () => import('./views/ofertas.js'), 'S/', 'Ventas', { staff: 'Ofertas vigentes' }],
  ['/cupos', 'Cupos de ofertas', ALL, () => import('./views/cupos.js'), '#', 'Ventas'],
  ['/conteo', 'Conteo por hora', AO, () => import('./views/conteo.js'), '#', 'Medición'],
  ['/conteo-impreso', 'Hoja de conteo para imprimir', A, () => import('./views/conteo-impreso.js'), '⎙', 'Medición'],
  ['/kpis', 'KPIs y embudo', AO, () => import('./views/kpis.js'), '▤', 'Medición'],
  ['/caja', 'Flujo de caja', AO, () => import('./views/caja.js'), '$', 'Medición'],
  ['/alertas', 'Alertas y reglas', AO, () => import('./views/alertas.js'), '!', 'Medición'],
  ['/riesgos', 'Riesgos', AO, () => import('./views/riesgos.js'), '▲', 'Medición'],
  ['/datos', 'Datos de la red social y anuncios', A, () => import('./views/datos-sociales.js'), '♪', 'Medición'],
  ['/horario', 'Horario de clases', ALL, () => import('./views/horario.js'), '◷', 'Negocio'],
  ['/mensajes', 'Mensajes y materiales', ALL, () => import('./views/mensajes.js'), '✆', 'Negocio'],
  ['/listas', 'Listas de verificación', AO, () => import('./views/listas.js'), '☑', 'Negocio'],
  ['/informe', 'Informe del plan', AO, () => import('./views/informe-completo.js'), '▣', 'Informes'],
  ['/semanal', 'Informe semanal', AO, () => import('./views/informe.js'), '▥', 'Informes'],
  ['/cumplimiento', 'Cumplimiento del equipo', AO, () => import('./views/cumplimiento.js'), '◎', 'Informes'],
  ['/reporte', 'Reporte para el dueño', A, () => import('./views/reporte.js'), '▤', 'Informes'],
  ['/calendario', 'Calendario y fechas', A, () => import('./views/calendario.js'), '▦', 'Plan'],
  ['/historial', 'Historial de cambios', A, () => import('./views/historial.js'), '↺', 'Administración'],
  ['/ajustes', 'Ajustes', A, () => import('./views/ajustes.js'), '⚙', 'Administración'],
  ['/ayuda', 'Ayuda', ALL, () => import('./views/ayuda.js'), '?', 'Ayuda'],
];

/** Lo que el dueño ve solo si el administrador lo activó en Ajustes. */
export const INTERRUPTOR_DUENO = { '/informe': 'dueno_ve_informe', '/listas': 'dueno_ve_listas', '/cumplimiento': 'dueno_ve_cumplimiento' };
export function rutaPermitida(path, role, params = {}) {
  const r = ROUTES.find((x) => x[0] === path);
  if (!r || !r[2].includes(role)) return false;
  if (role === 'owner' && INTERRUPTOR_DUENO[path] && params[INTERRUPTOR_DUENO[path]] !== true) return false;
  return true;
}
/** Rutas que cambiaron de nombre: la vieja redirige a la nueva (conserva el foco). */
export const REDIRECCIONES = { '/mis-entregables': (q) => '/mis-pendientes?' + new URLSearchParams({ tab: 'entregables' }) };
export const etiquetaRuta = (r, role) => (r[6] && r[6][role]) || r[1];
export const TITULOS = Object.fromEntries(ROUTES.map((r) => [r[0], r[1]]));
export const tituloInicio = (role) => ({ admin: 'Panel del administrador', owner: 'Resumen del dueño', staff: 'Mi día' }[role]);
