// Alertas del informe (5.5, 1.6, 4.2, 4.6, 2.1), calculadas SOLO con datos aprobados.
import { addDays, diffDays, weekStart, dateRange, fmtDay, fmtDate, inRange } from './dates.js';
import { semaforo, pct, estadoCupo, sum } from './calc.js';
import { configHoja, diasLlenos as diasLlenosHoja, evaluarDiasLlenos } from './hoja.js';
import { ventanaOla, olaDeFecha } from './olas.js';

/** Clave de la alerta para buscar su explicación en alert_defs. */
export function claveAlerta(a) {
  const pref = { decision_: 'decision_vencida', proveedor_: 'proveedor', ola_roja_: 'ola_roja', cupo_: 'cupo' };
  for (const p of Object.keys(pref)) if (a.id.startsWith(p)) return pref[p];
  return a.id;
}

const NIVEL = { rojo: 0, amarillo: 1, info: 2 };

export function sumKpi(kpis, from, to, campo, filtro) {
  return sum(kpis.filter((k) => inRange(k.fecha, from, to) && (!filtro || filtro(k))), (k) => k[campo]);
}
/** Detalle de los días de la hoja entre dos fechas: ver lib/hoja.js (la única definición de "día lleno"). */
export function diasLlenos(ctx, from, to) {
  return diasLlenosHoja(configHoja(ctx.params), from, to, { prospectos: ctx.prospects || [], conteos: ctx.headcount || [], pendProspectos: ctx.pendProspects || [], pendConteos: ctx.pendHeadcount || [], ...(ctx.fotosConteo ? { fotos: ctx.fotosConteo } : {}) });
}
const waveByName = (waves, texto) => waves.find((w) => w.nombre.toLowerCase().includes(texto));

export function computeAlerts(ctx) {
  const { today, params: P = {} } = ctx;
  const out = [];
  const add = (a) => out.push({ nivel: 'rojo', ...a });
  const umbral = { verde: P.umbral_verde_pct ?? 90, amarillo: P.umbral_amarillo_pct ?? 60 };
  const inicioPlan = P.fecha_inicio_plan || '2000-01-01';

  // --- Tareas vencidas
  const vencidas = (ctx.tasks || []).filter((t) => t.fecha_limite && t.fecha_limite < today && t.estado !== 'hecho');
  if (vencidas.length) {
    add({ id: 'tareas_vencidas', titulo: `${vencidas.length} tarea${vencidas.length > 1 ? 's' : ''} vencida${vencidas.length > 1 ? 's' : ''}`,
      detalle: vencidas.slice(0, 5).map((t) => `${t.codigo} ${t.titulo}`).join(' · ') + (vencidas.length > 5 ? ` · y ${vencidas.length - 5} más` : ''),
      fecha: vencidas.reduce((m, t) => (t.fecha_limite < m ? t.fecha_limite : m), today), accion: 'Reasigna, cierra o mueve la fecha desde Plan de trabajo.', ruta: '#/plan?filtro=vencidas' });
  }
  // --- Decisiones vencidas: se aplica la regla por defecto
  for (const d of ctx.decisions || []) {
    if (d.estado !== 'resuelta' && d.fecha_limite < today) {
      add({ id: 'decision_' + d.id, titulo: `Decisión vencida: ${d.titulo}`, detalle: `Se aplica la regla por defecto: ${d.regla_defecto || '(sin regla escrita)'}`,
        fecha: d.fecha_limite, accion: 'Registra la decisión del dueño o confirma que se aplicó la regla por defecto.', ruta: '#/puertas', regla: 'decision_vencida' });
    }
  }
  // --- Pedidos a proveedores pasados de fecha
  for (const s of ctx.suppliers || []) {
    if (s.estado === 'por_pedir' && s.pedir_antes_el && s.pedir_antes_el < today) {
      add({ id: 'proveedor_' + s.id, titulo: `Pedido pasado de fecha: ${s.necesidad}`, detalle: `Había que pedir antes del ${fmtDate(s.pedir_antes_el)}. Plan B: ${s.plan_b || '—'}`,
        fecha: s.pedir_antes_el, accion: 'Haz el pedido hoy o activa el plan B.', ruta: '#/proveedores' });
    }
  }
  // --- Hoja sin registros dos días seguidos (ni consultas, ni "sin consultas", ni tomas del conteo)
  if (addDays(today, -2) >= inicioPlan) {
    const d1 = addDays(today, -1), d2 = addDays(today, -2);
    const vacio = (d) => d.consultas === 0 && !d.sinConsultas && d.tomas.length === 0;
    const dd = diasLlenos(ctx, d2, d1);
    if (dd.length === 2 && dd.every(vacio)) {
      add({ id: 'hoja_vacia', titulo: 'La hoja lleva dos días sin registros aprobados', detalle: 'Sin datos el ' + fmtDay(d2) + ' ni el ' + fmtDay(d1) + '.', fecha: d1,
        accion: 'Pide que se llene la hoja y revisa la bandeja de pendientes: puede que haya registros sin aprobar.', ruta: '#/pendientes', regla: 'hoja_4_dias' });
    }
  }
  // --- Ola en rojo dos semanas seguidas (consultas contra meta por semana)
  for (const w of ctx.waves || []) {
    if (!w.meta_consultas_semana) continue;
    const semanas = [];
    for (let s = weekStart(w.fecha_inicio); s <= w.fecha_fin; s = addDays(s, 7)) if (addDays(s, 6) < today) semanas.push(s);
    if (semanas.length >= 2) {
      const ult = semanas.slice(-2);
      const rojos = ult.map((s) => semaforo(sumKpi(ctx.kpis, s, addDays(s, 6), 'consultas'), w.meta_consultas_semana, umbral) === 'rojo');
      if (rojos.every(Boolean)) {
        add({ id: 'ola_roja_' + w.id, titulo: `Ola "${w.nombre}" en rojo dos semanas seguidas`, detalle: `Consultas por debajo del ${umbral.amarillo}% de ${w.meta_consultas_semana} por semana (semanas del ${fmtDay(ult[0])} y ${fmtDay(ult[1])}).`,
          fecha: addDays(ult[1], 6), accion: 'Activa alianzas y anuncios (si hay presupuesto) y revisa el mensaje.', ruta: '#/kpis', regla: 'ola_roja_2sem' });
      }
    }
  }
  // --- Embudo bajo (ola vigente o la última con datos)
  const olaActual = olaDeFecha(ctx.waves || [], today) || (ctx.waves || []).filter((w) => w.fecha_inicio <= today).sort((a, b) => (a.fecha_fin < b.fecha_fin ? 1 : -1))[0];   // ronda 11: una fecha cuenta en UNA sola ola
  if (olaActual) {
    const c = sumKpi(ctx.kpis, ventanaOla(ctx.waves || [], olaActual).desde, olaActual.fecha_fin, 'consultas');
    const v = sumKpi(ctx.kpis, ventanaOla(ctx.waves || [], olaActual).desde, olaActual.fecha_fin, 'visitas');
    const i = sumKpi(ctx.kpis, ventanaOla(ctx.waves || [], olaActual).desde, olaActual.fecha_fin, 'inscripciones');
    const minCV = P.embudo_cv_min ?? 25, minVI = P.embudo_vi_min ?? 30;
    if (c >= 10 && (v / c) * 100 < minCV) {
      add({ id: 'embudo_cv', nivel: 'amarillo', titulo: `Solo ${((v / c) * 100).toFixed(0)}% de las consultas llega a visita (mínimo ${minCV}%)`, detalle: `Ola "${olaActual.nombre}": ${v} visitas de ${c} consultas.`,
        fecha: today, accion: 'Revisa el tiempo de respuesta y la forma de agendar la visita.', ruta: '#/kpis', regla: 'cons_visita_25' });
    }
    if (v >= 5 && (i / v) * 100 < minVI) {
      add({ id: 'embudo_vi', nivel: 'amarillo', titulo: `Solo ${((i / v) * 100).toFixed(0)}% de las visitas se inscribe (mínimo ${minVI}%)`, detalle: `Ola "${olaActual.nombre}": ${i} inscripciones de ${v} visitas.`,
        fecha: today, accion: 'Revisa el guión de visita, la oferta y las formas de pago.', ruta: '#/kpis', regla: 'visita_insc_30' });
    }
  }
  // --- Conteo de la hora pico sobre el aforo seguro
  const hp = P.hora_pico || '19:30';
  const conteosPico = (ctx.headcount || []).filter((h) => h.hora === hp && h.fecha <= today).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  if (P.aforo_seguro == null || P.aforo_seguro === '') {
    if (conteosPico.length) add({ id: 'aforo_falta', nivel: 'info', titulo: 'Falta definir el aforo seguro de la hora pico', detalle: 'Ya hay conteos; sin aforo no se puede avisar si el pico se pasa.', fecha: today, accion: 'Pídele al dueño el aforo seguro y cárgalo en Ajustes.', ruta: '#/ajustes' });
  } else if (conteosPico.length && Number(conteosPico[0].personas) > Number(P.aforo_seguro)) {
    add({ id: 'pico_aforo', titulo: `Conteo de la hora pico sobre el aforo (${conteosPico[0].personas} > ${P.aforo_seguro})`, detalle: `Último conteo: ${fmtDate(conteosPico[0].fecha)}. Regla: cupo por clase de combate y se promociona solo el valle.`,
      fecha: conteosPico[0].fecha, accion: 'Pon cupo a las clases de combate y empuja las franjas valle.', ruta: '#/horario', regla: 'pico_aforo' });
  }
  // --- Costo por consulta de anuncios sobre el máximo durante N días seguidos
  const maxCosto = Number(P.costo_consulta_max ?? 7), diasN = Number(P.costo_consulta_dias ?? 3);
  const canalAnuncios = (ctx.channels || []).find((c) => c.nombre.toLowerCase().startsWith('anuncios'));
  if (canalAnuncios) {
    const dias = dateRange(addDays(today, -(diasN - 1)), today);
    const costos = dias.map((d) => {
      const gasto = sum((ctx.social || ctx.kpis).filter((k) => k.fecha === d), (k) => k.gasto_anuncios), cons = (ctx.prospects || []).filter((p) => p.fecha === d && p.canal_id === canalAnuncios.id).length;
      if (gasto <= 0) return null;
      return cons > 0 ? gasto / cons : Infinity;
    });
    if (costos.every((c) => c != null && c > maxCosto)) {
      add({ id: 'costo_consulta', titulo: `El costo por consulta pasa de S/${maxCosto} hace ${diasN} días`, detalle: `Costo los últimos ${diasN} días: ${costos.map((c) => (c === Infinity ? 'sin consultas' : 'S/' + c.toFixed(2))).join(', ')}.`,
        fecha: today, accion: 'Cambia el anuncio o páusalo.', ruta: '#/kpis', regla: 'costo_consulta' });
    }
  }
  // --- Cupos
  const aviso = Number(P.cupo_aviso_pct ?? 80);
  for (const c of ctx.cupos || []) {
    if (c.cupo == null) continue;
    const e = estadoCupo(c.cupo, c.vendidos, aviso);
    if (e.tipo === 'agotado') add({ id: 'cupo_' + c.plan_id, titulo: `Cupos agotados: ${c.plan}`, detalle: `${c.vendidos} de ${c.cupo} vendidos. Cierra la oferta y no la extiendas.`, fecha: today, accion: 'Avisa que se cerró; cumple lo anunciado.', ruta: '#/cupos' });
    else if (e.tipo === 'por_agotarse') add({ id: 'cupo_' + c.plan_id, nivel: 'amarillo', titulo: `Cupos por agotarse: ${c.plan}`, detalle: `Quedan ${e.quedan} de ${c.cupo}.`, fecha: today, accion: 'Anuncia los cupos que quedan (reales).', ruta: '#/cupos' });
  }
  // --- Socios: renovaciones por vencer esta semana y vencidos sin contactar
  if (ctx.filasSocios) {
    const finSemana = addDays(weekStart(today), 6);
    const nom = (r) => r.socio.nombres + ' ' + r.socio.apellidos;
    const porVencer = ctx.filasSocios.filter((r) => r.est.clave === 'por_vencer' && r.est.fin >= today && r.est.fin <= finSemana);
    if (porVencer.length) add({ id: 'renovaciones_semana', nivel: 'amarillo', titulo: porVencer.length + (porVencer.length > 1 ? ' renovaciones' : ' renovación') + ' por vencer esta semana', detalle: porVencer.slice(0, 5).map((r) => nom(r) + ' (' + fmtDay(r.est.fin) + ')').join(' · ') + (porVencer.length > 5 ? ' · y ' + (porVencer.length - 5) + ' más' : ''),
      fecha: today, accion: 'Ofrece la renovación por WhatsApp desde Socios, lista "Por vencer".', ruta: '#/socios?filtro=por_vencer' });
    const sinContactar = ctx.filasSocios.filter((r) => r.est.clave === 'vencido' && !r.ultimoContacto && r.socio.situacion !== 'baja');
    if (sinContactar.length) add({ id: 'vencidos_sin_contactar', nivel: 'amarillo', titulo: sinContactar.length + (sinContactar.length > 1 ? ' socios vencidos' : ' socio vencido') + ' sin contactar', detalle: sinContactar.slice(0, 5).map(nom).join(' · '),
      fecha: today, accion: 'Escríbeles un aviso de reactivación desde Socios, filtro "Vencidos".', ruta: '#/socios?filtro=vencidos' });
  }
  // --- Pendientes por revisar
  if (ctx.pendientes > 0) add({ id: 'pendientes', nivel: 'info', titulo: `${ctx.pendientes} registro${ctx.pendientes > 1 ? 's' : ''} pendiente${ctx.pendientes > 1 ? 's' : ''} de revisión`, detalle: 'Los gráficos y alertas solo cuentan lo aprobado.', fecha: today, accion: 'Revisa la bandeja.', ruta: '#/pendientes' });
  return out.sort((a, b) => NIVEL[a.nivel] - NIVEL[b.nivel]);
}
