// Resaltar lo que un aviso señala (ronda 7, regla de oro 8: ningún botón de un aviso queda sin efecto visible).
// Baja hasta el elemento, lo marca con un contorno Y con un texto (no solo color), le da el foco y quita la marca a los 8 segundos o con el siguiente clic.
// Ronda 8: también acepta varios elementos (por ejemplo todo lo vencido de una pestaña): se marcan todos y el foco queda en el primero.
let quitar = null;
export function resaltarFoco(els, texto = '◀ Aquí') {
  const lista = (Array.isArray(els) ? els : [els]).filter(Boolean);
  if (!lista.length) return false;
  if (quitar) quitar();
  const marcas = lista.map((el) => {
    el.classList.add('fila-resaltada');
    const marca = document.createElement('span');
    marca.className = 'marca-volver'; marca.setAttribute('data-marca-foco', ''); marca.textContent = texto;
    const destino = el.matches('tr') ? (el.querySelector('td, th') || el) : el;
    destino.prepend(marca);
    return marca;
  });
  const el = lista[0];
  el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'center', behavior: 'auto' });
  const t = setTimeout(() => quitar && quitar(), 8000);
  const alClic = () => quitar && quitar();
  document.addEventListener('click', alClic, { once: true, capture: true });
  quitar = () => { clearTimeout(t); document.removeEventListener('click', alClic, true); lista.forEach((x) => x.classList.remove('fila-resaltada')); marcas.forEach((m) => m.remove()); quitar = null; };
  return true;
}
