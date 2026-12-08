// Carga desde la hoja en papel (ronda 7, punto 5). Funciones puras: leen un CSV en UTF-8 (Excel: "Guardar como CSV UTF-8"), validan fila por fila y devuelven la vista previa.
// A diferencia de lo `importado`, lo cargado desde papel CUENTA normalmente (consultas, visitas, cierres, caja, día lleno, puerta 1). Solo las fechas entre `papel_desde` y hoy.
// Lo dudoso NO se carga: queda en "Para revisar" con el motivo. Los duplicados tampoco se cargan. El CSV no se guarda en ningún lado: se procesa en el navegador.
import { parseCSV } from './csv.js';
import { fechaImport, esSi, partirNombre, dniValido } from './importar.js';
import { celular9 } from './celular.js';
import { finDePlan, SIN_DATO } from './socios.js';
import { listaDeApodos, apodo, esComercial } from './equipo.js';

export const TIPOS_PAPEL = [['prospectos', 'Consultas y prospectos'], ['pases', 'Pases de día'], ['inscripciones', 'Inscripciones, renovaciones y reingresos'], ['conteos', 'Conteos por hora']];

export const PLANTILLAS_PAPEL = {
  prospectos: { archivo: 'papel-prospectos.csv', obligatorias: ['fecha'],
    cols: ['fecha', 'nombre', 'celular', 'como_llego', 'que_pregunto', 'vino_al_negocio', 'fecha_visita', 'tipo_visita', 'se_inscribio', 'plan', 'proximo_contacto', 'consentimiento', 'atribuido_a'],
    ejemplo: ['21/03/2026', 'Rosa León (ejemplo)', '955444333', 'Instagram', 'Precios del plan de 3 meses', 'sí', '21/03/2026', 'visita sin clase', 'no', '', '24/03/2026', 'sí', ''],
    nota: 'Si ese día no hubo consultas, deja solo la fecha (y quién atendió) en una fila: se anota "Hoy no hubo consultas".' },
  pases: { archivo: 'papel-pases-de-dia.csv', obligatorias: ['fecha', 'celular'], cols: ['fecha', 'nombre', 'celular', 'monto', 'medio_pago', 'atribuido_a'],
    ejemplo: ['21/03/2026', 'Luis Rojas (ejemplo)', '999888777', '10', 'efectivo', ''], nota: 'Si dejas el monto vacío se usa S/ 10.' },
  inscripciones: { archivo: 'papel-inscripciones.csv', obligatorias: ['fecha', 'nombres', 'celular', 'plan'],
    cols: ['fecha', 'nombres', 'apellidos', 'celular', 'plan', 'monto_plan', 'matricula', 'medio_pago', 'fecha_inicio', 'fecha_fin', 'tipo', 'atribuido_a'],
    ejemplo: ['21/03/2026', 'Ana (ejemplo)', 'Torres Quispe', '987654321', '3 meses', '250', '0', 'yape', '21/03/2026', '', 'nueva', ''], nota: 'tipo: nueva, renovacion o reingreso. Si dejas la fecha de fin vacía se calcula con el plan.' },
  conteos: { archivo: 'papel-conteos.csv', obligatorias: ['fecha', 'toma', 'personas'], cols: ['fecha', 'toma', 'personas', 'instructor_conto', 'notas'],
    ejemplo: ['21/03/2026', '3 pm', '12', 'Marco (ejemplo)', ''], nota: 'toma: 8 am, 3 pm o 7:30 pm. La foto de la hoja se agrega después; hasta entonces el día queda "sin evidencia".' },
};
/** Apodo de ejemplo para la columna atribuido_a: una persona real de Recepción (si no hay, cualquiera del equipo). */
const personaDeEjemplo = (equipo) => { const a = (equipo || []).filter((p) => p.active !== false); const p = a.find((x) => x.role === 'staff' && !esComercial(x)) || a.find((x) => x.role === 'staff') || a[0]; return p ? apodo(p) : 'nombre de quien lo anotó'; };
export const plantillaPapel = (tipo, equipo) => { const t = PLANTILLAS_PAPEL[tipo]; const fila = t.cols.map((c, i) => (c === 'atribuido_a' && !t.ejemplo[i] ? personaDeEjemplo(equipo) : t.ejemplo[i])); return '\uFEFF' + [t.cols.join(','), fila.join(',')].join('\r\n') + '\r\n'; };

const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const MEDIOS = ['efectivo', 'yape', 'plin', 'tarjeta', 'otro'];
const TIPOS_VISITA = { 'visita': 'visita_sin_clase', 'visita sin clase': 'visita_sin_clase', 'clase de prueba': 'clase_prueba', 'clase': 'clase_prueba', 'pase de prueba de 3 dias': 'pase_prueba_3_dias', 'pase de prueba': 'pase_prueba_3_dias', 'pase de 3 dias': 'pase_prueba_3_dias' };
const TOMAS = { '8 am': '08:00', '8am': '08:00', '8:00': '08:00', '08:00': '08:00', '3 pm': '15:00', '3pm': '15:00', '15:00': '15:00', '7:30 pm': '19:30', '7:30pm': '19:30', '19:30': '19:30', '7.30 pm': '19:30' };
const texto = (x) => String(x ?? '').trim();
const num = (s) => { const t = texto(s).replace(/^S\/\s*/i, '').replace(',', '.'); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };

/** Busca a la persona del equipo por lo que se escribió en la hoja: su apodo (nombre o primer nombre), su cargo, o "administrador". Los nombres salen de los perfiles, no del código. Devuelve el perfil o null. */
export function buscarPersona(equipo, escrito) {
  const t = norm(escrito); if (!t) return null;
  const limpio = (p) => norm(String(p.full_name || '').replace(/\(demo\)/i, ''));
  return (equipo || []).find((p) => limpio(p) === t) || (equipo || []).find((p) => limpio(p).split(' ')[0] === t.split(' ')[0])
    || (equipo || []).find((p) => norm(p.cargo || '') === t) || ((t === 'admin' || t === 'administrador') ? (equipo || []).find((p) => p.role === 'admin') : null) || null;
}
const nombreToma = (hora) => ({ '08:00': '8 am', '15:00': '3 pm', '19:30': '7:30 pm' })[hora] || hora;

/**
 * Analiza un CSV de hoja en papel.
 * ctx: { hoy, papelDesde, equipo:[{id,full_name,cargo,role}], planes:[{id,nombre,...}], canales:[{id,nombre,activo}], miembros:[{id,celular,...}],
 *        existentes:{ prospectos:Set('c9|fecha'), sinConsultas:Set(fecha), pases:Set('c9|fecha'), conteos:Set('fecha|hora'), membresias:Set('memberId|fecha_inicio') }, tomas?:['08:00','15:00','19:30'] }
 * Devuelve { error?, filas:[registro listo], paraRevisar:[{fila,motivo,datos}], duplicados:[{fila,motivo}], totalFilas, sinConsultas }.
 */
export function analizarPapel(tipo, textoCsv, ctx) {
  const plantilla = PLANTILLAS_PAPEL[tipo];
  if (!plantilla) return { error: 'Elige qué vas a cargar.', filas: [], paraRevisar: [], duplicados: [], totalFilas: 0 };
  const { headers, rows } = parseCSV(textoCsv);
  const faltan = plantilla.obligatorias.filter((c) => !headers.includes(c));
  if (faltan.length) return { error: 'Faltan columnas: ' + faltan.join(', ') + '. Descarga la plantilla.', filas: [], paraRevisar: [], duplicados: [], totalFilas: 0 };
  const ex = ctx.existentes || {}, vistos = { consultasFecha: new Set(), prospectos: new Set(), sinConsultas: new Set(), pases: new Set(), conteos: new Set(), membresias: new Set() };
  const filas = [], paraRevisar = [], duplicados = [];
  const desde = ctx.papelDesde || '2026-01-01';
  const miembroPorCel = new Map((ctx.miembros || []).map((m) => [celular9(m.celular), m]).filter(([c]) => c));
  const dd = (iso) => iso.split('-').reverse().join('/');
  rows.forEach((r, i) => {
    const n = i + 2, rev = (motivo) => paraRevisar.push({ fila: n, motivo, datos: r }), dup = (motivo) => duplicados.push({ fila: n, motivo });
    const fecha = fechaImport(r.fecha);
    if (!fecha) return rev('La fecha del hecho no es válida (usa dd/mm/aaaa).');
    if (fecha < desde || fecha > ctx.hoy) return rev(`La fecha del hecho debe estar entre el ${dd(desde)} y hoy (${dd(ctx.hoy)}).`);
    let persona = null;
    if (r.atribuido_a !== undefined || tipo !== 'conteos') {
      persona = buscarPersona(ctx.equipo, r.atribuido_a);
      if (!persona) return rev(texto(r.atribuido_a) ? `No se encontró a "${texto(r.atribuido_a)}" en el equipo (escribe ${listaDeApodos(ctx.equipo) || "el apodo de la persona"}).` : 'Falta la columna atribuido_a: ¿quién lo hizo en papel?');
    }
    if (tipo === 'prospectos') {
      const solo = !texto(r.nombre) && !texto(r.celular) && !texto(r.que_pregunto) || esSi(r.sin_consultas);
      if (solo) {
        if (ex.sinConsultas?.has(fecha) || vistos.sinConsultas.has(fecha)) return dup('Ese día ya está anotado como "Hoy no hubo consultas".');
        if (ex.consultasFecha?.has(fecha) || vistos.consultasFecha.has(fecha)) return rev('Ese día ya tiene consultas anotadas: no puede ser también "Hoy no hubo consultas".');
        vistos.sinConsultas.add(fecha);
        return filas.push({ fila: n, fecha, nombre: 'Hoy no hubo consultas', sin_consultas: true, atribuido_a: persona.id, persona: persona.full_name });
      }
      if (!texto(r.nombre)) return rev('Falta el nombre.');
      if (ex.sinConsultas?.has(fecha) || vistos.sinConsultas.has(fecha)) return rev('Ese día está anotado como "Hoy no hubo consultas": no puede tener consultas.');
      const cel = celular9(r.celular);
      if (texto(r.celular) && !cel) return rev('El celular debe tener 9 dígitos.');
      const clave = cel ? `${cel}|${fecha}` : null;
      if (clave && (ex.prospectos?.has(clave) || vistos.prospectos.has(clave))) return dup(`Ya hay una consulta de ese celular en esa fecha${vistos.prospectos.has(clave) ? ' (repetida en el archivo)' : ''}.`);
      let canal = null;
      if (texto(r.como_llego)) { canal = (ctx.canales || []).find((c) => norm(c.nombre) === norm(r.como_llego)) || null; if (!canal) return rev(`No se encontró el canal "${texto(r.como_llego)}" (cómo llegó).`); }
      else canal = (ctx.canales || []).find((c) => c.nombre === SIN_DATO) || null;
      const vino = esSi(r.vino_al_negocio), fv = texto(r.fecha_visita) ? fechaImport(r.fecha_visita) : null;
      if (texto(r.fecha_visita) && !fv) return rev('La fecha de la visita no es válida.');
      let tv = null; if (vino) { tv = texto(r.tipo_visita) ? TIPOS_VISITA[norm(r.tipo_visita)] : 'visita_sin_clase'; if (!tv) return rev(`No entiendo el tipo de visita "${texto(r.tipo_visita)}" (visita sin clase, clase de prueba o pase de prueba de 3 días).`); }
      const se = esSi(r.se_inscribio); let plan = null;
      if (se && texto(r.plan)) { plan = (ctx.planes || []).find((p) => norm(p.nombre) === norm(r.plan) || norm(p.nombre).startsWith(norm(r.plan))); if (!plan) return rev(`No se encontró el plan "${texto(r.plan)}".`); }
      const prox = texto(r.proximo_contacto) ? fechaImport(r.proximo_contacto) : null;
      if (texto(r.proximo_contacto) && !prox) return rev('La fecha del próximo contacto no es válida.');
      if (clave) vistos.prospectos.add(clave);
      vistos.consultasFecha.add(fecha);
      return filas.push({ fila: n, fecha, nombre: texto(r.nombre), telefono: cel, canal_id: canal?.id || null, consulta: texto(r.que_pregunto) || null, vino_a_probar: vino, fecha_prueba: vino ? (fv || fecha) : null, tipo_visita: tv,
        se_inscribio: se, plan: plan ? plan.nombre : null, proximo_contacto: prox, consentimiento_seguimiento: esSi(r.consentimiento), atribuido_a: persona.id, persona: persona.full_name });
    }
    if (tipo === 'pases') {
      const cel = celular9(r.celular);
      if (!cel) return rev('El celular debe tener 9 dígitos.');
      if (!texto(r.nombre)) return rev('Falta el nombre.');
      const monto = texto(r.monto) === '' ? 10 : num(r.monto);
      if (Number.isNaN(monto) || monto < 0) return rev('El monto no es un número válido.');
      const medio = texto(r.medio_pago) ? norm(r.medio_pago) : 'efectivo';
      if (!MEDIOS.includes(medio)) return rev(`El medio de pago "${texto(r.medio_pago)}" no es válido (efectivo, yape, plin, tarjeta u otro).`);
      const clave = `${cel}|${fecha}`;
      if (ex.pases?.has(clave) || vistos.pases.has(clave)) return dup('Ya hay un pase de día de ese celular en esa fecha.');
      vistos.pases.add(clave);
      return filas.push({ fila: n, fecha, nombre: texto(r.nombre), telefono: cel, monto, medio_pago: medio, atribuido_a: persona.id, persona: persona.full_name });
    }
    if (tipo === 'inscripciones') {
      const cel = celular9(r.celular);
      if (!cel) return rev('El celular debe tener 9 dígitos.');
      if (!texto(r.nombres)) return rev('Faltan los nombres.');
      const plan = (ctx.planes || []).find((p) => norm(p.nombre) === norm(r.plan)) || (texto(r.plan) ? (ctx.planes || []).find((p) => norm(p.nombre).startsWith(norm(r.plan))) : null);
      if (!plan) return rev(texto(r.plan) ? `No se encontró el plan "${texto(r.plan)}".` : 'Falta el plan.');
      const t = norm(r.tipo || 'nueva'); const tipoM = t === 'renovacion' ? 'renovacion' : (t === 'nueva' || t === 'reingreso' || t === '') ? 'inscripcion_nueva' : null;
      if (!tipoM) return rev(`El tipo "${texto(r.tipo)}" no es válido (nueva, renovacion o reingreso).`);
      const montoPlan = texto(r.monto_plan) === '' ? Number(plan.precio) : num(r.monto_plan), matricula = texto(r.matricula) === '' ? (tipoM === 'inscripcion_nueva' ? Number(plan.matricula || 0) : 0) : num(r.matricula);
      if (Number.isNaN(montoPlan) || montoPlan < 0) return rev('El monto del plan no es un número válido.');
      if (Number.isNaN(matricula) || matricula < 0) return rev('La matrícula debe ser un número de 0 en adelante.');
      const medio = texto(r.medio_pago) ? norm(r.medio_pago) : 'efectivo';
      if (!MEDIOS.includes(medio)) return rev(`El medio de pago "${texto(r.medio_pago)}" no es válido.`);
      const ini = texto(r.fecha_inicio) ? fechaImport(r.fecha_inicio) : fecha;
      if (!ini) return rev('La fecha de inicio no es válida.');
      let fin = texto(r.fecha_fin) ? fechaImport(r.fecha_fin) : finDePlan(ini, plan);
      if (!fin) return rev('La fecha de fin no es válida y no se pudo calcular con el plan.');
      if (fin < ini) return rev('La fecha de fin es anterior a la de inicio.');
      const miembro = miembroPorCel.get(cel) || null;
      const clave = `${miembro ? miembro.id : 'nuevo-' + cel}|${ini}`;
      if (ex.membresias?.has(clave) || vistos.membresias.has(clave)) return dup('Ya hay una inscripción de esa persona con la misma fecha de inicio.');
      vistos.membresias.add(clave);
      const { apellidos } = texto(r.apellidos) ? { apellidos: texto(r.apellidos) } : partirNombre(r.nombres);
      return filas.push({ fila: n, fecha, nombres: texto(r.nombres), apellidos: texto(r.apellidos) || (miembro ? miembro.apellidos : apellidos), celular: cel, member_id: miembro ? miembro.id : null, plan_id: plan.id, offer_id: plan.offer_id || null, plan: plan.nombre,
        precio_plan: montoPlan, matricula_cobrada: matricula, monto_cobrado: Math.round((montoPlan + matricula) * 100) / 100, medio_pago: medio, fecha_inicio: ini, fecha_fin: fin, tipo: tipoM, tipo_texto: t === 'reingreso' ? 'reingreso' : t === 'renovacion' ? 'renovación' : 'nueva',
        atribuido_a: persona.id, persona: persona.full_name, socio_nuevo: !miembro });
    }
    // conteos
    const hora = TOMAS[norm(r.toma)] || null;
    if (!hora) return rev(`La toma "${texto(r.toma)}" no es válida (8 am, 3 pm o 7:30 pm).`);
    const tomas = ctx.tomas || ['08:00', '15:00', '19:30'];
    if (!tomas.includes(hora)) return rev(`La toma de las ${nombreToma(hora)} no está activa en Ajustes.`);
    const pers = num(r.personas);
    if (pers == null || Number.isNaN(pers) || pers < 0 || !Number.isInteger(pers)) return rev('Las personas deben ser un número entero de 0 en adelante.');
    const clave = `${fecha}|${hora}`;
    if (ex.conteos?.has(clave) || vistos.conteos.has(clave)) return dup(`Ya hay un conteo de ese día en la toma de las ${nombreToma(hora)}.`);
    vistos.conteos.add(clave);
    const quien = persona || (ctx.admin || null);
    if (!quien) return rev(`Falta quién contó: escribe atribuido_a (${listaDeApodos(ctx.equipo) || "el apodo de la persona"}).`);
    return filas.push({ fila: n, fecha, hora, personas: pers, instructor: texto(r.instructor_conto) || null, notas: texto(r.notas) || null, atribuido_a: quien.id, persona: quien.full_name });
  });
  return { filas, paraRevisar, duplicados, totalFilas: rows.length, sinConsultas: filas.filter((f) => f.sin_consultas).length };
}

/** Texto corto de lo que se va a cargar, para la vista previa y el historial. */
export const resumenPapel = (tipo, res) => ({ filas: res.filas.length, para_revisar: res.paraRevisar.length, duplicados: res.duplicados.length, tipo });
export const csvParaRevisar = (res) => '﻿' + ['fila,motivo', ...[...res.paraRevisar.map((e) => ({ fila: e.fila, motivo: 'Para revisar: ' + e.motivo })), ...res.duplicados.map((e) => ({ fila: e.fila, motivo: 'Duplicado: ' + e.motivo }))]
  .map((e) => `${e.fila},"${String(e.motivo).replace(/"/g, '""')}"`)].join('\r\n') + '\r\n';
export { dniValido };
