// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PANEL_LIMITS } from '@/lib/panelLayout';
import { renderUi } from '@/test/render';
import { PanelResizer, type PanelResizerProps } from './panel-resizer';

function setup(props: Partial<PanelResizerProps> = {}) {
  const onResize = vi.fn();
  const onReset = vi.fn();
  renderUi(
    <PanelResizer
      panel="hierarchy"
      edge="right"
      size={300}
      onResize={onResize}
      onReset={onReset}
      room={() => 1000}
      label="Width"
      {...props}
    />,
  );
  return { onResize, onReset, handle: screen.getByRole('separator', { name: 'Width' }) };
}

const pointer = (target: Element, type: string, clientX: number, clientY: number, button = 0) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
  });
  fireEvent(target, event);
};

describe('PanelResizer', () => {
  it('describe su posición como un window splitter', () => {
    const { handle } = setup();
    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle.getAttribute('aria-valuenow')).toBe('300');
    expect(handle.getAttribute('aria-valuemin')).toBe(String(PANEL_LIMITS.hierarchy.min));
    expect(handle.getAttribute('aria-valuemax')).toBe(String(PANEL_LIMITS.hierarchy.max));
    expect(handle.tabIndex).toBe(0);
  });

  it('en el borde superior es horizontal', () => {
    const { handle } = setup({ panel: 'problems', edge: 'top' });
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it.each<[PanelResizerProps['edge'], string, boolean, number]>([
    ['right', 'ArrowRight', false, 316],
    ['right', 'ArrowLeft', false, 284],
    ['right', 'ArrowRight', true, 364],
    ['left', 'ArrowLeft', false, 316],
    ['left', 'ArrowRight', false, 284],
    ['top', 'ArrowUp', false, 316],
    ['top', 'ArrowDown', false, 284],
  ])('borde %s, %s (Mayús: %s) → %i', (edge, key, shiftKey, expected) => {
    const { handle, onResize } = setup({ edge });
    fireEvent.keyDown(handle, { key, shiftKey });
    expect(onResize).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('Inicio y Fin van al mínimo y al máximo', () => {
    const { handle, onResize } = setup();
    fireEvent.keyDown(handle, { key: 'Home' });
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onResize.mock.calls).toEqual([
      [PANEL_LIMITS.hierarchy.min],
      [PANEL_LIMITS.hierarchy.max],
    ]);
  });

  it('no crece más que el hueco libre', () => {
    const { handle, onResize } = setup({ room: () => 20 });
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onResize).toHaveBeenCalledWith(320);
  });

  it.each(['ArrowUp', 'a'])('ignora %s en un asidero vertical', (key) => {
    const { handle, onResize } = setup();
    fireEvent.keyDown(handle, { key });
    expect(onResize).not.toHaveBeenCalled();
  });

  it('parte del tamaño medido si lo hay', () => {
    const { handle, onResize } = setup({ measure: () => 400 });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onResize).toHaveBeenCalledWith(416);
  });

  it('doble clic restaura', () => {
    const { handle, onReset } = setup();
    fireEvent.doubleClick(handle);
    expect(onReset).toHaveBeenCalledOnce();
  });

  describe('arrastre', () => {
    it('sigue al puntero y devuelve cursor y selección al soltar', () => {
      const { handle, onResize } = setup();
      pointer(handle, 'pointerdown', 100, 0);
      expect(document.body.style.userSelect).toBe('none');
      expect(document.body.style.cursor).toBe('col-resize');
      pointer(handle, 'pointermove', 150, 0);
      expect(onResize).toHaveBeenLastCalledWith(350);
      pointer(handle, 'pointerup', 150, 0);
      expect(document.body.style.userSelect).toBe('');
      expect(document.body.style.cursor).toBe('');
      pointer(handle, 'pointermove', 200, 0);
      expect(onResize).toHaveBeenCalledOnce();
    });

    it('en horizontal usa el eje vertical, creciendo hacia arriba', () => {
      const { handle, onResize } = setup({ panel: 'problems', edge: 'top' });
      pointer(handle, 'pointerdown', 0, 500);
      expect(document.body.style.cursor).toBe('row-resize');
      pointer(handle, 'pointermove', 0, 450);
      expect(onResize).toHaveBeenCalledWith(350);
      pointer(handle, 'pointercancel', 0, 450);
      expect(document.body.style.cursor).toBe('');
    });

    it('con el botón derecho no empieza', () => {
      const { handle, onResize } = setup();
      pointer(handle, 'pointerdown', 100, 0, 2);
      pointer(handle, 'pointermove', 150, 0);
      expect(onResize).not.toHaveBeenCalled();
    });
  });
});
