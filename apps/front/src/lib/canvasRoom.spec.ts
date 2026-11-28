import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasRoom } from './canvasRoom';

describe('canvasRoom', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubCanvas = (width: number | null) => {
    const querySelector = vi.fn(() =>
      width === null ? null : { getBoundingClientRect: () => ({ width }) },
    );
    vi.stubGlobal('document', { querySelector });
    return querySelector;
  };

  it('es lo que le sobra al lienzo por encima de su mínimo', () => {
    const querySelector = stubCanvas(500);
    expect(canvasRoom(320)).toBe(180);
    expect(querySelector).toHaveBeenCalledWith('[data-rdlc-canvas-column]');
  });

  it('es negativo si el lienzo ya está por debajo', () => {
    stubCanvas(300);
    expect(canvasRoom(320)).toBe(-20);
  });

  it('sin lienzo no pone tope', () => {
    stubCanvas(null);
    expect(canvasRoom(320)).toBe(Number.POSITIVE_INFINITY);
  });
});
