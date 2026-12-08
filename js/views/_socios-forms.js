// Formularios de socios: alta (equipo y admin), edición (admin), pedir corrección (equipo) y registro de contactos.
import { app } from '../app.js';
import { openForm } from '../ui/form.js';
import { toast, confirmDialog } from '../ui/modal.js';
import { CAMPOS_CORREGIBLES, camposFormularioSocio } from '../lib/socio-campos.js';
import { normalizarCelular, nombreCompleto, SIN_DATO } from '../lib/socios.js';
import { parseDMY, isISO } from '../lib/dates.js';
import { validarMenor } from '../lib/reglas-venta.js';

/** Alta de un socio. Queda PENDIENTE hasta que el administrador lo apruebe (si lo agrega el admin, queda aprobado). */
export function abrirAltaSocio({ ref, onDone, prefill = {} }) {
  const esAdmin = app.isAdmin();
  return openForm({
    title: 'Agregar socio nuevo', size: 'lg',
    intro: esAdmin ? 'Queda aprobado de una vez.' : 'Queda pendiente hasta que el administrador lo apruebe. Escribe el DNI completo solo aquí: después solo se verán los últimos 4 números. No escribas datos de salud.',
    fields: camposFormularioSocio({ canales: ref.channels, hoy: app.hoy(), params: app.params }), values: { como_llego: SIN_DATO, ...prefill },
    onSubmit: async (v) => {
      const menor = validarMenor({ fecha_nacimiento: v.fecha_nacimiento, permiso_apoderado: !!v.permiso_apoderado }, app.hoy(), app.params); if (menor) throw new Error(menor);
      const dniDup = (await app.db.rpc('socio_existe', { p_dni: v.dni, p_celular: null }))[0];
      if (dniDup) throw new Error(`Ya existe un socio con ese DNI: ${dniDup.nombre}. Búscalo en la lista en vez de agregarlo otra vez.`);
      const celDup = v.celular ? (await app.db.rpc('socio_existe', { p_dni: null, p_celular: v.celular }))[0] : null;
      if (celDup && !(await confirmDialog({ title: 'Ese celular ya está registrado', message: `El celular ya figura en la ficha de ${celDup.nombre}. A veces dos familiares comparten número. ¿Es otra persona y quieres agregarla de todos modos?`, confirmLabel: 'Sí, agregar' }))) throw new Error('No se agregó. Revisa si ya existe en la lista.');
      const datos = { ...v, celular: normalizarCelular(v.celular), contacto_emergencia_celular: normalizarCelular(v.contacto_emergencia_celular), situacion: 'activo',
        autoriza_fecha: v.autoriza_novedades ? app.hoy() : null, autoriza_origen: v.autoriza_novedades ? 'Al agregarlo en la herramienta' : null };
      const m = await app.db.rpc('agregar_socio', { p: datos });
      toast(esAdmin ? 'Guardado ✔ · socio agregado.' : 'Guardado ✔ · el administrador revisará el socio nuevo.');
      onDone && onDone(m);
    },
  });
}

/** Edición del admin (sin DNI: el DNI se corrige en la ficha con "Corregir DNI"). */
export function abrirEdicionSocio({ socio, dni, ref, onDone }) {
  return openForm({
    title: 'Editar socio: ' + nombreCompleto(socio), size: 'lg', fields: camposFormularioSocio({ canales: ref.channels, incluirDni: true, edicion: true, hoy: app.hoy(), params: app.params, actual: socio.como_llego }).map((f) => (f.name === 'dni' ? { ...f, help: 'Solo tú ves el DNI completo.' } : f)),
    values: { ...socio, dni: dni ?? '' },
    onSubmit: async (v) => {
      const { dni: nuevoDni, ...resto } = v;
      const patch = { ...resto, celular: normalizarCelular(resto.celular), contacto_emergencia_celular: normalizarCelular(resto.contacto_emergencia_celular) };
      if (resto.autoriza_novedades && !socio.autoriza_novedades) { patch.autoriza_fecha = app.hoy(); patch.autoriza_origen = 'Editado por el administrador'; }
      if (nuevoDni && nuevoDni !== dni) {
        const dup = (await app.db.rpc('socio_existe', { p_dni: nuevoDni, p_celular: null }))[0];
        if (dup && dup.socio_id !== socio.id) throw new Error(`Ese DNI ya pertenece a ${dup.nombre}.`);
        await app.db.upsert('member_dni', { member_id: socio.id, dni: nuevoDni }, ['member_id']);
        patch.dni_ultimos4 = String(nuevoDni).slice(-4);
      }
      await app.db.update('members', socio.id, patch);
      toast('Guardado ✔ · socio actualizado.');
      onDone && onDone();
    },
  });
}

/** El equipo no edita socios: pide la corrección y llega a la bandeja del administrador. */
export function abrirCorreccion({ socio, onDone }) {
  const etiqueta = Object.fromEntries(CAMPOS_CORREGIBLES.map((c) => [c.name, c]));
  return openForm({
    title: 'Pedir corrección: ' + nombreCompleto(socio),
    intro: 'Si un dato del socio está mal, dinos cuál es y cómo debe quedar. El administrador lo revisa y lo cambia.',
    fields: [
      { name: 'campo', label: 'Dato que está mal', type: 'select', required: true, options: CAMPOS_CORREGIBLES.map((c) => ({ value: c.name, label: c.label.replace(' (opcional)', '') })) },
      { name: 'valor', label: 'Valor correcto', type: 'text', required: true, maxlength: 200, help: 'Si es una fecha, escríbela como dd/mm/aaaa.' },
      { name: 'motivo', label: 'Notas (opcional)', type: 'textarea', rows: 2, full: true },
    ],
    onSubmit: async (v) => {
      const c = etiqueta[v.campo];
      let valor = v.valor;
      if (c.type === 'date') { valor = isISO(v.valor) ? v.valor : parseDMY(v.valor); if (!valor) throw new Error('Escribe la fecha como dd/mm/aaaa.'); }
      if (c.type === 'tel') valor = normalizarCelular(v.valor);
      await app.db.insert('change_requests', { tabla: 'members', accion: 'actualizar', registro_id: socio.id, datos: { [v.campo]: valor }, descripcion: `Corregir ${c.label.replace(' (opcional)', '').toLowerCase()} de ${nombreCompleto(socio)}`, motivo: v.motivo, estado: 'pendiente' });
      toast('Guardado ✔ · el administrador revisará la corrección.');
      onDone && onDone();
    },
  });
}
