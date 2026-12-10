// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { makeProjection } from '@/lib/bench';
import { renderUi, t } from '@/test/render';
import { Breadcrumb } from './Breadcrumb';
import { ConflictDialog } from './ConflictDialog';
import { ErrorBoundary } from './ErrorBoundary';
import { RecentPath } from './RecentPath';
import { SaveAllDialog } from './SaveAllDialog';
import { UnsavedChangesDialog, type SingleTabIntent } from './UnsavedChangesDialog';

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const escape = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

describe('UnsavedChangesDialog', () => {
  const close: SingleTabIntent = { kind: 'close', sessionId: 'a', path: 'C:\\r\\A.rdlc' };
  const leave: SingleTabIntent = { kind: 'windowClose', sessionId: 'a', path: 'C:\\r\\A.rdlc' };

  it('sin intención está cerrado', () => {
    renderUi(<UnsavedChangesDialog intent={null} onResolve={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    [close, 'close', 'common.closeWithoutSaving', 'dialogs.unsavedChanges.saveAndClose'],
    [leave, 'windowClose', 'common.leaveWithoutSaving', 'dialogs.unsavedChanges.saveAndLeave'],
  ] as const)('nombra lo que pasa al cerrar (%#)', (intent, key, discard, save) => {
    const onResolve = vi.fn();
    renderUi(<UnsavedChangesDialog intent={intent} onResolve={onResolve} />);
    expect(screen.getByText(t(`dialogs.unsavedChanges.${key}`, { name: 'A.rdlc' }))).toBeTruthy();
    click(t(save));
    click(t(discard));
    click(t('common.cancel'));
    expect(onResolve.mock.calls).toEqual([['save'], ['discard'], ['cancel']]);
  });

  it('Escape cancela', () => {
    const onResolve = vi.fn();
    renderUi(<UnsavedChangesDialog intent={close} onResolve={onResolve} />);
    escape();
    expect(onResolve).toHaveBeenCalledExactlyOnceWith('cancel');
  });
});

describe('SaveAllDialog', () => {
  const tabs = [
    { sessionId: 'a', path: 'C:\\r\\A.rdlc' },
    { sessionId: 'b', path: 'C:\\r\\B.rdlc' },
  ];

  it.each([[null], [[]]])('sin pestañas (%o) está cerrado', (none) => {
    renderUi(<SaveAllDialog tabs={none} onResolve={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lista los ficheros en juego', () => {
    renderUi(<SaveAllDialog tabs={tabs} onResolve={vi.fn()} />);
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'A.rdlc',
      'B.rdlc',
    ]);
  });

  it.each([
    [undefined, 'dialogs.saveAll.window'],
    ['tabs', 'dialogs.saveAll.tabs'],
  ] as const)('el texto sigue al alcance %s', (scope, key) => {
    renderUi(<SaveAllDialog tabs={tabs} scope={scope} onResolve={vi.fn()} />);
    expect(screen.getByText(t(key, { count: 2 }))).toBeTruthy();
  });

  it('resuelve con cada botón y con Escape', () => {
    const onResolve = vi.fn();
    renderUi(<SaveAllDialog tabs={tabs} onResolve={onResolve} />);
    click(t('dialogs.saveAll.saveAll'));
    click(t('dialogs.saveAll.discardAll'));
    click(t('common.cancel'));
    escape();
    expect(onResolve.mock.calls).toEqual([['save'], ['discard'], ['cancel'], ['cancel']]);
  });
});

describe('ConflictDialog', () => {
  const setup = (path: string | null = 'C:\\r\\A.rdlc') => {
    const handlers = {
      onOpenChange: vi.fn(),
      onReload: vi.fn(),
      onOverwrite: vi.fn(),
      onSaveAs: vi.fn(),
    };
    renderUi(<ConflictDialog path={path} open {...handlers} />);
    return handlers;
  };

  it('sin ruta no se pinta', () => {
    setup(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('el foco inicial está en la salida no destructiva', () => {
    setup();
    expect(document.activeElement?.textContent).toBe(t('dialogs.conflict.saveAs'));
  });

  it.each([
    ['dialogs.conflict.saveAs', 'onSaveAs'],
    ['dialogs.conflict.overwrite', 'onOverwrite'],
    ['dialogs.conflict.reload', 'onReload'],
  ] as const)('%s llama a %s', (key, handler) => {
    const handlers = setup();
    click(t(key));
    expect(handlers[handler]).toHaveBeenCalledOnce();
  });

  it('«más tarde» solo cierra', () => {
    const handlers = setup();
    click(t('dialogs.conflict.later'));
    expect(handlers.onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(handlers.onReload).not.toHaveBeenCalled();
  });
});

describe('ErrorBoundary', () => {
  const Broken = (): never => {
    throw new Error('boom');
  };

  it('pinta a sus hijos mientras no fallen', () => {
    renderUi(<ErrorBoundary>contenido</ErrorBoundary>);
    expect(screen.getByText('contenido')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ante un error de render avisa, lo registra y ofrece recargar', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { reload } });
    renderUi(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('boom');
    expect(log).toHaveBeenCalledWith(
      '[render] error no capturado:',
      expect.objectContaining({ message: 'boom' }),
      expect.any(String),
    );
    click(t('common.reloadInterface'));
    expect(reload).toHaveBeenCalledOnce();
    Object.defineProperty(window, 'location', { configurable: true, value: original });
    log.mockRestore();
  });
});

describe('RecentPath', () => {
  it('separa nombre y carpeta', () => {
    const { container } = renderUi(<RecentPath path={'C:\\informes\\Ventas.rdlc'} />);
    expect(container.querySelector('bdi')!.textContent).toContain('informes');
    expect(container.textContent).toContain('Ventas.rdlc');
  });

  it('sin carpeta solo pinta el nombre', () => {
    const { container } = renderUi(<RecentPath path="Ventas.rdlc" />);
    expect(container.querySelector('bdi')).toBeNull();
    expect(container.textContent).toBe('Ventas.rdlc');
  });
});

describe('Breadcrumb', () => {
  const projection = makeProjection(2);

  it('sin selección reserva la fila vacía', () => {
    const { container } = renderUi(
      <Breadcrumb
        projection={projection}
        selectedId={null}
        selectedCell={null}
        onSelectItem={vi.fn()}
        onSelectCell={vi.fn()}
      />,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.querySelector('[aria-hidden]')).not.toBeNull();
  });

  it('marca el tramo actual como la página', () => {
    renderUi(
      <Breadcrumb
        projection={projection}
        selectedId="Textbox2"
        selectedCell={null}
        onSelectItem={vi.fn()}
        onSelectCell={vi.fn()}
      />,
    );
    const current = screen
      .getByRole('navigation')
      .querySelector('[aria-current="page"]') as HTMLElement;
    expect(current.textContent).toBe('Textbox2');
    expect(current.tagName).toBe('SPAN');
  });
});
