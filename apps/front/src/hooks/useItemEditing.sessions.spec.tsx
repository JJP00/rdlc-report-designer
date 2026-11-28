// @vitest-environment jsdom
import type { ProjectionDto, TextboxDto } from '@rdlc-designer/contracts';
import { I18nProvider } from '@rdlc-designer/i18n/react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createTabUiState } from '@/lib/workspace';
import { useItemEditing } from './useItemEditing';
import type { WorkspaceCore } from './useWorkspace';

const cm = (value: number) => ({ value, unit: 'cm' as const });

const textbox: TextboxDto = {
  kind: 'textbox',
  id: 'Textbox1',
  top: cm(0),
  left: cm(0),
  width: cm(1),
  height: cm(1),
  paragraphs: [{ runs: [{ value: 'a' }] }],
};

function Wrapper({ children }: { children: ReactNode }): ReactNode {
  return (
    <I18nProvider initialLocale="en" initialPreference="en">
      {children}
    </I18nProvider>
  );
}

describe('useItemEditing · cambios diferidos y pestañas', () => {
  it('un cambio entregado tras cambiar de pestaña va al documento para el que se creó', () => {
    const sendCommand = vi.fn(() => Promise.resolve(undefined));
    const updateProjection = vi.fn();
    const ui = { ...createTabUiState(), selectedId: 'Textbox1', selectedIds: ['Textbox1'] };
    // Dos informes con un item del mismo nombre, como dos copias de un informe.
    const coreFor = (sessionId: string): WorkspaceCore =>
      ({
        doc: {
          sessionId,
          projection: {
            page: {
              header: { items: [] },
              body: { items: [textbox] },
              footer: { items: [] },
            },
          } as unknown as ProjectionDto,
        },
        ui,
        sendCommand,
        updateProjection,
        updateTabUi: vi.fn(),
        setStatus: vi.fn(),
        setError: vi.fn(),
        hasClipboard: false,
        markClipboard: vi.fn(),
      }) as unknown as WorkspaceCore;
    const { result, rerender } = renderHook((core: WorkspaceCore) => useItemEditing(core), {
      initialProps: coreFor('A'),
      wrapper: Wrapper,
    });
    // Lo que retiene un selector de color mientras espera para confirmar.
    const deferred = result.current.setItemStyle;

    rerender(coreFor('B'));
    deferred({ color: '#FF0000' });

    expect(sendCommand).toHaveBeenCalledExactlyOnceWith(
      { cmd: 'setStyle', id: 'Textbox1', style: { color: '#FF0000' } },
      'A',
    );
    expect(updateProjection).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'A');
  });
});
