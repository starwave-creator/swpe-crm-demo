// Estado compartido de la aplicación (sesión, parámetros, acceso a datos).
import { todayISO } from './lib/dates.js';
import { settingsMap } from './lib/calc.js';
import { loadTables } from './data/index.js';
import { OPERATIVAS } from './data/meta.js';

export const app = {
  cfg: null, db: null, user: null, profile: null, role: null, params: {}, pending: 0,
  hoy() { return this.db?.getToday ? this.db.getToday() : todayISO(); },
  isAdmin() { return this.role === 'admin'; },
  isOwner() { return this.role === 'owner'; },
  isStaff() { return this.role === 'staff'; },
  go(path) { location.hash = '#' + path; },
  async refreshParams() { this.params = settingsMap(await this.db.list('settings')); return this.params; },
  async refreshPending() {
    if (this.role !== 'admin') { this.pending = 0; return 0; }
    const res = await loadTables(this.db, Object.fromEntries(OPERATIVAS.map((t) => [t, { eq: { estado: 'pendiente' } }])));
    this.pending = Object.values(res).reduce((a, r) => a + r.length, 0);
    this.onPending && this.onPending(this.pending);
    return this.pending;
  },
  setSession(s) { this.user = s?.user || null; this.profile = s?.profile || null; this.role = s?.profile?.role || null; },
  nombre(id, perfiles) { const p = (perfiles || this.perfiles || []).find((x) => x.id === id); return p ? p.full_name : ''; },
  cargo(id) { return (this.perfiles || []).find((x) => x.id === id)?.cargo || ''; },
  /** "María, Comercial" para la etiqueta de quién hizo cada registro. */
  persona(id) { const p = (this.perfiles || []).find((x) => x.id === id); return p ? [p.full_name || '(sin nombre)', p.cargo].filter(Boolean).join(', ') : ''; },
  async refreshPerfiles() { this.perfiles = await this.db.list('profiles', { order: ['full_name'] }); return this.perfiles; },
  perfiles: [],
};
/** Rol técnico de cada persona. El equipo incluye Recepción y Comercial: mismos permisos, solo cambia el cargo. */
export const ROL_TXT = { admin: 'Administrador', owner: 'Dueño', staff: 'Equipo' };
/** Texto del chip del encabezado: el cargo si lo tiene ("Comercial · María"), si no el rol. */
export const chipPersona = (p) => `${p.role === 'staff' ? (p.cargo || 'Equipo') : ROL_TXT[p.role]} · ${p.full_name || 'sin nombre'}`;
