/** Hueco que le sobra al lienzo por encima de su mínimo (px); sin lienzo, sin tope. */
export function canvasRoom(minPx: number): number {
  const canvas = document.querySelector('[data-rdlc-canvas-column]');
  if (!canvas) return Number.POSITIVE_INFINITY;
  return canvas.getBoundingClientRect().width - minPx;
}
