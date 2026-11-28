// @vitest-environment jsdom
import type { BorderSides, ItemDto } from '@rdlc-designer/contracts';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { BackgroundField } from './BackgroundField';
import { BorderField } from './BorderField';
import { PaddingSection } from './PaddingSection';
import { VisibilityField } from './VisibilityField';

vi.mock('./ExpressionEditor', () => import('@/test/ExpressionEditorStub'));

const enter = (element: HTMLElement, value: string) => {
  fireEvent.change(element, { target: { value } });
  fireEvent.keyDown(element, { key: 'Enter' });
};
const apply = () => fireEvent.click(screen.getByRole('button', { name: t('text.dialog.apply') }));
const dialogEditor = (title: string) =>
  screen.getByRole('textbox', { name: t('text.expression.editorAria', { title }) });

describe('VisibilityField', () => {
  const setup = (hidden?: boolean | string) => {
    const onChange = vi.fn();
    renderUi(<VisibilityField hidden={hidden} onChange={onChange} />);
    return { onChange };
  };
  const select = () =>
    screen.getByRole<HTMLSelectElement>('combobox', { name: t('panels.visibility.aria') });
  const choose = (value: string) => fireEvent.change(select(), { target: { value } });
  const title = t('panels.visibility.expressionTitle');
  const openDialog = () =>
    fireEvent.click(
      screen.getByRole('button', { name: t('panels.visibility.openExpressionEditor') }),
    );

  it.each<[boolean | string | undefined, string]>([
    [undefined, 'visible'],
    [false, 'visible'],
    [true, 'hidden'],
    ['=1=1', 'expression'],
  ])('%s se muestra como %s', (hidden, mode) => {
    setup(hidden);
    expect(select().value).toBe(mode);
  });

  it('oculta lo declara y lo explica', () => {
    const { onChange } = setup();
    choose('hidden');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('solo explica el diseño de un oculto', () => {
    setup(true);
    expect(screen.getByText(t('panels.visibility.hiddenNote'))).toBeTruthy();
  });

  it('Visible quita la declaración', () => {
    const { onChange } = setup(true);
    choose('visible');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('Visible sin declaración no hace nada', () => {
    const { onChange } = setup();
    choose('visible');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Expresión abre el diálogo y aplica lo escrito', () => {
    const { onChange } = setup();
    choose('expression');
    // El diálogo es modal: lo de detrás sale del árbol accesible.
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', {
        name: t('panels.visibility.aria'),
        hidden: true,
      }).value,
    ).toBe('expression');
    fireEvent.change(dialogEditor(title), { target: { value: '=2>1' } });
    fireEvent.blur(dialogEditor(title));
    apply();
    expect(onChange).toHaveBeenCalledExactlyOnceWith('=2>1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(['   ', '=1'])('el diálogo no aplica «%s»', (value) => {
    const { onChange } = setup('=1');
    openDialog();
    fireEvent.change(dialogEditor(title), { target: { value } });
    fireEvent.blur(dialogEditor(title));
    apply();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('cancelar el diálogo lo cierra sin aplicar', () => {
    const { onChange } = setup();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(select().value).toBe('visible');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('la expresión inline confirma solo cambios con contenido', () => {
    const { onChange } = setup('=1');
    const editor = screen.getByRole('textbox', { name: title });
    fireEvent.blur(editor);
    enter(editor, '  ');
    expect(onChange).not.toHaveBeenCalled();
    enter(editor, '=2');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('=2');
  });
});

describe('BackgroundField con expresión', () => {
  const cm = { value: 1, unit: 'cm' as const };
  const item = (backgroundColor?: string): ItemDto => ({
    kind: 'rectangle',
    id: 'r',
    top: cm,
    left: cm,
    width: cm,
    height: cm,
    children: [],
    style: backgroundColor ? { backgroundColor } : {},
  });
  const setup = (color?: string) => {
    const onSetStyle = vi.fn();
    renderUi(<BackgroundField item={item(color)} onSetStyle={onSetStyle} />);
    return { onSetStyle };
  };
  const title = t('panels.background.expressionTitle');
  const openDialog = () =>
    fireEvent.click(
      screen.getByRole('button', { name: t('panels.background.openExpressionEditor') }),
    );

  it('la edita inline y avisa de que no se evalúa', () => {
    const { onSetStyle } = setup('=IIF(1,"Red","")');
    expect(screen.getByText(t('panels.background.note'))).toBeTruthy();
    const editor = screen.getByRole('textbox', { name: title });
    fireEvent.blur(editor);
    enter(editor, ' ');
    enter(editor, '="Blue"');
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({ backgroundColor: '="Blue"' });
  });

  it('un color literal no abre el editor inline', () => {
    setup('#FF0000');
    expect(screen.queryByRole('textbox', { name: title })).toBeNull();
  });

  it('el diálogo aplica una expresión nueva', () => {
    const { onSetStyle } = setup('#FF0000');
    openDialog();
    fireEvent.change(dialogEditor(title), { target: { value: '=1' } });
    fireEvent.blur(dialogEditor(title));
    apply();
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({ backgroundColor: '=1' });
  });

  it('el diálogo vacío no aplica', () => {
    const { onSetStyle } = setup();
    openDialog();
    apply();
    expect(onSetStyle).not.toHaveBeenCalled();
  });
});

describe('PaddingSection', () => {
  const field = (side: 'common.top' | 'common.left' | 'common.bottom' | 'common.right') =>
    screen.getByRole<HTMLInputElement>('textbox', {
      name: t('toolbar.padding.fieldLabel', { side: t(side).toLowerCase() }),
    });

  it('muestra cada lado en puntos y cero si no está', () => {
    renderUi(
      <PaddingSection
        padding={{ top: { value: 2, unit: 'pt' }, left: { value: 1, unit: 'in' } }}
        onSetStyle={vi.fn()}
      />,
    );
    expect(
      (['common.top', 'common.left', 'common.bottom', 'common.right'] as const).map(
        (side) => field(side).value,
      ),
    ).toEqual(['2.00', '72.00', '0.00', '0.00']);
  });

  it.each([
    ['common.top', 'top'],
    ['common.left', 'left'],
    ['common.bottom', 'bottom'],
    ['common.right', 'right'],
  ] as const)('%s escribe solo ese lado', (label, side) => {
    const onSetStyle = vi.fn();
    renderUi(<PaddingSection onSetStyle={onSetStyle} />);
    enter(field(label), '3');
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({
      padding: { [side]: { value: 3, unit: 'pt' } },
    });
  });
});

describe('BorderField', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const solid = { style: 'Solid' as const, color: '#FF0000' };
  const setup = (border?: BorderSides, mixed?: ReadonlySet<keyof BorderSides>) => {
    const onSetStyle = vi.fn();
    renderUi(<BorderField border={border} onSetStyle={onSetStyle} mixedSides={mixed} />);
    return { onSetStyle };
  };
  const side = t('common.top').toLowerCase();
  const style = () =>
    screen.getByRole<HTMLSelectElement>('combobox', {
      name: t('toolbar.border.styleAria', { side }),
    });
  const width = () =>
    screen.getByRole<HTMLInputElement>('textbox', {
      name: t('toolbar.border.widthAria', { side }),
    });
  const color = () =>
    screen.getByLabelText<HTMLInputElement>(t('toolbar.border.colorAria', { side }));
  const pickColor = (value: string) => {
    vi.useFakeTimers();
    fireEvent.input(color(), { target: { value } });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  };

  it('sin borde deja color y grosor deshabilitados', () => {
    setup();
    expect(style().value).toBe('None');
    expect(color().disabled).toBe(true);
    expect(width().disabled).toBe(true);
    expect(width().value).toBe('1.00');
  });

  it('elegir estilo conserva el resto del lado', () => {
    const { onSetStyle } = setup({ top: solid });
    fireEvent.change(style(), { target: { value: 'Dashed' } });
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({
      border: { top: { ...solid, style: 'Dashed' } },
    });
  });

  it('el grosor se escribe en puntos', () => {
    const { onSetStyle } = setup({ top: { ...solid, width: { value: 2, unit: 'pt' } } });
    expect(width().value).toBe('2.00');
    enter(width(), '3');
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({
      border: { top: { ...solid, width: { value: 3, unit: 'pt' } } },
    });
  });

  it('el color conserva el estilo declarado', () => {
    const { onSetStyle } = setup({ top: { ...solid, style: 'Dotted' } });
    pickColor('#00ff00');
    expect(onSetStyle).toHaveBeenCalledExactlyOnceWith({
      border: { top: { style: 'Dotted', color: '#00FF00' } },
    });
  });

  it('un lado mezclado se puede editar y sin borde pasa a sólido', () => {
    const { onSetStyle } = setup(undefined, new Set(['top']));
    expect(style().value).toBe('');
    expect(width().disabled).toBe(false);
    enter(width(), '2');
    expect(onSetStyle).toHaveBeenLastCalledWith({
      border: { top: { style: 'Solid', width: { value: 2, unit: 'pt' } } },
    });
    pickColor('#0000ff');
    expect(onSetStyle).toHaveBeenLastCalledWith({
      border: { top: { style: 'Solid', color: '#0000FF' } },
    });
  });
});
