// Equipo (ronda 9): apodos, roles editables y quién es quién. Funciones puras.
// El rol técnico de cada persona es admin, owner o staff; "Recepción" y "Comercial" son dos tipos de staff que se distinguen por el cargo (texto). Los nombres de las personas NO se
// escriben en el código: salen del apodo (profiles.full_name) de los perfiles. El historial apunta al perfil por su identificador, así que cambiar un apodo no rompe nada.

/** Roles que el administrador puede asignar desde Ajustes › Equipo. El rol de administrador es solo del administrador y NO se asigna desde la herramienta (lo hace valer la base). */
export const ROLES_EDITABLES = [
  { clave: 'owner', etiqueta: 'Dueño', role: 'owner', cargo: 'Dueño', ayuda: 'Solo lectura de lo aprobado.' },
  { clave: 'recepcion', etiqueta: 'Recepción', role: 'staff', cargo: 'Recepción', ayuda: 'Registra su trabajo del día; recibe tareas y metas.' },
  { clave: 'comercial', etiqueta: 'Comercial', role: 'staff', cargo: 'Comercial', ayuda: 'Mismos permisos que Recepción, sin metas semanales.' },
];
/** Apodo para mostrar (sin el "(demo)" del modo demo). */
export const apodo = (p) => String(p?.full_name || '').replace(/\s*\(demo\)\s*/i, '').trim();
export const esComercial = (p) => p?.role === 'staff' && /comercial/i.test(String(p.cargo || ''));
/** 'admin' | 'owner' | 'recepcion' | 'comercial' */
export const claveDeRol = (p) => (p.role === 'admin' ? 'admin' : p.role === 'owner' ? 'owner' : esComercial(p) ? 'comercial' : 'recepcion');
export const etiquetaDeRol = (p) => (p.role === 'admin' ? 'Administrador' : ROLES_EDITABLES.find((r) => r.clave === claveDeRol(p))?.etiqueta || '—');
/** Una cuenta nueva (creada en el panel de Supabase) nace inactiva y sin cargo: "sin asignar", sin acceso a ningún dato hasta que el administrador le pone un rol. */
export const sinAsignar = (p) => p.role !== 'admin' && !p.active && !String(p.cargo || '').trim();
/** 'admin' | 'sin_asignar' | 'activa' | 'inactiva' */
export const estadoPerfil = (p) => (p.role === 'admin' ? 'admin' : sinAsignar(p) ? 'sin_asignar' : p.active ? 'activa' : 'inactiva');
/** role y cargo que se guardan al elegir un rol. En Recepción se conserva un cargo que ya empiece con "Recepción" (por ejemplo "Recepción 1"). Devuelve null si el rol no es editable. */
export function datosDeRol(clave, perfil) {
  const r = ROLES_EDITABLES.find((x) => x.clave === clave); if (!r) return null;
  const actual = String(perfil?.cargo || '').trim();
  return { role: r.role, cargo: clave === 'recepcion' && /^recepci[oó]n/i.test(actual) ? actual : r.cargo };
}
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** ¿Ya hay otra persona con ese apodo? (sin distinguir mayúsculas ni tildes) */
export const apodoRepetido = (perfiles, nuevo, idPropio) => (perfiles || []).some((p) => p.id !== idPropio && norm(apodo(p)) === norm(nuevo));
/** Apodos de las personas activas, para los mensajes ("Ana, Luis o Marta"). */
export function listaDeApodos(perfiles) {
  const n = (perfiles || []).filter((p) => p.active).map(apodo).filter(Boolean);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} o ${n[n.length - 1]}`;
}
/** Quién aparece por defecto en "Atendido por": la persona que inició sesión. Se busca su apodo entre las opciones del catálogo (igual o por el primer nombre); si es de Comercial y el catálogo tiene una opción
 *  de Comercial, esa; si no hay coincidencia, nada (que elija). opciones: [{ value, label }]. */
export function quienPorDefecto(opciones, perfil) {
  if (!perfil) return undefined;
  const a = norm(apodo(perfil)), primero = a.split(' ')[0];
  const lista = opciones || [];
  const igual = lista.find((o) => norm(o.value) === a) || lista.find((o) => primero && norm(o.value).split(' ')[0] === primero);
  if (igual) return igual.value;
  if (esComercial(perfil)) return lista.find((o) => /comercial/i.test(o.value))?.value;
  return undefined;
}
