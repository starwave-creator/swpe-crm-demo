// Inicio según el rol: panel del administrador, resumen del dueño o "Mi día" del equipo.
export default async function inicio(app, q) {
  const mod = await import(app.role === 'admin' ? './panel-admin.js' : app.role === 'owner' ? './resumen-dueno.js' : './mi-dia.js');
  return mod.default(app, q);
}
