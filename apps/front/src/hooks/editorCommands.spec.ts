import type { ItemDto, StyleDto } from '@rdlc-designer/contracts';
import { describe, expect, it, vi } from 'vitest';
import { deleteSelection, pasteIntoSelection, toggleTextFormat } from './editorCommands';
import type { ItemEditing } from './useItemEditing';
import type { WorkspaceCore } from './useWorkspace';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = { id: 'a', top: cm(0), left: cm(0), width: cm(1), height: cm(1) };

function editing(overrides: Partial<Record<keyof ItemEditing, unknown>> = {}) {
  const spies = {
    setItemStyle: vi.fn(),
    batchEdit: vi.fn(),
    deleteSelected: vi.fn(),
    pasteCells: vi.fn(() => false),
    pasteAt: vi.fn(),
  };
  const items = {
    selectedItem: undefined,
    selectedCell: null,
    ...spies,
    ...overrides,
  } as unknown as ItemEditing;
  return { items, spies };
}

describe('toggleTextFormat', () => {
  const rectangle = (style?: StyleDto): ItemDto => ({
    ...box,
    kind: 'rectangle',
    children: [],
    style,
  });

  it('sin selección no hace nada', () => {
    const { items, spies } = editing();
    toggleTextFormat(items, 'bold');
    expect(spies.setItemStyle).not.toHaveBeenCalled();
  });

  it.each<['bold' | 'italic' | 'underline', StyleDto | undefined, StyleDto]>([
    ['bold', undefined, { fontWeight: 'Bold' }],
    ['bold', { fontWeight: 'Bold' }, { fontWeight: 'Normal' }],
    ['italic', undefined, { fontStyle: 'Italic' }],
    ['italic', { fontStyle: 'Italic' }, { fontStyle: 'Normal' }],
    ['underline', undefined, { textDecoration: 'Underline' }],
    ['underline', { textDecoration: 'Underline' }, { textDecoration: 'None' }],
  ])('%s sobre %o aplica %o', (format, style, patch) => {
    const { items, spies } = editing({ selectedItem: rectangle(style) });
    toggleTextFormat(items, format);
    expect(spies.setItemStyle).toHaveBeenCalledExactlyOnceWith(patch);
  });

  it('en un textbox manda el estilo efectivo (el de sus runs), no el del item', () => {
    const textbox: ItemDto = {
      ...box,
      kind: 'textbox',
      paragraphs: [{ runs: [{ value: 'x', style: { fontWeight: 'Bold' } }] }],
    };
    const { items, spies } = editing({ selectedItem: textbox });
    toggleTextFormat(items, 'bold');
    expect(spies.setItemStyle).toHaveBeenCalledWith({ fontWeight: 'Normal' });
  });
});

describe('deleteSelection', () => {
  it('con varios seleccionados borra en un solo lote', () => {
    const { items, spies } = editing();
    deleteSelection(items, ['a', 'b']);
    expect(spies.batchEdit).toHaveBeenCalledExactlyOnceWith([
      { cmd: 'deleteItem', id: 'a' },
      { cmd: 'deleteItem', id: 'b' },
    ]);
    expect(spies.deleteSelected).not.toHaveBeenCalled();
  });

  it.each([[[]], [['a']]])('con %o borra la selección actual', (ids: string[]) => {
    const { items, spies } = editing();
    deleteSelection(items, ids);
    expect(spies.deleteSelected).toHaveBeenCalledOnce();
    expect(spies.batchEdit).not.toHaveBeenCalled();
  });
});

describe('pasteIntoSelection', () => {
  const core = (count?: number) =>
    ({
      doc:
        count === undefined
          ? undefined
          : { projection: { page: { body: { items: Array(count).fill({}) } } } },
    }) as unknown as WorkspaceCore;

  it('con celdas seleccionadas pega el bloque y nada más', () => {
    const { items, spies } = editing({ selectedCell: { id: 't', row: 0, col: 0 } });
    pasteIntoSelection(core(3), items);
    expect(spies.pasteCells).toHaveBeenCalledOnce();
    expect(spies.pasteAt).not.toHaveBeenCalled();
  });

  it('con un rectángulo seleccionado pega al final de él', () => {
    const { items, spies } = editing({
      selectedItem: { ...box, kind: 'rectangle', children: [{}, {}] },
    });
    pasteIntoSelection(core(3), items);
    expect(spies.pasteAt).toHaveBeenCalledExactlyOnceWith({ kind: 'rectangle', id: 'a' }, 2);
    expect(spies.pasteCells).not.toHaveBeenCalled();
  });

  it('si la selección es el texto de una celda, se pega como celdas', () => {
    const { items, spies } = editing({ pasteCells: vi.fn(() => true) });
    pasteIntoSelection(core(3), items);
    expect(spies.pasteAt).not.toHaveBeenCalled();
  });

  it.each([
    [3, 3],
    [undefined, 0],
  ])('si no, pega al final del cuerpo (%s items → índice %i)', (count, index) => {
    const { items, spies } = editing();
    pasteIntoSelection(core(count), items);
    expect(spies.pasteAt).toHaveBeenCalledExactlyOnceWith({ kind: 'body' }, index);
  });
});
