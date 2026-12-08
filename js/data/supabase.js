// Adaptador Supabase. Usa SOLO la URL del proyecto y la clave anónima (config.js). La seguridad la hace la base (RLS).
import { llaveDe } from './consulta.js';
const PERMISO_PROPIO = /La caja de ese día|Solo el equipo|La caja personal|El equipo|autoría|ya fue aprobado|Solo el administrador|No puedes|No tienes permiso para agregar|explicar el motivo|Tabla no permitida|Acción no válida|No se encontró|Solo se pueden pedir/;
const MENSAJE_PROPIO = /^(Ya existe un socio|Falta el DNI|El DNI no tiene)/;

function mapError(e) {
  if (!e) return new Error('Error desconocido');
  const out = new Error(e.message || String(e));
  const code = e.code || '';
  const msg = String(e.message || '');
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
    out.userMessage = PERMISO_PROPIO.test(msg) ? msg : 'No tienes permiso para hacer esto.';
  } else if (MENSAJE_PROPIO.test(msg)) out.userMessage = msg;
  else if (code === 'P0001') out.userMessage = msg;
  else if (code === '23505') out.userMessage = /memberships_no_duplicada/.test(msg + (e.details || ''))
    ? 'Este cobro ya fue registrado (mismo socio, plan, fecha de inicio y tipo). Avisa al administrador; si es otro cobro distinto, cambia la fecha de inicio.'
    : 'Ese dato ya existe (está repetido).';
  else if (code === '23514') out.userMessage = 'Algún dato no cumple las reglas (revisa números, fechas y horas).';
  else if (code === '23503') out.userMessage = 'Ese dato depende de otro que ya no existe o que aún se usa. Revisa y vuelve a intentar.';
  else if (code === '23502') out.userMessage = 'Falta un dato obligatorio.';
  else if (/JWT|expired|invalid.*token/i.test(msg)) out.userMessage = 'Tu sesión venció. Vuelve a entrar.';
  else if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) out.userMessage = 'Sin conexión con el servidor. Revisa tu internet y vuelve a intentar. Lo que escribiste no se perdió.';
  return out;
}

// Ronda 15: las lecturas por páginas llevan SIEMPRE un orden fijo (la llave de la tabla) y avanzan por lo que el servidor devolvió de verdad, no por lo que se pidió. Así, aunque Supabase corte cada
// respuesta en un máximo de filas ("Max rows", 1.000 por defecto) o cambie la tabla entre una página y otra, nunca se repiten ni se omiten filas. La llave de cada tabla es "id" salvo las de data/consulta.js.
// Funciones de la base que devuelven una TABLA (no un solo dato): se leen por páginas con la llave única de lo que devuelven. Las demás devuelven un solo jsonb o muy pocas filas.
const RPC_TABLA = { membresias_publicas: ['id'], visitantes: ['celular9'] };
const PASO_LECTURA = 1000;
/** Lee todas las páginas de una consulta (build() arma una consulta nueva con su orden y con "Prefer: count=exact").
 *  Ronda de rendimiento 2: ya no se pide una página vacía para saber que terminó. Cada respuesta trae el TOTAL en el encabezado Content-Range (supabase-js lo entrega como "count") y se termina cuando lo leído lo alcanza.
 *  Se sigue avanzando por lo que el servidor devolvió de verdad (no por lo pedido), así que aunque corte cada respuesta en un máximo de filas la lectura sigue completa.
 *  Sin total (un servidor que no lo manda) se conserva la regla de antes: termina cuando llega una página vacía. Si la tabla se achicó entre una página y otra (PGRST103, "rango no satisfacible"), también terminó. */
async function leerPaginas(build, errorDe, paso = PASO_LECTURA) {
  const todo = [];
  for (let desde = 0; ;) {
    const { data, error, count, status } = await build().range(desde, desde + paso - 1);
    if (error) { if (desde > 0 && (error.code === 'PGRST103' || status === 416)) break; throw errorDe(error); }
    if (!data || !data.length) break;
    todo.push(...data); desde += data.length;
    if (typeof count === 'number' && desde >= count) break;
  }
  return todo;
}
/** La base todavía no tiene la función leer_lote (no se volvió a correr schema.sql): la pantalla sigue funcionando leyendo tabla por tabla. */
const faltaLote = (e) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.status === 404 || /Could not find the function|leer_lote.*does not exist/i.test(String(e.message || '')));

export function createSupabaseAdapter(cfg) {
  if (!window.supabase?.createClient) throw new Error('No se cargó la librería de Supabase (web/vendor/supabase.js).');
  if (!cfg.supabaseUrl || /TU-PROYECTO/.test(cfg.supabaseUrl) || !cfg.supabaseAnonKey || /TU_CLAVE/.test(cfg.supabaseAnonKey)) {
    throw new Error('Falta configurar web/config.js con la URL y la clave anónima de Supabase.');
  }
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const listeners = new Set();
  let loteNoDisponible = false, avisoLote = false;

  async function perfil(userId) {
    const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw mapError(error);
    return data;
  }
  async function sesionCompleta(session) {
    if (!session) return null;
    const p = await perfil(session.user.id);
    if (!p || !p.active) {
      await client.auth.signOut();
      const e = new Error('Tu cuenta todavía no está activada. Pídele al administrador que la active.'); e.userMessage = e.message; throw e;
    }
    return { user: { id: session.user.id, email: session.user.email }, profile: p };
  }
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') listeners.forEach((f) => f('RECOVERY', null));
    else if (event === 'SIGNED_OUT') listeners.forEach((f) => f('SIGNED_OUT', null));
  });

  const api = {
    mode: 'supabase',
    auth: {
      async init() { const { data } = await client.auth.getSession(); return sesionCompleta(data.session); },
      async signIn(email, password) {
        const { data, error } = await client.auth.signInWithPassword({ email: String(email).trim(), password });
        if (error) { const e = new Error(error.message); e.userMessage = /Invalid login/i.test(error.message) ? 'Correo o contraseña incorrectos.' : mapError(error).userMessage || error.message; throw e; }
        return sesionCompleta(data.session);
      },
      async signOut() { await client.auth.signOut(); },
      async resetPassword(email) {
        const { error } = await client.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: location.origin + location.pathname });
        if (error) throw mapError(error);
        return true;
      },
      async updatePassword(password) { const { error } = await client.auth.updateUser({ password }); if (error) throw mapError(error); return true; },
      onChange(f) { listeners.add(f); return () => listeners.delete(f); },
      // Verificación en dos pasos (app autenticadora TOTP) con la autenticación multifactor de Supabase Auth. Sin códigos de recuperación.
      mfa: {
        async estado() {
          const { data: req, error: e1 } = await client.rpc('requiere_2fa'); if (e1) throw mapError(e1);
          const { data: aal, error: e2 } = await client.auth.mfa.getAuthenticatorAssuranceLevel(); if (e2) throw mapError(e2);
          const { data: fs } = await client.auth.mfa.listFactors();
          const verificados = (fs?.totp || []).filter((f) => f.status === 'verified');
          return { requerido: !!req, nivel: aal.currentLevel === 'aal2' ? 'aal2' : 'aal1', tieneFactor: verificados.length > 0, factorId: verificados[0]?.id || null, demo: false };
        },
        async inscribir() {
          const { data: fs } = await client.auth.mfa.listFactors();
          for (const f of (fs?.all || []).filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) await client.auth.mfa.unenroll({ factorId: f.id });
          const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Centro de control ' + new Date().toISOString().slice(0, 10) });
          if (error) throw mapError(error);
          return { factorId: data.id, qr: data.totp.qr_code, secreto: data.totp.secret, demo: false };
        },
        async verificar(codigo, factorId) {
          let id = factorId;
          if (!id) { const { data: fs } = await client.auth.mfa.listFactors(); id = (fs?.totp || []).find((f) => f.status === 'verified')?.id; }
          if (!id) { const e = new Error('No hay una app autenticadora inscrita.'); e.userMessage = e.message; throw e; }
          const { data: ch, error: e1 } = await client.auth.mfa.challenge({ factorId: id }); if (e1) throw mapError(e1);
          const { error: e2 } = await client.auth.mfa.verify({ factorId: id, challengeId: ch.id, code: String(codigo).trim() });
          if (e2) { const e = new Error(e2.message); e.userMessage = 'El código no es correcto o ya venció. Revisa tu app autenticadora e intenta de nuevo.'; throw e; }
          return true;
        },
      },
    },
    async list(table, q = {}) {
      const build = (contar = true) => {   // contar: pide el total (Prefer: count=exact) para saber cuándo terminó la lectura por páginas; una lectura con límite no lo necesita
        let s = client.from(table).select('*', contar ? { count: 'exact' } : undefined);
        for (const [k, v] of Object.entries(q.eq || {})) s = s.eq(k, v);
        for (const [k, v] of Object.entries(q.neq || {})) s = s.neq(k, v);
        for (const [k, v] of Object.entries(q.in || {})) s = s.in(k, v);
        for (const [k, v] of Object.entries(q.gte || {})) s = s.gte(k, v);
        for (const [k, v] of Object.entries(q.lte || {})) s = s.lte(k, v);
        const usadas = [];
        for (const o of q.order || []) { const [c, d] = Array.isArray(o) ? o : [o, 'asc']; usadas.push(c); s = s.order(c, { ascending: d !== 'desc' }); }
        for (const k of llaveDe(table)) if (!usadas.includes(k)) s = s.order(k);   // la llave desempata: sin ella dos páginas pueden repetir u omitir filas
        return s;
      };
      if (q.limit) { const { data, error } = await build(false).limit(q.limit); if (error) throw mapError(error); return data; }
      return leerPaginas(build, mapError);
    },
    /** Varias tablas en UNA sola petición (función leer_lote de la base: security invoker, así que RLS aplica igual que en cada lectura directa; lista cerrada de tablas). Devuelve { tabla: filas }, cada una en el orden fijo de su llave.
     *  Las tablas grandes se leen por páginas dentro del lote: solo se vuelven a pedir las que quedaron incompletas. estados: { tabla: 'estado' } = de esas tablas solo las filas con ese estado. */
    async leerLote(tablas, { estados = {} } = {}) {
      const unicas = [...new Set(tablas)];
      const unaPorUna = async () => { const filas = await Promise.all(unicas.map((t) => api.list(t, estados[t] ? { eq: { estado: estados[t] } } : {}))); return Object.fromEntries(unicas.map((t, i) => [t, filas[i]])); };
      if (loteNoDisponible) return unaPorUna();
      // Cualquier fallo de la lectura por lote (la función no existe, la base la rechaza con 400, red, permiso...) NO rompe la pantalla: se lee tabla por tabla con las lecturas de siempre
      // (si el problema es de verdad —sin permiso, sin red— esas lecturas lanzan su propio error). Un solo aviso en la consola por sesión; un rechazo fijo (404, 400) deja de intentarse.
      const alternar = (error) => {
        if (!avisoLote) { avisoLote = true; try { console.warn('Lectura por lote no disponible (' + String(error?.message || error) + '): se lee tabla por tabla.'); } catch { /* sin consola */ } }
        if (faltaLote(error) || error?.status === 400 || /Acción no válida/.test(String(error?.message || ''))) loteNoDisponible = true;
        return unaPorUna();
      };
      const res = Object.fromEntries(unicas.map((t) => [t, []])), desde = {};
      let pendientes = unicas;
      for (let vuelta = 0; pendientes.length; vuelta++) {
        if (vuelta > 1000) throw new Error('La lectura por lote no termina.');
        // p_estados solo con las tablas de ESTA petición: la base rechaza ("Acción no válida") un estado de una tabla que no viene en p_tablas, y en las páginas siguientes solo vuelven las incompletas
        const estadosAhora = Object.fromEntries(pendientes.filter((t) => estados[t]).map((t) => [t, estados[t]]));
        let data, error;
        try { ({ data, error } = await client.rpc('leer_lote', { p_tablas: pendientes, p_desde: desde, p_limite: PASO_LECTURA, p_estados: estadosAhora })); } catch (e) { error = e; }
        if (error) return alternar(error);
        const siguientes = [];
        for (const t of pendientes) {
          const r = data && data[t];
          if (!r || !Array.isArray(r.filas)) return alternar(new Error('La respuesta de la lectura por lote no trae la tabla ' + t + '.'));
          res[t].push(...r.filas);
          if (r.siguiente != null) { siguientes.push(t); desde[t] = r.siguiente; }
        }
        pendientes = siguientes;
      }
      return res;
    },
    async insert(table, rows) {
      const { data, error } = await client.from(table).insert(rows).select();
      if (error) throw mapError(error);
      return data;
    },
    async update(table, id, patch) {
      const { data, error } = await client.from(table).update(patch).eq('id', id).select();
      if (error) throw mapError(error);
      if (!data || !data.length) { const e = new Error('Sin cambios'); e.userMessage = 'No se pudo guardar: no tienes permiso, o el registro ya fue aprobado.'; throw e; }
      return data[0];
    },
    async upsert(table, row, keys) {
      const { data, error } = await client.from(table).upsert(row, { onConflict: keys.join(',') }).select();
      if (error) throw mapError(error);
      return data[0];
    },
    async remove(table, id) {
      const { data, error } = await client.from(table).delete().eq('id', id).select();
      if (error) throw mapError(error);
      if (!data || !data.length) { const e = new Error('Sin cambios'); e.userMessage = 'No se pudo borrar: no tienes permiso o el registro ya fue aprobado.'; throw e; }
    },
    async rpc(name, args) {
      // las funciones que devuelven una tabla grande (membresías, visitantes) se leen por páginas con orden fijo: Supabase corta cada respuesta en un máximo de filas
      if (RPC_TABLA[name]) return leerPaginas(() => RPC_TABLA[name].reduce((c, k) => c.order(k), client.rpc(name, args || {}, { count: 'exact' })), mapError);
      const { data, error } = await client.rpc(name, args || {});
      if (error) throw mapError(error);
      return data;
    },
    /** Fotos de evidencia: bucket privado "evidencias" con URL firmada de corta duración (5 minutos). */
    storage: {
      async subir(path, blob) {
        const { error } = await client.storage.from('evidencias').upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false });
        if (error) throw mapError(error);
        return path;
      },
      async url(path) {
        const { data, error } = await client.storage.from('evidencias').createSignedUrl(path, 300);
        if (error) throw mapError(error);
        return data.signedUrl;
      },
      async quitar(path) { const { error } = await client.storage.from('evidencias').remove([path]); if (error) throw mapError(error); },
    },
    /** Avisa cuando cambian las tablas indicadas (Supabase Realtime, que respeta RLS). Devuelve la función para dejar de escuchar. */
    subscribe(tables, cb) {
      const ch = client.channel('rt-' + Math.random().toString(36).slice(2));
      for (const table of tables || []) ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => cb({ table }));
      ch.subscribe();
      return () => { client.removeChannel(ch); };
    },
    getToday: null,
  };
  return api;
}
