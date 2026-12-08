// Pantalla de entrada: correo y contraseña, recuperar contraseña y, en modo demo, entrar como cada rol.
import { h, mount } from './ui/dom.js';
import { openForm } from './ui/form.js';
import { toast, friendlyError } from './ui/modal.js';
import { app, ROL_TXT } from './app.js';
import { NOMBRE_NEGOCIO_DEFECTO } from './lib/parametros-negocio.js';   // antes de iniciar sesión no se pueden leer parámetros: aquí siempre va el valor por defecto

export function renderLogin(root, { onSession, message, recovery }) {
  const db = app.db;
  const err = h('div', { class: 'form-error', role: 'alert', hidden: !message }, message || '');
  const showErr = (m) => { err.hidden = !m; err.textContent = m || ''; };

  if (recovery) {
    const f = h('form', { class: 'login-form', novalidate: true },
      h('h1', {}, 'Elige tu nueva contraseña'), err,
      h('div', { class: 'field' }, h('label', { for: 'np' }, 'Nueva contraseña (mínimo 8 caracteres)'), h('input', { id: 'np', type: 'password', autocomplete: 'new-password', minlength: 8 })),
      h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, 'Guardar contraseña'));
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); showErr('');
      const pw = f.querySelector('#np').value;
      if (pw.length < 8) return showErr('La contraseña debe tener al menos 8 caracteres.');
      try { await db.auth.updatePassword(pw); toast('Contraseña cambiada.'); history.replaceState(null, '', location.pathname + '#/'); onSession(await db.auth.init()); } catch (ex) { showErr(friendlyError(ex)); }
    });
    mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' }, f)));
    return;
  }

  const email = h('input', { id: 'em', type: 'email', autocomplete: 'username', required: true, placeholder: 'tu@correo.com' });
  const pw = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, 'Entrar');
  const form = h('form', { class: 'login-form', novalidate: true }, err,
    h('div', { class: 'field' }, h('label', { for: 'em' }, 'Correo'), email),
    h('div', { class: 'field' }, h('label', { for: 'pw' }, 'Contraseña'), pw), btn,
    h('button', { class: 'btn btn-link', type: 'button', onclick: () => openForm({
      title: 'Recuperar contraseña', intro: 'Te enviaremos un enlace a tu correo para elegir una contraseña nueva.',
      fields: [{ name: 'email', label: 'Tu correo', type: 'email', required: true, default: email.value }], submitLabel: 'Enviar enlace',
      onSubmit: async (v) => { await db.auth.resetPassword(v.email); toast('Si el correo existe, te llegará un enlace en unos minutos.'); },
    }) }, 'Olvidé mi contraseña'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); showErr('');
    if (!email.value.trim() || !pw.value) return showErr('Escribe tu correo y tu contraseña.');
    btn.disabled = true;
    try { onSession(await db.auth.signIn(email.value, pw.value)); } catch (ex) { showErr(friendlyError(ex)); btn.disabled = false; }
  });

  const demo = db.mode === 'demo' ? h('div', { class: 'demo-box' },
    h('h2', {}, 'Modo demo'), h('p', {}, 'Los datos viven solo en este navegador. Elige con quién entrar para probar cada vista:'),
    h('div', { class: 'demo-users' }, db.demoUsers.map((u) => h('button', { type: 'button', class: 'btn', 'data-demo': u.email.split('@')[0], onclick: async () => onSession(await db.auth.signInAs(u.id)) }, `${u.role === 'staff' ? u.cargo : ROL_TXT[u.role]}: ${u.full_name.replace(' (demo)', '')}`)))) : null;

  mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' },
    h('div', { class: 'brand brand-lg' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'CRM'), h('div', {}, h('strong', {}, 'Centro de control'), h('span', {}, NOMBRE_NEGOCIO_DEFECTO))),
    h('p', { class: 'muted' }, 'Herramienta interna. Entra con tu correo y contraseña.'), form, demo)));
}

/**
 * Verificación en dos pasos (admin y dueño). Primer ingreso: inscribe la app autenticadora (código QR) y confirma con un código.
 * Siguientes ingresos: pide el código de 6 dígitos. Sin códigos de recuperación: si alguien pierde su teléfono, el admin lo resuelve desde Supabase.
 * onOk() cuando la sesión ya es aal2; onSalir() si la persona prefiere salir.
 */
export async function renderMfa(root, { estado, onOk, onSalir }) {
  const db = app.db;
  const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const showErr = (m) => { err.hidden = !m; err.textContent = m || ''; };
  let factorId = estado.factorId || null, inscripcion = null;
  const code = h('input', { id: 'mfa-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]{6}', required: true, placeholder: '123456' });
  const btn = h('button', { class: 'btn btn-primary btn-lg', type: 'submit', id: 'mfa-enviar' }, 'Confirmar');
  const cuerpo = h('div', {});
  if (!estado.tieneFactor) {
    try { inscripcion = await db.auth.mfa.inscribir(); factorId = inscripcion.factorId; } catch (e) { showErr(friendlyError(e)); }
    cuerpo.append(
      h('p', {}, 'Para proteger la información del negocio, esta cuenta necesita verificación en dos pasos. Es solo la primera vez.'),
      h('ol', { class: 'pasos' },
        h('li', {}, 'Instala una app autenticadora en tu teléfono (Google Authenticator, Microsoft Authenticator o similar).'),
        h('li', {}, inscripcion?.qr ? ['Escanea este código QR con la app:', h('div', { class: 'mfa-qr' }, h('img', { src: inscripcion.qr, alt: 'Código QR para la app autenticadora', width: 180, height: 180 }))] : 'En el modo demo no hay código QR.'),
        inscripcion?.secreto && !estado.demo ? h('li', {}, ['Si no puedes escanear, escribe esta clave en la app: ', h('code', { id: 'mfa-secreto' }, inscripcion.secreto)]) : null,
        h('li', {}, 'Escribe aquí el código de 6 dígitos que muestra la app.')),
      h('p', { class: 'muted' }, 'No hay códigos de recuperación: si pierdes tu teléfono, pídele al administrador que lo resuelva desde Supabase (guía de configuración).'));
  } else cuerpo.append(h('p', {}, 'Escribe el código de 6 dígitos que muestra tu app autenticadora.'));
  const form = h('form', { class: 'login-form', novalidate: true }, h('h1', {}, 'Verificación en dos pasos'), estado.demo ? h('p', { class: 'demo-nota', id: 'mfa-demo' }, `Modo demo: el código fijo es ${estado.codigoDemo || '123456'}.`) : null, cuerpo, err,
    h('div', { class: 'field' }, h('label', { for: 'mfa-code' }, 'Código de 6 dígitos'), code), btn,
    h('button', { class: 'btn btn-link', type: 'button', onclick: () => onSalir() }, 'Salir'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); showErr('');
    if (!/^\d{6}$/.test(code.value.trim())) return showErr('El código tiene 6 números.');
    btn.disabled = true;
    try { await db.auth.mfa.verificar(code.value, factorId); onOk(); } catch (ex) { showErr(friendlyError(ex)); btn.disabled = false; code.select(); }
  });
  mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' }, form)));
  code.focus();
}
