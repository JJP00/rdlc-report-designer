// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { TabStrip, type TabStripItem, type TabStripProps } from './TabStrip';

const tabs: TabStripItem[] = [
  { sessionId: 'a', path: 'C:\\r\\A.rdlc', dirty: false, conflict: null },
  { sessionId: 'b', path: 'C:\\r\\B.rdlc', dirty: true, conflict: null },
  { sessionId: 'c', path: 'C:\\r\\C.rdlc', dirty: false, conflict: 'changed' },
];

function setup(overrides: Partial<TabStripProps> = {}) {
  const props: TabStripProps = {
    tabs,
    activeSessionId: 'b',
    onActivate: vi.fn(),
    onMove: vi.fn(),
    onClose: vi.fn(),
    onCloseMany: vi.fn(),
    ...overrides,
  };
  return { props, ...renderUi(<TabStrip {...props} />) };
}

const tabAt = (index: number) => screen.getAllByRole('tab')[index]!;
const boxOf = (index: number) => tabAt(index).parentElement!;
const closeButtons = () => screen.getAllByTestId('tab-close');

describe('TabStrip', () => {
  it('solo la activa está seleccionada y entra en el tabulador', () => {
    setup();
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    expect(tabAt(1).getAttribute('aria-controls')).toBe('panel-b');
    expect(tabAt(0).hasAttribute('aria-controls')).toBe(false);
  });

  it('publica ruta, cambios y conflicto', () => {
    setup();
    expect(tabAt(1).dataset).toMatchObject({
      sessionId: 'b',
      path: tabs[1]!.path,
      dirty: 'true',
      conflict: 'false',
    });
    expect(tabAt(1).textContent).toBe('B.rdlc *');
    expect(tabAt(2).dataset.conflict).toBe('true');
    expect(within(tabAt(2)).getByRole('img').getAttribute('aria-label')).toBe(
      t('app.tabs.stateConflict'),
    );
  });

  it('el botón de cerrar es hermano de la pestaña, no su descendiente', () => {
    setup();
    for (const [index, button] of closeButtons().entries()) {
      expect(tabAt(index).contains(button)).toBe(false);
      expect(button.parentElement).toBe(boxOf(index));
    }
  });

  it('cerrar no activa la pestaña', async () => {
    const { user, props } = setup();
    await user.click(closeButtons()[0]!);
    expect(props.onClose).toHaveBeenCalledExactlyOnceWith('a');
    expect(props.onActivate).not.toHaveBeenCalled();
  });

  it('un clic activa', async () => {
    const { user, props } = setup();
    await user.click(tabAt(2));
    expect(props.onActivate).toHaveBeenCalledExactlyOnceWith('c');
  });

  it.each(['Enter', ' '])('la tecla «%s» activa la enfocada', (key) => {
    const { props } = setup();
    fireEvent.keyDown(tabAt(0), { key });
    expect(props.onActivate).toHaveBeenCalledExactlyOnceWith('a');
  });

  it.each([
    ['ArrowRight', 'c'],
    ['ArrowLeft', 'a'],
    ['Home', 'a'],
    ['End', 'c'],
  ])('%s mueve el foco y activa', (key, expected) => {
    const { props } = setup();
    fireEvent.keyDown(tabAt(1), { key });
    expect(props.onActivate).toHaveBeenCalledExactlyOnceWith(expected);
    expect((document.activeElement as HTMLElement).dataset.sessionId).toBe(expected);
  });

  it.each<[string, KeyboardEventInit]>([
    ['una tecla ajena', { key: 'a' }],
    ['Ctrl+flecha', { key: 'ArrowRight', ctrlKey: true }],
    ['Meta+flecha', { key: 'ArrowRight', metaKey: true }],
    ['Alt+Fin', { key: 'End', altKey: true }],
  ])('ignora %s', (_, init) => {
    const { props } = setup();
    fireEvent.keyDown(tabAt(1), init);
    expect(props.onActivate).not.toHaveBeenCalled();
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it.each([
    ['ArrowRight', 2],
    ['ArrowLeft', 0],
  ])('Alt+%s reordena y lo anuncia', (key, target) => {
    const { props, container } = setup();
    fireEvent.keyDown(tabAt(1), { key, altKey: true });
    expect(props.onMove).toHaveBeenCalledExactlyOnceWith('b', target);
    expect(props.onActivate).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-live]')!.textContent).toContain('B.rdlc');
  });

  it('repite el anuncio aunque el texto no cambie', () => {
    const { container } = setup();
    const live = () => container.querySelector('[aria-live]')!.textContent!;
    fireEvent.keyDown(tabAt(1), { key: 'ArrowRight', altKey: true });
    const first = live();
    fireEvent.keyDown(tabAt(1), { key: 'ArrowRight', altKey: true });
    expect(live()).toBe(`${first}\u200B`);
  });

  describe('arrastre', () => {
    const transfer = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' });
    /** Cada caja mide 100 px: la mitad está en 50. */
    const stubRects = () => {
      for (const index of [0, 1, 2]) {
        boxOf(index).getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
      }
    };
    const dragOver = (index: number, clientX: number, dataTransfer: object) => {
      const event = new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      fireEvent(boxOf(index), event);
      return event;
    };

    it('marca la ranura, reordena al soltar y limpia las marcas', () => {
      const { props, container } = setup();
      stubRects();
      const dataTransfer = transfer();
      fireEvent.dragStart(boxOf(0), { dataTransfer });
      expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'a');
      expect(tabAt(0).dataset.dragging).toBe('true');

      expect(dragOver(2, 80, dataTransfer).defaultPrevented).toBe(true);
      expect(tabAt(2).dataset.drop).toBe('after');

      fireEvent.drop(boxOf(2), { dataTransfer });
      expect(props.onMove).toHaveBeenCalledExactlyOnceWith('a', 2);
      expect(container.querySelector('[aria-live]')!.textContent).toContain('A.rdlc');
      expect(tabAt(0).dataset.dragging).toBe('false');
      expect(tabAt(2).dataset.drop).toBeUndefined();
    });

    it('la mitad izquierda marca la ranura anterior', () => {
      setup();
      stubRects();
      const dataTransfer = transfer();
      fireEvent.dragStart(boxOf(0), { dataTransfer });
      dragOver(2, 20, dataTransfer);
      expect(tabAt(2).dataset.drop).toBe('before');
    });

    it('no marca las ranuras que dejarían la pestaña donde está', () => {
      setup();
      stubRects();
      const dataTransfer = transfer();
      fireEvent.dragStart(boxOf(1), { dataTransfer });
      dragOver(1, 20, dataTransfer);
      expect(tabAt(1).dataset.drop).toBeUndefined();
      dragOver(2, 20, dataTransfer);
      expect(tabAt(2).dataset.drop).toBeUndefined();
    });

    it('un arrastre ajeno (sin pestaña en vuelo) no se acepta', () => {
      const { props } = setup();
      stubRects();
      expect(dragOver(1, 20, transfer()).defaultPrevented).toBe(false);
      fireEvent.drop(boxOf(1), { dataTransfer: transfer() });
      expect(props.onMove).not.toHaveBeenCalled();
    });

    it('al terminar sin soltar no reordena', () => {
      const { props } = setup();
      stubRects();
      const dataTransfer = transfer();
      fireEvent.dragStart(boxOf(0), { dataTransfer });
      fireEvent.dragEnd(boxOf(0));
      expect(tabAt(0).dataset.dragging).toBe('false');
      expect(props.onMove).not.toHaveBeenCalled();
    });
  });

  describe('menú contextual', () => {
    const open = (index: number) => fireEvent.contextMenu(tabAt(index));
    const item = (name: string) =>
      screen.getByRole('menuitem', {
        // «Cerrar» lleva su atajo pegado al nombre accesible.
        name: (accessible) => accessible.replace('Ctrl+W', '').trim() === name,
      });
    const disabled = (name: string) => item(name).getAttribute('aria-disabled') === 'true';

    it.each([
      ['common.close', 'self'],
      ['app.tabs.closeSaved', 'saved'],
      ['app.tabs.closeOthers', 'others'],
      ['app.tabs.closeRight', 'right'],
      ['app.tabs.closeAll', 'all'],
    ] as const)('%s cierra con alcance «%s»', async (key, scope) => {
      const { user, props } = setup();
      open(0);
      await user.click(item(t(key)));
      expect(props.onCloseMany).toHaveBeenCalledExactlyOnceWith(scope, 'a');
    });

    it('en la última no hay nada a la derecha', () => {
      setup();
      open(2);
      expect(disabled(t('app.tabs.closeRight'))).toBe(true);
      expect(disabled(t('app.tabs.closeOthers'))).toBe(false);
    });

    it('con una sola pestaña sucia no hay otras ni guardadas', () => {
      setup({ tabs: [tabs[1]!] });
      open(0);
      expect(disabled(t('app.tabs.closeOthers'))).toBe(true);
      expect(disabled(t('app.tabs.closeSaved'))).toBe(true);
    });
  });

  it('solo ofrece «todas las pestañas» cuando la tira desborda', () => {
    setup();
    expect(screen.queryByTestId('tab-overflow')).toBeNull();
  });

  it('con desbordamiento ofrece el menú', () => {
    const scrollWidth = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500);
    setup();
    expect(screen.getByTestId('tab-overflow')).toBeTruthy();
    scrollWidth.mockRestore();
  });
});
