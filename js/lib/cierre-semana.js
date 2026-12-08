// Cierre de semana de los seis indicadores (ronda 5, punto 11; informe 1.3 y 2.1-04). Funciones puras.
// Cada domingo el admin cierra la hoja de los seis indicadores: consultas nuevas, visitas o pruebas, inscripciones nuevas, reactivaciones, referidos que llegan y videos publicados.
// Los calcula la herramienta con lo APROBADO y no importado, frente a la meta de la ola vigente ("sin meta" si no hay). El botón se activa desde el domingo SIN IMPORTAR LA HORA y
// SIEMPRE se puede cerrar: haya o no ítems hechos, documentados o con meta cumplida. Si faltó algo, la hoja queda "Incompleta" con la lista de faltantes. Nada bloquea el cierre.
import { addDays, weekStart, inRange, fmtDay, fmtDate, dateRange } from './dates.js';
import { semaforo, pct } from './calc.js';
import { metaVideosSemana } from './parametros-negocio.js';
import { semaforoVideos } from './calc.js';
import { estadoConteoDia } from './conteo.js';
import { detalleDia } from './hoja.js';
import { metaSemanalConsultas } from './metrics.js';

export const INDICADORES_SEMANA = [
  ['consultas', 'Consultas nuevas'], ['visitas', 'Visitas o pruebas'], ['inscripciones', 'Inscripciones nuevas'],
  ['reactivaciones', 'Reactivaciones (ex socios que vuelven)'], ['referidos', 'Referidos que llegan'], ['videos', 'Videos publicados'],
];
// La meta de videos por semana (informe 1.3: 3 a 4; verde con la meta o más) es el parámetro meta_videos_semana (ver parametros-negocio.js).

/** ¿Se puede cerrar esa semana? Desde el domingo (el último día de la semana), a cualquier hora y también después. */
export const puedeCerrarSemana = (hoy, semana) => hoy >= addDays(semana, 6);
export const domingoDe = (semana) => addDays(semana, 6);

/** Meta semanal de un indicador (o null si no hay: "sin meta"). metasEquipo: filas de team_weekly_goals; waves; params (Ajustes). */
export function metaDeIndicador(clave, semana, { waves = [], metasEquipo = [], params = {} }) {
  const delPlan = (metrica) => { const f = metasEquipo.find((x) => x.metrica === metrica && x.semana_inicio === semana); return f ? Number(f.valor) : null; };
  if (clave === 'consultas') return delPlan('consultas') ?? metaSemanalConsultas(waves, semana) ?? null;
  if (clave === 'visitas') return delPlan('visitas');
  if (clave === 'inscripciones') return delPlan('cierres');
  if (clave === 'reactivaciones') return params.meta_reactivaciones != null ? Number(params.meta_reactivaciones) : null;
  if (clave === 'referidos') return params.meta_referidos != null ? Number(params.meta_referidos) : null;
  if (clave === 'videos') return metaVideosSemana(params);
  return null;
}

/**
 * Los seis indicadores de una semana. K: filas unificadas por día (registro del día + lo calculado desde socios, solo aprobado y no importado).
 * videos: lo que anota el admin al cerrar (si es null se usa lo de "Datos de la red social y anuncios" de esa semana).
 * Devuelve [{ clave, nombre, valor, meta, pct, semaforo (o null si no hay meta), sinMeta }].
 */
export function indicadoresDeSemana({ K, semana, waves, metasEquipo, params, videos = null, umbral = { verde: 90, amarillo: 60 } }) {
  const rows = K.filter((k) => inRange(k.fecha, semana, addDays(semana, 6)));
  const suma = (c) => rows.reduce((a, k) => a + Number(k[c] || 0), 0);
  return INDICADORES_SEMANA.map(([clave, nombre]) => {
    const valor = clave === 'videos' ? (videos != null ? Number(videos) : suma('videos')) : suma(clave);
    const meta = metaDeIndicador(clave, semana, { waves, metasEquipo, params });
    const sem = meta == null ? null : clave === 'videos' ? semaforoVideos(valor) : semaforo(valor, meta, umbral);
    return { clave, nombre, valor, meta, pct: meta ? pct(valor, meta) : null, semaforo: sem, sinMeta: meta == null };
  });
}

/**
 * Lo que faltó al cerrar (la lista de la hoja "Incompleta"). Devuelve un arreglo de textos; vacío = nada faltó.
 * datos: { cfg (configHoja), prospectos, conteos, fotos (aprobados), pendientes (filas pendientes de aprobar con fecha creada: [{ _t, fecha }]), videosAnotados, tareas, entregables, semana, hoy }
 */
export function faltantesDeSemana({ semana, hoy, cfg, prospectos = [], conteos = [], fotos = [], pendientes = [], videosAnotados = null, tareas = [], entregables = [] }) {
  const fin = addDays(semana, 6), out = [];
  const dias = dateRange(semana, fin).filter((d) => d <= hoy && d >= (cfg.iniSeg || semana));
  const sinLlenar = dias.filter((d) => { const x = detalleDia(cfg, d, { prospectos: prospectos.filter((p) => p.estado === 'aprobado'), conteos }); return x.exigeSeguimiento && !(x.consultas > 0 || x.sinConsultas); });
  if (sinLlenar.length) out.push(`Días sin llenar el seguimiento de prospectos (${sinLlenar.length}): ${sinLlenar.map(fmtDay).join(', ')}`);
  const sinCargar = [], sinFoto = [];
  for (const d of dias) { const e = estadoConteoDia(cfg, d, { conteos, fotos }); if (!e.exige) continue; if (e.faltan.length) sinCargar.push(d); else if (!e.foto) sinFoto.push(d); }
  if (sinCargar.length) out.push(`Conteos por hora sin cargar (${sinCargar.length} día${sinCargar.length > 1 ? 's' : ''}): ${sinCargar.map(fmtDay).join(', ')}`);
  if (sinFoto.length) out.push(`Conteos sin la foto de la hoja (${sinFoto.length} día${sinFoto.length > 1 ? 's' : ''}): ${sinFoto.map(fmtDay).join(', ')}`);
  if (videosAnotados == null || videosAnotados === '') out.push('Videos publicados sin anotar');
  const pend = pendientes.filter((p) => p.fecha && inRange(p.fecha, semana, fin));
  if (pend.length) out.push(`Registros pendientes de aprobar de la semana: ${pend.length}`);
  const tp = tareas.filter((t) => t.fecha_limite && inRange(t.fecha_limite, semana, fin) && t.estado !== 'hecho' && t.calculo !== 'cierre_semana');
  if (tp.length) out.push(`Tareas de la semana sin terminar (${tp.length}): ${tp.slice(0, 3).map((t) => t.titulo).join('; ')}${tp.length > 3 ? '…' : ''}`);
  const ep = entregables.filter((d) => d.fecha_limite && inRange(d.fecha_limite, semana, fin) && d.estado !== 'hecho' && !/^Hoja de seis indicadores/.test(d.nombre));
  if (ep.length) out.push(`Entregables de la semana sin terminar (${ep.length}): ${ep.slice(0, 3).map((d) => d.nombre).join('; ')}${ep.length > 3 ? '…' : ''}`);
  return out;
}

/**
 * Advertencia persistente: desde el domingo aparece "Hoy debes cerrar la semana" y NO se apaga hasta cerrarla. Si pasa el domingo sin cerrar queda como VENCIDA y sigue visible.
 * domingos: fechas de cierre de semana (domingos del plan); cierres: filas de week_closings. Devuelve null si no hay nada pendiente, o
 * { semana, domingo, vencida, texto } de la semana sin cerrar más antigua.
 */
export function advertenciaCierre({ hoy, domingos, cierres }) {
  const cerradas = new Set((cierres || []).filter((c) => c.estado === 'cerrada').map((c) => c.semana_inicio));
  const pendiente = domingos.filter((d) => d <= hoy && !cerradas.has(addDays(d, -6))).sort()[0];
  if (!pendiente) return null;
  const vencida = pendiente < hoy;
  return { semana: addDays(pendiente, -6), domingo: pendiente, vencida, texto: vencida ? `⚠ La semana que terminó el ${fmtDate(pendiente)} sigue sin cerrar (vencida)` : 'Hoy debes cerrar la semana' };
}
/** Semanas que ya se pueden cerrar (su domingo ya llegó) y todavía no están cerradas, de la más antigua a la más reciente. */
export const semanasPorCerrar = ({ hoy, domingos, cierres }) => {
  const cerradas = new Set((cierres || []).filter((c) => c.estado === 'cerrada').map((c) => c.semana_inicio));
  return domingos.filter((d) => d <= hoy).map((d) => addDays(d, -6)).filter((w) => !cerradas.has(w)).sort();
};
export const peorSemaforo = (inds) => { const orden = { rojo: 0, amarillo: 1, verde: 2 }; const xs = inds.filter((i) => i.semaforo).map((i) => i.semaforo); return xs.length ? xs.sort((a, b) => orden[a] - orden[b])[0] : null; };
export { weekStart };
