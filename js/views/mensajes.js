// Biblioteca de mensajes y materiales (Anexos A a E): editables, con botón Copiar. Los [corchetes] van resaltados.
import { h, withBrackets, copyText } from '../ui/dom.js';
import { pageHeader, card, tabs, emptyState } from '../ui/table.js';
import { openForm } from '../ui/form.js';
import { confirmDialog, toast, friendlyError } from '../ui/modal.js';
import { loadTables } from '../data/index.js';
import { byId, opt } from './_common.js';
import { resolverWhatsapp, enlaceNegocio, numeroVisible, numeroConfirmado } from '../lib/whatsapp.js';
import { canalDisponible } from '../lib/canales.js';
import { numeroVisible as numerosDeOferta, etiquetaOferta } from '../lib/ofertas.js';

const CATS = [['whatsapp', 'Mensajes de WhatsApp'], ['objecion', 'Objeciones'], ['anuncio', 'Anuncios'], ['volante', 'Volantes y tarjeta'], ['guion', 'Guiones de la red social y Live'], ['plantilla', 'Plantillas de seguimiento'], ['enlaces', 'Enlaces de WhatsApp']];
const ETAPAS = { consulta: 'Consulta', reactivacion: 'Reactivación', renovacion: 'Renovación', seguimiento: 'Seguimiento', referido: 'Referido', black_friday: 'Campaña destacada', diciembre: 'Campaña 2', adulto_mayor: 'Segmento especial', navidad: 'Campaña 3', enero: 'Campaña 4', objeciones: 'Objeciones', red_social: 'red social', general: 'General' };

export default async function mensajes(app, q) {
  const admin = app.isAdmin();
  const D = await loadTables(app.db, { messages: { order: ['orden'] }, offers: { order: ['orden'] }, channels: { order: ['orden'] } });
  const tab = CATS.some(([k]) => k === q.tab) ? q.tab : 'whatsapp';
  const etapa = q.etapa || '', oferta = q.oferta || '';
  const go = (patch) => { const p = new URLSearchParams({ tab, etapa, oferta, ...patch }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); location.hash = '#/mensajes?' + p; };
  const O = byId(D.offers), NV = numerosDeOferta(D.offers);   // ronda 14: la misma numeración que Ofertas y precios (el número interno guardado ya no se muestra)
  const etqOferta = (o) => etiquetaOferta(D.offers, o);
  const fields = [
    { name: 'categoria', label: 'Tipo', type: 'select', required: true, options: CATS.filter(([k]) => k !== 'enlaces').map(([value, label]) => ({ value, label })) }, { name: 'codigo', label: 'Código', type: 'text', maxlength: 10, help: 'Ejemplo: A16' },
    { name: 'titulo', label: 'Título', type: 'text', required: true, full: true, maxlength: 200 },
    { name: 'etapa', label: 'Etapa', type: 'select', required: true, default: 'general', options: Object.entries(ETAPAS).map(([value, label]) => ({ value, label })) }, { name: 'offer_id', label: 'Oferta (opcional)', type: 'select', options: D.offers.map((o) => ({ value: o.id, label: etqOferta(o) })) },
    { name: 'cuerpo', label: 'Texto', type: 'textarea', required: true, rows: 7, full: true, help: 'Los datos que cambian van entre [corchetes], por ejemplo [nombre]. El número de WhatsApp se escribe {{whatsapp}}: se reemplaza solo con el de Ajustes.' }, { name: 'staff_visible', label: 'Visible para el equipo', type: 'checkbox', default: true },
  ];
  const editar = (m, dup) => openForm({ title: dup ? 'Duplicar mensaje' : m ? 'Editar mensaje' : 'Agregar mensaje', fields, values: m ? (dup ? { ...m, codigo: null } : m) : { categoria: tab === 'enlaces' ? 'whatsapp' : tab, staff_visible: true },
    onSubmit: async (v) => { if (m && !dup) await app.db.update('messages', m.id, v); else await app.db.insert('messages', { ...v, orden: D.messages.length + 1 }); toast('Guardado ✔'); app.route(); }, size: 'lg' });
  const borrar = async (m) => { if (!(await confirmDialog({ title: 'Borrar mensaje', message: `¿Borrar "${m.titulo}"?`, danger: true, confirmLabel: 'Sí, borrar' }))) return; try { await app.db.remove('messages', m.id); toast('Borrado.'); app.route(); } catch (e) { toast(friendlyError(e), 'error'); } };
  const copiar = async (txt) => { const ok = await copyText(txt); toast(ok ? 'Copiado. Reemplaza los [corchetes] antes de enviar.' : 'No se pudo copiar. Selecciona el texto y cópialo a mano.', ok ? 'ok' : 'error'); };

  let cuerpo;
  if (tab === 'enlaces') {
    cuerpo = card('Enlaces de WhatsApp con texto prellenado', h('p', { class: 'muted' }, `Cada material lleva su propio texto, así sabes de dónde llegó cada consulta. Número: ${numeroVisible(app.params)}.`),
      h('div', { class: 'alert-list' }, D.channels.filter((c) => c.texto_prellenado && canalDisponible(c, app.hoy())).map((c) => { const url = enlaceNegocio(app.params, c.texto_prellenado) + (numeroConfirmado(app.params) ? '' : ''); return h('div', { class: 'alert alert-info' }, h('div', {}, h('h3', {}, c.nombre), h('p', {}, '"' + c.texto_prellenado + '"'), h('p', { class: 'muted', style: { wordBreak: 'break-all' } }, url, !numeroConfirmado(app.params) && h('strong', { class: 'trend-down' }, ' (provisional)')), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => copiar(url) }, 'Copiar enlace'))); })));
  } else {
    const lista = D.messages.filter((m) => m.categoria === tab && (!etapa || m.etapa === etapa) && (!oferta || m.offer_id === oferta));
    const etapasDe = [...new Set(D.messages.filter((m) => m.categoria === tab).map((m) => m.etapa))];
    cuerpo = h('div', {}, h('div', { class: 'filters' },
      h('div', { class: 'field' }, h('label', { for: 'me' }, 'Etapa'), h('select', { id: 'me', onchange: (e) => go({ etapa: e.target.value }) }, [['', 'Todas'], ...etapasDe.map((k) => [k, ETAPAS[k] || k])].map(([v, l]) => h('option', { value: v, selected: v === etapa }, l)))),
      h('div', { class: 'field' }, h('label', { for: 'mo' }, 'Oferta'), h('select', { id: 'mo', onchange: (e) => go({ oferta: e.target.value }) }, [['', 'Todas'], ...D.offers.map((o) => [o.id, etqOferta(o)])].map(([v, l]) => h('option', { value: v, selected: v === oferta }, l))))),
      lista.length ? lista.map((m) => card(null, h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, m.codigo ? `${m.codigo}. ` : '', m.titulo), h('div', {}, h('span', { class: 'chip' }, ETAPAS[m.etapa] || m.etapa), m.offer_id && O.get(m.offer_id) && h('span', { class: 'chip', 'data-oferta': O.get(m.offer_id).nombre, title: etqOferta(O.get(m.offer_id)) }, NV.get(m.offer_id) ? 'Oferta ' + NV.get(m.offer_id) : 'Oferta archivada'))),
        h('div', { class: 'page-actions' }, h('button', { type: 'button', class: 'btn btn-primary btn-sm', 'data-copiar': m.codigo, onclick: () => copiar(resolverWhatsapp(m.cuerpo, app.params)) }, 'Copiar'), admin && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editar(m) }, 'Editar'), admin && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => editar(m, true) }, 'Duplicar'), admin && h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: () => borrar(m) }, 'Borrar'))),
        h('div', { class: 'msg-body' }, withBrackets(resolverWhatsapp(m.cuerpo, app.params))))) : emptyState({ title: 'No hay textos con este filtro', text: 'Cambia la etapa o la oferta, o agrega un texto nuevo.', example: 'A1. Respuesta a quien consulta' }));
  }
  return h('div', {}, pageHeader('Mensajes y materiales', { actions: [admin && h('a', { class: 'btn', id: 'btn-cambiar-numero', href: '#/ajustes?tab=parametros&grupo=Contacto' }, 'Cambiar número'), admin && tab !== 'enlaces' && h('button', { type: 'button', class: 'btn btn-primary', onclick: () => editar(null) }, '+ Agregar texto')],
    help: 'Textos listos para copiar y pegar en WhatsApp. El número del negocio sale solo de Ajustes (mientras no esté confirmado dice "(provisional)"). Escribe siempre el nombre de la persona y reemplaza lo que está entre [corchetes] (resaltado en amarillo). Reglas: un solo mensaje por persona y por día, nunca a números fríos, y sin precios en el primer mensaje.' }),
    admin && !numeroConfirmado(app.params) ? h('div', { class: 'alert alert-amarillo', role: 'alert', id: 'aviso-numero' }, h('div', { class: 'alert-ico', 'aria-hidden': 'true' }, '▲'), h('div', {}, h('h3', {}, 'No imprimir todavía'), h('p', {}, 'El número de WhatsApp (', numeroVisible(app.params), ') es provisional: el dueño aún no lo confirmó. No imprimas volantes, carteles ni anuncios hasta confirmarlo en Ajustes.'), h('a', { class: 'btn btn-sm', href: '#/ajustes?tab=parametros&grupo=Contacto' }, 'Ir a Ajustes'))) : null,
    tabs(CATS, tab, (t) => go({ tab: t, etapa: '', oferta: '' })), cuerpo);
}
