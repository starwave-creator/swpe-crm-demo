// Qué modo corre la herramienta (ronda 9). Se decide SOLO con web/config.js, nunca con algo que se pueda cambiar desde la dirección o desde el navegador (parámetros de la URL, almacenamiento local...).
//   modo "supabase": el sitio real.            modo "demo": para probar sin Supabase (usuarios de prueba y código 123456, todo guardado en el navegador).
// Ante la duda se CIERRA, nunca se abre la demo: sin config.js, con el modo mal escrito, o con datos de Supabase y modo demo a la vez, la herramienta no arranca y lo dice en lenguaje simple.
// Además la carpeta demo/ no se sube a Cloudflare (ver docs/GUIA_CONFIGURACION.md): con el sitio real no existe el adaptador de la demo.
const falla = (m) => { const e = new Error(m); e.userMessage = m; return e; };

/** Devuelve 'supabase' o 'demo', o lanza un error simple si la configuración no es segura o está incompleta. */
export function decidirModo(cfg) {
  const c = cfg || {};
  if (c.modo === 'supabase') return 'supabase';
  const tieneSupabase = !!(String(c.supabaseUrl || '').trim() || String(c.supabaseAnonKey || '').trim());
  if (c.modo === 'demo') {
    if (tieneSupabase) throw falla('web/config.js tiene datos de Supabase y también dice modo "demo". Por seguridad la demo no se abre así: deja modo "supabase" para el sitio real, o quita los datos de Supabase si solo quieres probar la demo.');
    return 'demo';
  }
  throw falla('Falta configurar web/config.js: pon modo "supabase" (sitio real, con la URL y la clave anónima) o modo "demo" (solo para probar sin Supabase).');
}
