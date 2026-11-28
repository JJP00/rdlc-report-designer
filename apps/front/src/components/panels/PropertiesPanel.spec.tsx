// @vitest-environment jsdom
import type { ItemDto } from '@rdlc-designer/contracts';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { PropertiesPanel } from './PropertiesPanel';

vi.mock('./ExpressionEditor', () => import('@/test/ExpressionEditorStub'));

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = { id: 'Item1', left: cm(1), top: cm(2), width: cm(3), height: cm(4) };

const textbox: ItemDto = { ...box, kind: 'textbox', paragraphs: [] };
const rectangle: ItemDto = { ...box, kind: 'rectangle', children: [] };
const tablix: ItemDto = {
  ...box,
  kind: 'tablix',
  body: { columns: [], rows: [] },
  rowHierarchy: [],
  columnHierarchy: [],
};
const image = { ...box, kind: 'image', source: 'External', value: '' } as unknown as ItemDto;

function setup(item: ItemDto, cellContent = false) {
  const handlers = {
    onSetLocation: vi.fn(),
    onSetSize: vi.fn(),
    onSetStyle: vi.fn(),
    onSetName: vi.fn(),
    onSetVisibility: vi.fn(),
    onSetItemOptions: vi.fn(),
    onSetPageBreak: vi.fn(),
  };
  return {
    handlers,
    ...renderUi(<PropertiesPanel item={item} cellContent={cellContent} {...handlers} />),
  };
}

const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const optional = (name: string) => screen.queryByLabelText(name);
const typeAndEnter = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

describe('PropertiesPanel', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('geometría', () => {
    it('muestra posición y tamaño en cm', () => {
      setup(textbox);
      expect(
        ['x', 'y', 'width', 'height'].map(
          (key) => field(t(`panels.properties.${key}` as 'panels.properties.x')).value,
        ),
      ).toEqual(['1.00', '2.00', '3.00', '4.00']);
    });

    it.each<['panels.properties.x' | 'panels.properties.y', [unknown, unknown]]>([
      ['panels.properties.x', [cm(2), cm(7.5)]],
      ['panels.properties.y', [cm(7.5), cm(1)]],
    ])('%s cambia la posición conservando el otro eje', (key, args) => {
      const { handlers } = setup(textbox);
      typeAndEnter(field(t(key)), '7.5');
      expect(handlers.onSetLocation).toHaveBeenCalledExactlyOnceWith(...args);
    });

    it.each<['panels.properties.width' | 'panels.properties.height', [unknown, unknown]]>([
      ['panels.properties.width', [cm(7.5), cm(4)]],
      ['panels.properties.height', [cm(3), cm(7.5)]],
    ])('%s cambia el tamaño conservando la otra medida', (key, args) => {
      const { handlers } = setup(textbox);
      typeAndEnter(field(t(key)), '7.5');
      expect(handlers.onSetSize).toHaveBeenCalledExactlyOnceWith(...args);
    });

    it('dentro de una celda queda bloqueada y lo explica', () => {
      setup(textbox, true);
      expect(field(t('panels.properties.width')).disabled).toBe(true);
      expect(screen.getByText(t('panels.properties.cellNote'))).toBeTruthy();
    });

    it('fuera de una celda no hay nota', () => {
      setup(textbox);
      expect(screen.queryByText(t('panels.properties.cellNote'))).toBeNull();
    });

    it('el ZIndex solo sale si el item lo declara', () => {
      setup({ ...textbox, zIndex: 3 });
      expect(screen.getByText(t('panels.properties.zIndex', { index: 3 }))).toBeTruthy();
    });
  });

  describe('nombre', () => {
    const name = () => field(t('panels.properties.nameLabel'));

    it('confirma con Intro, sin espacios sobrantes', () => {
      const { handlers } = setup(textbox);
      typeAndEnter(name(), '  Total  ');
      expect(handlers.onSetName).toHaveBeenCalledExactlyOnceWith('Total');
    });

    it('confirma al salir del campo', () => {
      const { handlers } = setup(textbox);
      fireEvent.change(name(), { target: { value: 'Total' } });
      fireEvent.blur(name());
      expect(handlers.onSetName).toHaveBeenCalledExactlyOnceWith('Total');
    });

    it.each(['', '   ', 'Item1', ' Item1 '])('no renombra con «%s»', (value) => {
      const { handlers } = setup(textbox);
      typeAndEnter(name(), value);
      expect(handlers.onSetName).not.toHaveBeenCalled();
      expect(name().value).toBe('Item1');
    });

    it('Escape descarta lo tecleado', () => {
      const { handlers } = setup(textbox);
      fireEvent.change(name(), { target: { value: 'Otro' } });
      fireEvent.keyDown(name(), { key: 'Escape' });
      fireEvent.blur(name());
      expect(name().value).toBe('Item1');
      expect(handlers.onSetName).not.toHaveBeenCalled();
    });
  });

  describe('salto de página', () => {
    const select = () => optional(t('panels.properties.pageBreak')) as HTMLSelectElement | null;

    it.each([rectangle, tablix])('lo ofrece en $kind y envía la elección', (item) => {
      const { handlers } = setup(item);
      expect(select()!.value).toBe('None');
      fireEvent.change(select()!, { target: { value: 'Between' } });
      expect(handlers.onSetPageBreak).toHaveBeenCalledExactlyOnceWith('Between');
    });

    it('refleja el declarado', () => {
      setup({ ...rectangle, pageBreak: 'End' } as ItemDto);
      expect(select()!.value).toBe('End');
    });

    it.each([textbox, image])('no lo ofrece en $kind', (item) => {
      setup(item);
      expect(select()).toBeNull();
    });
  });

  describe('opciones', () => {
    const check = (key: string) => screen.queryByRole('checkbox', { name: t(key as never) });

    it.each<[ItemDto, string, string[]]>([
      [textbox, 'textbox', ['canGrow', 'keepTogether']],
      [rectangle, 'rectangle', ['keepTogether']],
      [tablix, 'tablix', ['keepTogether', 'repeatColumnHeaders', 'repeatRowHeaders']],
      [image, 'image', []],
    ])('%o (%s) ofrece solo las suyas', (item, _, offered) => {
      setup(item);
      for (const key of ['canGrow', 'keepTogether', 'repeatColumnHeaders', 'repeatRowHeaders']) {
        expect(Boolean(check(`panels.properties.${key}`))).toBe(offered.includes(key));
      }
      expect(Boolean(screen.queryByText(t('panels.properties.options')))).toBe(offered.length > 0);
    });

    it.each<[ItemDto, string]>([
      [textbox, 'canGrow'],
      [textbox, 'keepTogether'],
      [tablix, 'repeatColumnHeaders'],
      [tablix, 'repeatRowHeaders'],
    ])('marcar %o → %s', async (item, key) => {
      const { handlers, user } = setup(item);
      await user.click(check(`panels.properties.${key}`)!);
      expect(handlers.onSetItemOptions).toHaveBeenCalledExactlyOnceWith({ [key]: true });
    });

    it('refleja las declaradas y permite desmarcar', async () => {
      const { handlers, user } = setup({ ...textbox, canGrow: true } as ItemDto);
      const canGrow = check('panels.properties.canGrow')!;
      expect(canGrow.getAttribute('aria-checked')).toBe('true');
      await user.click(canGrow);
      expect(handlers.onSetItemOptions).toHaveBeenCalledWith({ canGrow: false });
    });

    describe('mensaje sin filas', () => {
      const message = () => field(t('panels.properties.noRowsMessage'));

      it('confirma el texto nuevo', () => {
        const { handlers } = setup(tablix);
        typeAndEnter(message(), 'Vacío');
        expect(handlers.onSetItemOptions).toHaveBeenCalledExactlyOnceWith({
          noRowsMessage: 'Vacío',
        });
      });

      it('sin cambios no escribe y Escape descarta', () => {
        const { handlers } = setup({ ...tablix, noRowsMessage: 'Nada' } as ItemDto);
        typeAndEnter(message(), 'Nada');
        fireEvent.change(message(), { target: { value: 'x' } });
        fireEvent.keyDown(message(), { key: 'Escape' });
        fireEvent.blur(message());
        expect(handlers.onSetItemOptions).not.toHaveBeenCalled();
        expect(message().value).toBe('Nada');
      });
    });
  });

  describe('apariencia', () => {
    it('solo el textbox tiene dirección de escritura', () => {
      const { handlers } = setup(textbox);
      const select = screen.getByLabelText<HTMLSelectElement>(t('panels.properties.writingMode'));
      expect(select.value).toBe('Default');
      fireEvent.change(select, { target: { value: 'Rotate270' } });
      expect(handlers.onSetStyle).toHaveBeenCalledExactlyOnceWith({ writingMode: 'Rotate270' });
    });

    it('un rectángulo no tiene dirección de escritura', () => {
      setup(rectangle);
      expect(optional(t('panels.properties.writingMode'))).toBeNull();
    });

    it.each<[ItemDto, boolean]>([
      [textbox, true],
      [rectangle, true],
      [image, true],
      [tablix, false],
    ])('bordes en %o: %s', (item, offered) => {
      setup(item);
      expect(Boolean(screen.queryByText(t('toolbar.border.title')))).toBe(offered);
    });

    it('el color de fondo se envía una vez, al parar', () => {
      vi.useFakeTimers();
      const { handlers } = setup(rectangle);
      const picker = screen.getByLabelText(t('panels.background.label'), { selector: 'input' });
      fireEvent.input(picker, { target: { value: '#111111' } });
      fireEvent.input(picker, { target: { value: '#aabbcc' } });
      expect(handlers.onSetStyle).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(handlers.onSetStyle).toHaveBeenCalledExactlyOnceWith({
        backgroundColor: '#AABBCC',
      });
    });

    it('quitar el fondo solo se ofrece si hay uno', async () => {
      const { handlers, user } = setup({ ...rectangle, style: { backgroundColor: '#FF0000' } });
      await user.click(screen.getByRole('button', { name: t('panels.background.removeAria') }));
      expect(handlers.onSetStyle).toHaveBeenCalledExactlyOnceWith({ backgroundColor: null });
    });

    it('sin fondo lo dice', () => {
      setup(rectangle);
      expect(screen.getByText(t('panels.background.none'))).toBeTruthy();
    });
  });
});
