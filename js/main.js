// Arranque de la aplicación: sesión, menú por rol, enrutador por hash, cierre por inactividad.
import { h, mount } from './ui/dom.js';
import { errorBox, loadingBox, confirmDialog, toast } from './ui/modal.js';
import { createData } from './data/index.js';
import { decidirModo } from './data/modo.js';
import { app, chipPersona } from './app.js';
import { ROUTES, rutaPermitida, tituloInicio, etiquetaRuta, REDIRECCIONES } from './routes.js';
import { renderLogin, renderMfa } from './login.js';
import { destroyCharts } from './charts/chart.js';
import { conservarVista, vigilarCampos } from './ui/vista.js';
import { iniciarRender, restaurarEstado, guardarEstado } from './ui/volver.js';
import { cargarAlertasEquipo, pintarInsignias } from './views/_alertas-equipo.js';
import { nombreNegocio } from './lib/parametros-negocio.js';
import { esqueleto } from './ui/esqueleto.js';
import { precargarRuta, precargarDemo, rutaDeHash } from './precarga.js';

const root = document.getElementById('root');
const cfg = window.APP_CONFIG || {};   // sin config.js la herramienta NO cae en la demo: decidirModo (data/modo.js) la detiene con un aviso simple
app.cfg = cfg;
let navKey = 0;
// rendimiento 2: el adaptador demo y sus datos se piden a la vez (no uno detrás de otro). Solo si decidirModo (la misma regla que abre la demo) dice 'demo': con datos de Supabase o un modo mal escrito NO se pide nada de /demo/.
let modoCfg = null; try { modoCfg = decidirModo(cfg); } catch { /* boot() lo muestra */ }
if (modoCfg === 'demo') precargarDemo();
precargarRuta(rutaDeHash(location.hash), null);                  // y, si se abrió una pantalla directa (recarga), sus módulos ya van bajando mientras se verifica la sesión

function theme(set) {
  try { if (set) localStorage.setItem('al-theme', set); else set = localStorage.getItem('al-theme'); } catch { /* sin almacenamiento */ }
  if (set) document.documentElement.setAttribute('data-theme', set); else document.documentElement.removeAttribute('data-theme');
  return set;
}
theme();

function startFatal(e) {
  mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' }, h('h1', {}, 'No se pudo iniciar'), h('p', {}, e.userMessage || e.message), h('p', { class: 'muted' }, 'Revisa web/config.js y la guía docs/GUIA_CONFIGURACION.md.'))));
}

async function boot() {
  try { app.db = await createData(cfg); } catch (e) { return startFatal(e); }
  if (app.db.mode === 'demo') window.__alApp = app;   // solo con la demo de verdad: las pruebas de navegador disparan una actualización automática
  app.db.auth.onChange((ev) => {
    if (ev === 'RECOVERY') renderLogin(root, { recovery: true, onSession: enter });
    if (ev === 'SIGNED_OUT' && app.user) { app.setSession(null); renderLogin(root, { onSession: enter }); }
  });
  let s = null;
  try { s = await app.db.auth.init(); } catch (e) { return renderLogin(root, { onSession: enter, message: e.userMessage || e.message }); }
  if (s) await enter(s); else renderLogin(root, { onSession: enter });
}

/** Admin y dueño: si Ajustes exige la verificación en dos pasos y la sesión aún es aal1, se pide el código antes de mostrar nada. */
async function verificarMfa() {
  let estado;
  try { estado = await app.db.auth.mfa.estado(); } catch (e) { console.error(e); return true; }
  if (!estado.requerido || estado.nivel === 'aal2') return true;
  return new Promise((resolve) => renderMfa(root, { estado, onOk: () => resolve(true), onSalir: () => resolve(false) }));
}
async function enter(session) {
  if (!session) return renderLogin(root, { onSession: enter });
  app.setSession(session);
  precargarRuta(rutaDeHash(location.hash), app.role);   // ya se sabe el rol: los módulos de la pantalla de entrada bajan mientras se verifica el segundo paso y se leen los ajustes
  if (!(await verificarMfa())) return salir();
  mount(root, loadingBox('Entrando…'));
  // el contador de pendientes del menú (solo el administrador) NO bloquea la entrada: se pide después de pintar la pantalla (route)
  try { await Promise.all([app.refreshParams(), app.refreshPerfiles()]); } catch (e) { mount(root, errorBox(e, () => enter(session))); return; }
  buildShell();
  vigilarCampos(document.getElementById('main'));
  rutaActual = null;
  watchInactivity();
  if (!location.hash.startsWith('#/')) history.replaceState(null, '', location.pathname + '#/');
  route();
}

async function salir(mensaje) {
  rutaActual = null;
  try { await app.db.auth.signOut(); } catch { /* ya sin sesión */ }
  app.setSession(null);
  clearTimeout(idleTimer);
  history.replaceState(null, '', location.pathname + '#/');
  renderLogin(root, { onSession: enter, message: mensaje });
}

// ------------------------------------------------------------- inactividad
let idleTimer, idleBound = false, lastTick = 0;
function watchInactivity() {
  const ms = (cfg.inactividadMin || 30) * 60 * 1000;
  const reset = () => { const n = Date.now(); if (n - lastTick < 1000) return; lastTick = n; clearTimeout(idleTimer); idleTimer = setTimeout(() => salir('Cerramos tu sesión por inactividad. Vuelve a entrar.'), ms); };
  if (!idleBound) { ['click', 'keydown', 'touchstart', 'mousemove', 'scroll'].forEach((ev) => window.addEventListener(ev, reset, { passive: true })); idleBound = true; }
  lastTick = 0; reset();
}

// ------------------------------------------------------------- shell
const NAV_MOBILE = { admin: ['/', '/pendientes', '/plan', '/socios'], owner: ['/', '/plan', '/socios', '/kpis'], staff: ['/', '/mis-pendientes', '/dia', '/socios'] };
const CORTO = { '/': { admin: 'Inicio', owner: 'Resumen', staff: 'Mi día' }, '/pendientes': 'Pendientes', '/plan': 'Plan', '/kpis': 'KPIs', '/socios': 'Socios', '/dia': 'Hoy', '/horario': 'Horario', '/registros': 'Registros', '/mis-pendientes': 'Pendientes' };

const menuItems = () => ROUTES.filter((r) => rutaPermitida(r[0], app.role, app.params));
let headerEl = null;
function medirEncabezado() { if (headerEl) document.documentElement.style.setProperty('--header-h', headerEl.offsetHeight + 'px'); }

function buildShell() {
  const items = menuItems();
  const groups = [...new Set(items.map((r) => r[5]))];
  const label = (r) => (r[0] === '/' ? tituloInicio(app.role) : etiquetaRuta(r, app.role));
  const link = (r) => h('a', { href: '#' + r[0], class: 'nav-link', 'data-path': r[0] }, h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, r[4]), h('span', { class: 'nav-txt' }, label(r)),
    r[0] === '/pendientes' && h('span', { class: 'nav-badge', id: 'badge-pend', hidden: !app.pending }, app.pending));
  const side = h('nav', { class: 'sidenav', id: 'sidenav', 'aria-label': 'Menú principal' }, groups.map((g) => h('div', { class: 'nav-group' }, h('div', { class: 'nav-title' }, g), items.filter((r) => r[5] === g).map(link))));
  const corto = (r) => { const c = CORTO[r[0]]; return typeof c === 'object' ? c[app.role] : c || etiquetaRuta(r, app.role); };
  const bottom = h('nav', { class: 'bottomnav', 'aria-label': 'Menú rápido' },
    NAV_MOBILE[app.role].map((p) => items.find((r) => r[0] === p)).filter(Boolean).map((r) => h('a', { href: '#' + r[0], class: 'bn-link', 'data-path': r[0] }, h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, r[4]), h('span', {}, corto(r)))),
    h('button', { type: 'button', class: 'bn-link', id: 'btn-menu', onclick: () => { document.body.classList.toggle('menu-open'); }, 'aria-expanded': 'false' }, h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, '≡'), h('span', {}, 'Menú')));
  const demo = app.db.mode === 'demo' ? h('div', { class: 'demo-bar' },
    h('span', {}, h('strong', {}, 'MODO DEMO'), h('span', { class: 'demo-txt' }, ' · datos ficticios, solo en este navegador')),
    h('label', {}, 'Simular hoy: ', h('input', { type: 'date', id: 'demo-hoy', value: app.hoy(), onchange: (e) => { app.db.setToday(e.target.value || null); e.target.value = app.hoy(); route(); } })),   // ronda 12: al vaciar el selector vuelve a la fecha real del día y el campo la muestra
    h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => { if (await confirmDialog({ title: 'Reiniciar demostración', message: 'Se borrarán los cambios hechos en el modo demo y volverán los datos de ejemplo.', danger: true, confirmLabel: 'Reiniciar' })) { app.db.reset(); await salir(); } } }, 'Reiniciar datos')) : null;
  const top = h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'CRM'), h('span', { class: 'brand-txt' }, h('strong', {}, 'Centro de control'), h('span', { id: 'brand-negocio' }, nombreNegocio(app.params)))),
    h('div', { class: 'top-right' },
      h('span', { class: 'role-chip', id: 'role-chip', title: 'Tu rol y tu cargo en esta herramienta' }, chipPersona(app.profile)),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'btn-theme', 'aria-label': 'Cambiar entre modo claro y oscuro', onclick: () => { theme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); route(); } }, '◐'),
      h('button', { type: 'button', class: 'btn btn-sm', id: 'btn-logout', onclick: () => salir() }, h('span', { class: 'solo-pc' }, 'Cerrar sesión'), h('span', { class: 'solo-movil' }, 'Salir'))));
  const offline = h('div', { class: 'offline-bar', id: 'offline', role: 'alert', hidden: true }, 'Sin conexión. Lo que escribas en un formulario no se pierde mientras no lo cierres; vuelve a intentar cuando regrese el internet.');
  const main = h('main', { id: 'main', class: 'main', tabindex: '-1' });
  // El encabezado (aviso demo + logo) va en UN bloque fijo arriba y por encima de la barra lateral, que empieza justo debajo.
  headerEl = h('div', { class: 'app-header', id: 'app-header' }, demo, offline, top);
  mount(root, h('div', { class: 'app' }, headerEl, h('div', { class: 'layout' }, side, main), bottom, h('div', { class: 'scrim', onclick: () => document.body.classList.remove('menu-open') })));
  medirEncabezado();
  if (window.ResizeObserver) new ResizeObserver(medirEncabezado).observe(headerEl); else window.addEventListener('resize', medirEncabezado);
  window.addEventListener('offline', () => { offline.hidden = false; });
  window.addEventListener('online', () => { offline.hidden = true; });
  app.onPending = (n) => { const b = document.getElementById('badge-pend'); if (b) { b.textContent = n; b.hidden = !n; } };
}

// ------------------------------------------------------------- router
// Ronda 4: si la ruta es la MISMA (cambió una pestaña, un filtro, el orden o hubo un "refrescar"), no se muestra "Cargando…" ni se sube al inicio:
// la vista vieja queda en pantalla hasta que la nueva está lista y el cambio se hace con conservarVista (scroll, scroll interno y foco).
let rutaActual = null;
async function route(origen = 'hash') {
  const main = document.getElementById('main');
  if (!main || !app.user) return;
  const hash = location.hash || '#/';
  if (!hash.startsWith('#/')) return;
  const [rawPath, qs] = hash.slice(1).split('?');
  const path = rawPath || '/';
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  document.body.classList.remove('menu-open');
  if (REDIRECCIONES[path]) { history.replaceState(null, '', '#' + REDIRECCIONES[path](query)); return route(origen); }   // ronda 8: rutas que cambiaron de nombre
  if (!rutaPermitida(path, app.role, app.params)) {
    // ronda 8: nunca se queda en silencio — vuelve al inicio y explica por qué
    history.replaceState(null, '', '#/'); toast('Esa pantalla no está disponible para tu perfil. Te llevamos al inicio.', 'info', 6000); return route();
  }
  const mine = ++navKey;
  document.querySelectorAll('[data-path]').forEach((a) => { const on = a.dataset.path === path; if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const r = ROUTES.find((x) => x[0] === path);
  document.title = (path === '/' ? tituloInicio(app.role) : etiquetaRuta(r, app.role)) + ' · ' + nombreNegocio(app.params);
  const marca = document.getElementById('brand-negocio'); if (marca) marca.textContent = nombreNegocio(app.params);
  const misma = path === rutaActual && !!main.firstElementChild && !main.querySelector(':scope > .loading, :scope > .esqueleto');   // si lo que hay es el esqueleto de otra pantalla que aún carga, no es "la misma"
  app.limpiarVista && app.limpiarVista();
  if (!misma) { destroyCharts(); mount(main, esqueleto(path === '/' ? tituloInicio(app.role) : etiquetaRuta(r, app.role))); }   // rendimiento 2: la estructura aparece de inmediato; los datos la llenan cuando llegan
  precargarRuta(path, app.role);                                                                                                  // todos los módulos de la pantalla bajan a la vez
  try {
    const mod = await r[3]();
    if (mine !== navKey) return;
    // Ronda 6: al volver del informe la lista recupera su página, su orden y su scroll; al refrescarse la misma ruta, sus tablas conservan página y orden
    iniciarRender(hash, { desdeInforme: rutaActual === '/informe' && path !== '/informe', conservar: misma && origen === 'refresco' });
    const node = await mod.default(app, query);
    if (mine !== navKey) return;
    const poner = () => { destroyCharts(); mount(main, node); };
    if (misma && !app.alMontar) {
      conservarVista(main, poner, { valores: origen === 'refresco' });
    } else {
      poner();
      rutaActual = path;
      // si la ruta trae un ancla (por ejemplo desde un código del plan), la vista la resuelve con app.alMontar
      let restaurado = false;
      let focoPropio = false;   // ronda 7: si la vista ya puso el foco en algo (la primera fila resaltada, un campo), el router no se lo quita
      if (app.alMontar) { const f = app.alMontar; app.alMontar = null; f(main); focoPropio = document.activeElement !== main && main.contains(document.activeElement); } else if (!(restaurado = restaurarEstado(main, (t) => toast(t, 'ok', 6000)))) { main.scrollTo ? main.scrollTo(0, 0) : null; window.scrollTo(0, 0); }
      if (!focoPropio && (!restaurado || !document.querySelector('.fila-volver'))) main.focus({ preventScroll: true });   // al volver del informe el foco queda en la fila resaltada
    }
    rutaActual = path;
    app.db.marcar && app.db.marcar('pintada:' + path);   // solo para medir (data/cache.js): cuántas lecturas y grupos en serie llevaba la pantalla al pintarse
    // ronda 7: las insignias del menú (alertas de vencimiento) se actualizan en cada pantalla del equipo; el contador de pendientes del administrador también. Rendimiento 2: van DESPUÉS de pintar la pantalla
    // (y las lecturas completas que la pantalla ya trajo responden a las filtradas por estado, sin pedirlas otra vez).
    if (app.isStaff()) cargarAlertasEquipo(app).then(pintarInsignias).catch(() => {});
    else if (app.isAdmin()) app.refreshPending().catch(() => {});
  } catch (e) {
    if (mine !== navKey) return;
    console.error(e);
    rutaActual = null;
    mount(main, errorBox(e, () => route('refresco')));
  }
}
app.route = () => route('refresco');
window.addEventListener('hashchange', () => route('hash'));
// Ronda 6: al pulsar un código del informe desde una lista, se guarda el estado de la lista para que "← Volver" regrese exactamente a ese lugar
document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="#/informe?"]'); if (a && a.closest('#main') && !(location.hash || '').startsWith('#/informe')) guardarEstado(a); }, true);
window.addEventListener('error', (e) => { if (app.user) console.error(e.error || e.message); });
boot();
