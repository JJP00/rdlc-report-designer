// @vitest-environment jsdom
import type { ParagraphDto, TextboxDto } from '@rdlc-designer/contracts';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { TextEditorDialog } from './TextEditorDialog';

vi.mock('./ExpressionEditor', () => import('@/test/ExpressionEditorStub'));

const cm = (value: number) => ({ value, unit: 'cm' as const });

const textbox = (paragraphs: ParagraphDto[]): TextboxDto => ({
  kind: 'textbox',
  id: 'Textbox1',
  top: cm(0),
  left: cm(0),
  width: cm(1),
  height: cm(1),
  paragraphs,
});

const twoParagraphs: ParagraphDto[] = [
  { runs: [{ value: 'Hola' }] },
  { runs: [{ value: 'Adiós' }], style: { textAlign: 'Right' } },
];

function setup(paragraphs: ParagraphDto[] = twoParagraphs) {
  const onApply = vi.fn<(id: string, next: ParagraphDto[]) => void>();
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const item = textbox(paragraphs);
  const view = renderUi(
    <TextEditorDialog item={item} onApply={onApply} onOpenChange={onOpenChange} />,
  );
  const applied = (): ParagraphDto[] => {
    fireEvent.click(screen.getByRole('button', { name: t('text.dialog.apply') }));
    return onApply.mock.lastCall![1];
  };
  return { ...view, item, onApply, onOpenChange, applied };
}

const area = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: t('text.editor.textareaAria') });
const write = (text: string) => fireEvent.change(area(), { target: { value: text } });
const caretAt = (position: number) => {
  area().focus();
  area().setSelectionRange(position, position);
  fireEvent.keyUp(area());
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const heading = (index: number, runs: number) =>
  screen.queryByRole('heading', { name: t('text.editor.paragraphRuns', { index, runs }) });
const undoKey = (extra: KeyboardEventInit = {}) =>
  fireEvent.keyDown(area(), { key: 'z', ctrlKey: true, ...extra });
const values = (paragraphs: ParagraphDto[]) =>
  paragraphs.map((paragraph) => paragraph.runs.map((run) => run.value));

describe('TextEditorDialog', () => {
  it('sin item está cerrado', () => {
    renderUi(<TextEditorDialog item={undefined} onApply={vi.fn()} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('abre con un párrafo por línea y el foco en el texto', () => {
    setup();
    expect(area().value).toBe('Hola\nAdiós');
    expect(document.activeElement).toBe(area());
    expect(heading(1, 1)).not.toBeNull();
    expect(
      screen.getByText(t('text.document.mixedBadge', { paragraphs: 2, runs: 2 })),
    ).toBeTruthy();
  });

  it('aplica sin cambios los mismos párrafos y cierra', () => {
    const { applied, onApply, onOpenChange } = setup();
    expect(applied()).toEqual(twoParagraphs);
    expect(onApply.mock.lastCall![0]).toBe('Textbox1');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('Cancelar no aplica', () => {
    const { onApply, onOpenChange } = setup();
    press(t('common.cancel'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('escribir conserva el formato de cada párrafo', () => {
    const { applied } = setup();
    write('Hola mundo\nAdiós');
    const result = applied();
    expect(values(result)).toEqual([['Hola mundo'], ['Adiós']]);
    expect(result[1]!.style).toEqual({ textAlign: 'Right' });
  });

  it('el bloque de abajo sigue al párrafo del cursor', () => {
    setup([{ runs: [{ value: 'a' }] }, { runs: [{ value: 'b' }, { value: '=1' }] }]);
    caretAt(2);
    expect(heading(2, 2)).not.toBeNull();
    caretAt(0);
    expect(heading(1, 1)).not.toBeNull();
  });

  it.each([
    ['text.editor.alignLeftAria', 'Left'],
    ['text.editor.alignCenterAria', 'Center'],
    ['text.editor.alignRightAria', 'Right'],
  ] as const)('%s alinea el párrafo activo', (key, textAlign) => {
    const { applied } = setup();
    const name = t(key, { index: 1 });
    press(name);
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
    expect(applied()[0]!.style).toEqual({ textAlign });
  });

  it('duplica, mueve y borra párrafos', () => {
    const { applied } = setup();
    press(t('text.editor.duplicateParagraphAria', { index: 1 }));
    expect(area().value).toBe('Hola\nHola\nAdiós');
    caretAt(10);
    press(t('text.editor.moveParagraphUpAria', { index: 3 }));
    expect(area().value).toBe('Hola\nAdiós\nHola');
    press(t('text.editor.removeParagraphAria', { index: 3 }));
    expect(values(applied())).toEqual([['Hola'], ['Hola']].slice(0, 1).concat([['Adiós']]));
  });

  it('deshabilita subir el primero, bajar el último y borrar el único', () => {
    setup([{ runs: [{ value: 'solo' }] }]);
    for (const key of [
      'text.editor.moveParagraphUpAria',
      'text.editor.moveParagraphDownAria',
      'text.editor.removeParagraphAria',
    ] as const) {
      expect(button(t(key, { index: 1 })).disabled).toBe(true);
    }
  });

  it('baja el párrafo activo', () => {
    setup();
    press(t('text.editor.moveParagraphDownAria', { index: 1 }));
    expect(area().value).toBe('Adiós\nHola');
  });

  it('añadir párrafo lo activa y lleva el cursor al final', async () => {
    const { applied } = setup();
    press(t('text.editor.addParagraph'));
    expect(heading(3, 1)).not.toBeNull();
    await vi.waitFor(() => expect(area().selectionStart).toBe(area().value.length));
    expect(applied()).toHaveLength(3);
  });

  it('añade runs de texto y de expresión al párrafo activo', () => {
    const { applied } = setup();
    press(t('text.editor.addText'));
    press(t('text.editor.addExpression'));
    const [first] = applied();
    expect(first!.runs).toHaveLength(3);
    expect(first!.runs[2]!.value.startsWith('=')).toBe(true);
  });

  it('el valor de un run se refleja en el documento', () => {
    setup();
    fireEvent.change(screen.getByRole('textbox', { name: t('text.run.valueAria', { index: 1 }) }), {
      target: { value: 'Buenas' },
    });
    expect(area().value).toBe('Buenas\nAdiós');
  });

  it('la etiqueta vacía se quita del run', () => {
    const { applied } = setup([{ runs: [{ value: '=1', label: 'Uno' }] }]);
    const label = screen.getByRole('textbox', { name: t('text.run.labelAria', { index: 1 }) });
    fireEvent.change(label, { target: { value: '' } });
    expect(applied()[0]!.runs[0]!.label).toBeUndefined();
  });

  it('formatea, duplica, reordena y borra runs', () => {
    const { applied } = setup([{ runs: [{ value: 'a' }, { value: 'b' }] }]);
    press(t('text.run.boldAria', { index: 1 }));
    const nth = (name: string, index: number) => screen.getAllByRole('button', { name })[index]!;
    fireEvent.click(nth(t('text.run.down'), 0));
    expect(area().value).toBe('ba');
    fireEvent.click(nth(t('text.run.duplicate'), 0));
    fireEvent.click(nth(t('text.run.remove'), 2));
    const [paragraph] = applied();
    expect(paragraph!.runs.map((run) => run.value)).toEqual(['b', 'b']);
  });

  describe('expresiones en el documento', () => {
    const withExpression: ParagraphDto[] = [
      { runs: [{ value: 'N: ' }, { value: '=Fields!No.Value', label: 'No' }] },
    ];

    it('se muestran como marcador con su etiqueta', () => {
      const { baseElement } = setup(withExpression);
      expect(area().value).toBe('N: ⟨No⟩');
      expect(baseElement.querySelector('mark')!.textContent).toBe('⟨No⟩');
    });

    it('el cursor no se queda dentro: salta al borde hacia el que iba', () => {
      setup(withExpression);
      caretAt(0);
      caretAt(5);
      expect(area().selectionStart).toBe(7);
      caretAt(5);
      expect(area().selectionStart).toBe(3);
    });

    it('un clic en ella lleva el foco a su editor', async () => {
      setup(withExpression);
      area().focus();
      area().setSelectionRange(5, 5);
      fireEvent.mouseUp(area());
      expect(area().selectionStart).toBe(7);
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('textbox', { name: t('text.run.expressionAria', { index: 2 }) }),
        ),
      );
    });

    it('borrar un trozo la quita entera', () => {
      const { applied } = setup(withExpression);
      area().setSelectionRange(6, 6);
      write('N: ⟨No');
      expect(area().value).toBe('N: ');
      expect(values(applied())).toEqual([['N: ']]);
    });

    it('insertar en el cursor crea una vacía y le da el foco', async () => {
      const { applied } = setup([{ runs: [{ value: 'ab' }] }]);
      area().setSelectionRange(1, 1);
      press(t('text.editor.insertAtCursor'));
      expect(area().value).toBe('a⟨=⟩b');
      expect(values(applied())).toEqual([['a', '=', 'b']]);
    });

    it('insertar con el cursor dentro de otra la pone detrás', () => {
      setup(withExpression);
      area().setSelectionRange(5, 5);
      press(t('text.editor.insertAtCursor'));
      expect(area().value).toBe('N: ⟨No⟩⟨=⟩');
    });
  });

  describe('deshacer y rehacer', () => {
    it('Ctrl+Z deshace y Ctrl+Y o Ctrl+Mayús+Z rehacen', () => {
      setup([{ runs: [{ value: 'a' }] }]);
      write('ab');
      undoKey();
      expect(area().value).toBe('a');
      undoKey({ key: 'y' });
      expect(area().value).toBe('ab');
      undoKey();
      undoKey({ shiftKey: true });
      expect(area().value).toBe('ab');
    });

    it('también con Meta', () => {
      setup([{ runs: [{ value: 'a' }] }]);
      write('ab');
      undoKey({ ctrlKey: false, metaKey: true });
      expect(area().value).toBe('a');
    });

    it.each<[string, KeyboardEventInit]>([
      ['sin Ctrl', { ctrlKey: false }],
      ['con Alt', { altKey: true }],
      ['otra tecla', { key: 'x' }],
      ['Ctrl+Mayús+Y', { key: 'y', shiftKey: true }],
    ])('no deshace %s', (_, init) => {
      setup([{ runs: [{ value: 'a' }] }]);
      write('ab');
      undoKey(init);
      expect(area().value).toBe('ab');
    });

    it('sin historial no cambia nada', () => {
      setup();
      undoKey();
      expect(area().value).toBe('Hola\nAdiós');
    });

    it('deshace los cambios de los botones y reajusta el párrafo activo', () => {
      setup([{ runs: [{ value: 'a' }] }]);
      press(t('text.editor.addParagraph'));
      expect(heading(2, 1)).not.toBeNull();
      button(t('common.cancel')).focus();
      fireEvent.keyDown(button(t('common.cancel')), { key: 'z', ctrlKey: true });
      expect(area().value).toBe('a');
      expect(heading(1, 1)).not.toBeNull();
    });
  });

  it('Ctrl+Intro aplica', () => {
    const { onApply } = setup();
    fireEvent.keyDown(area(), { key: 'Enter', ctrlKey: true });
    expect(onApply).toHaveBeenCalledOnce();
  });

  it('Intro solo no aplica', () => {
    const { onApply } = setup();
    fireEvent.keyDown(area(), { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();
  });

  it('el borrador no muta el item', () => {
    const { item } = setup();
    write('otro\nAdiós');
    press(t('text.editor.alignCenterAria', { index: 1 }));
    expect(item.paragraphs).toEqual(twoParagraphs);
  });

  it('el resaltado acompaña al scroll del texto', () => {
    const { baseElement } = setup();
    const mirror = baseElement.querySelector<HTMLDivElement>('[aria-hidden="true"].absolute')!;
    area().scrollTop = 12;
    fireEvent.scroll(area());
    expect(mirror.scrollTop).toBe(12);
  });
});
