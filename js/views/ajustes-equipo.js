// Ajustes › Equipo (solo administrador, ronda 9): las personas que usan la herramienta. De cada una se cambia el apodo (el nombre que se ve), el rol (Dueño, Recepción o Comercial) y si está activa.
// No se borran personas (se desactivan, para conservar el historial). El rol de administrador es solo del administrador: no se asigna, no se cambia y no se desactiva desde aquí; lo hace valer la base
// (tg_profiles_protegidos), no solo esta pantalla. Las cuentas de acceso se crean en el panel de Supabase; una cuenta nueva aparece aquí como "Sin asignar" y no ve ningún dato hasta que se le pone un rol.
import { h } from '../ui/dom.js';
import { card, dataTable, badge } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { toast } from '../ui/modal.js';
import { ROLES_EDITABLES, apodo, claveDeRol, etiquetaDeRol, estadoPerfil, datosDeRol, apodoRepetido } from '../lib/equipo.js';

const ESTADO = {
  admin: ['🔒 Administrador (protegido)', 'info'], sin_asignar: ['⏳ Sin asignar (sin acceso a datos)', 'amarillo'],
  activa: ['✔ Activa', 'verde'], inactiva: ['— Inactiva', 'neutral'],
};
const ORDEN = { sin_asignar: 0, admin: 1, activa: 2, inactiva: 3 };

export async function equipoTab(app) {
  const perfiles = await app.db.list('profiles', { order: ['full_name'] });
  const filas = perfiles.slice().sort((a, b) => (ORDEN[estadoPerfil(a)] - ORDEN[estadoPerfil(b)]) || apodo(a).localeCompare(apodo(b), 'es'));

  const editar = (p) => {
    const est = estadoPerfil(p), esAdmin = est === 'admin', nueva = est === 'sin_asignar';
    const campos = [{ name: 'full_name', label: 'Apodo (el nombre que se ve)', type: 'text', required: true, maxlength: 40, full: true, help: 'Sale en el encabezado, en quién hizo cada registro, en "Atendido por" y en las hojas de papel. Cambiarlo no pierde nada del historial.' }];
    if (!esAdmin) campos.push(
      { name: 'rol', label: 'Rol', type: 'select', required: true, full: true, options: [{ value: '', label: nueva ? 'Elige un rol…' : 'Elige…' }, ...ROLES_EDITABLES.map((r) => ({ value: r.clave, label: `${r.etiqueta} · ${r.ayuda}` }))], help: 'El rol de administrador es solo tuyo y no se asigna desde aquí.' },
      { name: 'active', label: 'Cuenta activa', type: 'checkbox', full: true, help: nueva ? 'Al guardar con un rol, la cuenta queda activa y ya puede entrar.' : 'Desactiva en vez de borrar: así no se pierde lo que registró.' });
    return openForm({
      title: nueva ? `Asignar rol: ${apodo(p) || 'cuenta nueva'}` : esAdmin ? 'Cambiar apodo del administrador' : `Editar: ${apodo(p)}`, size: 'md',
      intro: esAdmin ? 'El administrador está protegido: su rol no se cambia y no se desactiva desde la herramienta. Solo puedes cambiar su apodo.' : nueva ? 'Esta cuenta se creó en Supabase y todavía no ve ningún dato. Elige su apodo y su rol para darle acceso.' : undefined,
      fields: campos, values: { full_name: apodo(p), rol: esAdmin || nueva ? '' : claveDeRol(p), active: nueva ? true : !!p.active }, submitLabel: 'Guardar',
      onSubmit: async (v) => {
        const nombre = String(v.full_name || '').trim();
        if (!nombre) throw new Error('Escribe el apodo.');
        if (apodoRepetido(perfiles, nombre, p.id)) throw new Error('Ya hay otra persona con ese apodo: elige uno distinto para no confundirlas.');
        const patch = { full_name: p.full_name && /\(demo\)/i.test(p.full_name) && nombre === apodo(p) ? p.full_name : nombre };
        if (!esAdmin) {
          const datos = datosDeRol(v.rol, p);
          if (!datos) throw new Error('Elige un rol: Dueño, Recepción o Comercial.');
          Object.assign(patch, datos, { active: nueva ? true : !!v.active });
        }
        await app.db.update('profiles', p.id, patch); await app.refreshPerfiles();
        toast(nueva ? 'Guardado ✔ · la cuenta ya tiene acceso.' : 'Guardado ✔ · persona actualizada.'); app.route();
      },
    });
  };

  const nSin = filas.filter((p) => estadoPerfil(p) === 'sin_asignar').length;
  return card('Equipo',
    h('p', { class: 'muted' }, 'Las personas que usan la herramienta. Las cuentas de acceso se crean en el panel de Supabase (Authentication > Users); aquí cambias el apodo, el rol y si la cuenta está activa. No se borran personas: se desactivan.'),
    nSin ? h('div', { class: 'alert alert-amarillo', role: 'alert', id: 'aviso-sin-asignar' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, nSin === 1 ? 'Hay 1 cuenta sin asignar' : `Hay ${nSin} cuentas sin asignar`), h('p', {}, 'Todavía no ven ningún dato. Pulsa "Asignar rol" para darles acceso.'))) : null,
    dataTable({ rows: filas, pageSize: 30, caption: 'Equipo', empty: { title: 'Todavía no hay personas', text: 'Crea las cuentas en el panel de Supabase y aparecerán aquí.' },
      columns: [
        { key: 'full_name', label: 'Persona', valor: (p) => apodo(p), render: (p) => h('strong', {}, apodo(p) || '(sin apodo)') },
        { key: 'rol', label: 'Rol', valor: (p) => etiquetaDeRol(p), render: (p) => (estadoPerfil(p) === 'sin_asignar' ? h('span', { class: 'muted' }, 'Sin rol') : etiquetaDeRol(p)) },
        { key: 'estado', label: 'Estado', sortable: false, render: (p) => badge(...ESTADO[estadoPerfil(p)]) },
        { key: '_a', label: 'Acciones', sortable: false, class: 'col-acciones', render: (p) => { const e = estadoPerfil(p); return h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: ['btn', 'btn-sm', e === 'sin_asignar' && 'btn-primary'], 'data-editar-persona': p.id, onclick: () => editar(p) }, e === 'sin_asignar' ? 'Asignar rol' : e === 'admin' ? 'Cambiar apodo' : 'Editar')); } },
      ] }));
}
