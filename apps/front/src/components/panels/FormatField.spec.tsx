// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FORMAT_PRESETS, presetValue, type FormatSelection } from '@/lib/textFormat';
import { renderUi, t } from '@/test/render';
import { FormatField } from './FormatField';

vi.mock('./ExpressionEditor', () => import('@/test/ExpressionEditorStub'));

const LABEL = 'Format';

function setup(value: FormatSelection) {
  const onChange = vi.fn<(format: string | null) => void>();
  const view = renderUi(<FormatField value={value} onChange={onChange} ariaLabel={LABEL} />);
  const rerender = (next: FormatSelection) =>
    view.rerender(<FormatField value={next} onChange={onChange} ariaLabel={LABEL} />);
  return { ...view, rerender, onChange };
}

const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: LABEL });
const editor = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: t('toolbar.formatField.ariaLabel', { label: LABEL }),
  });
const choose = (id: string) => fireEvent.change(select(), { target: { value: id } });
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const enter = () => fireEvent.keyDown(editor(), { key: 'Enter' });

const preset = FORMAT_PRESETS[0]!;

describe('FormatField', () => {
  it('sin formato es General y el editor está vacío', () => {
    setup(undefined);
    expect(select().value).toBe('general');
    expect(editor().value).toBe('');
  });

  it('un preset confirma al vuelo', () => {
    const { onChange } = setup(undefined);
    choose(preset.id);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(presetValue(preset.id));
  });

  it('General quita el formato', () => {
    const { onChange } = setup('#,0.000');
    choose('general');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('no envía dos veces el mismo valor mientras vuelve del documento', () => {
    const { onChange } = setup(undefined);
    choose(preset.id);
    choose(preset.id);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('cuando el valor vuelve, se puede enviar de nuevo', () => {
    const { onChange, rerender } = setup(undefined);
    choose(preset.id);
    rerender(presetValue(preset.id));
    rerender(undefined);
    choose(preset.id);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('elegir lo vigente no envía nada', () => {
    const { onChange } = setup(presetValue(preset.id));
    choose(preset.id);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('el texto del editor se confirma con Intro', () => {
    const { onChange } = setup(undefined);
    type('#,0.000');
    enter();
    expect(onChange).toHaveBeenCalledExactlyOnceWith('#,0.000');
  });

  it('retiene el texto confirmado hasta que lo devuelve el documento', () => {
    const { rerender } = setup('N2');
    type('#,0.000');
    enter();
    expect(editor().value).toBe('#,0.000');
    rerender('#,0.000');
    expect(editor().value).toBe('#,0.000');
    // Ya sin borrador: el siguiente valor del documento manda.
    rerender('N0');
    expect(editor().value).toBe('N0');
  });

  it('entrar y salir sin tocar no confirma, tampoco en Mixto', () => {
    const { onChange } = setup('mixed');
    fireEvent.blur(editor());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Mixto aparece como opción vigente no elegible', () => {
    setup('mixed');
    expect(select().value).toBe('mixed');
    expect(
      screen.getByRole<HTMLOptionElement>('option', { name: t('toolbar.formatField.mixed') })
        .disabled,
    ).toBe(true);
  });

  it('con un valor único no hay opción Mixto', () => {
    setup('N2');
    expect(screen.queryByRole('option', { name: t('toolbar.formatField.mixed') })).toBeNull();
  });

  it('Personalizado parte de la cadena vigente sin confirmar', () => {
    const { onChange } = setup('#,0.000');
    choose('custom');
    expect(select().value).toBe('custom');
    expect(editor().value).toBe('#,0.000');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Personalizado sobre una expresión parte de vacío', () => {
    setup('=Fields!F.Value');
    choose('custom');
    expect(editor().value).toBe('');
  });

  it.each([
    ['N2', '=N2'],
    ['=Fields!F.Value', '=Fields!F.Value'],
  ])('Expresión sobre «%s» propone «%s»', (value, draft) => {
    const { onChange, container } = setup(value);
    choose('expression');
    expect(select().value).toBe('expression');
    expect(editor().value).toBe(draft);
    expect(container.querySelector('[data-rdlc-format-expression]')).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('una cadena literal se marca como tal', () => {
    const { container } = setup('N2');
    expect(container.querySelector('[data-rdlc-format-literal]')).not.toBeNull();
    expect(container.querySelector('[data-rdlc-format-expression]')).toBeNull();
  });

  it('Escape descarta el borrador y el modo elegido', () => {
    setup('#,0.000');
    choose('expression');
    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(editor().value).toBe('#,0.000');
    expect(select().value).not.toBe('expression');
  });

  it('el selector pone el foco en el editor', async () => {
    setup(undefined);
    choose('custom');
    await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
  });
});
