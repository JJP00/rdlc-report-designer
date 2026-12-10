// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { NumberInput, type NumberInputProps } from './number-input';

function setup(props: Partial<NumberInputProps> = {}) {
  const onCommit = vi.fn();
  const onPreview = vi.fn();
  const all: NumberInputProps = { value: 2, label: 'Width', onCommit, onPreview, ...props };
  const view = renderUi(<NumberInput {...all} />);
  return { ...view, onCommit, onPreview };
}

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Width' });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const key = (name: string) => fireEvent.keyDown(input(), { key: name });
const increase = () =>
  fireEvent.click(
    screen.getByRole('button', { name: t('lib.numberInput.increaseAria', { label: 'Width' }) }),
  );
const decrease = () =>
  fireEvent.click(
    screen.getByRole('button', { name: t('lib.numberInput.decreaseAria', { label: 'Width' }) }),
  );

describe('NumberInput', () => {
  it('muestra el valor con dos decimales y el sufijo', () => {
    const { container } = setup({ suffix: 'cm' });
    expect(input().value).toBe('2.00');
    expect(container.textContent).toBe('cm');
  });

  it('sin valor queda vacío con su hueco', () => {
    setup({ value: null, placeholder: 'pt' });
    expect(input().value).toBe('');
    expect(input().placeholder).toBe('pt');
  });

  describe('teclear', () => {
    it.each([
      ['Enter', () => key('Enter')],
      ['salir del campo', () => fireEvent.blur(input())],
    ])('confirma con %s', (_, confirm) => {
      const { onCommit } = setup();
      type('3,5');
      confirm();
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(3.5);
    });

    it('redondea a cuatro decimales y aplica los límites', () => {
      const { onCommit } = setup({ min: 1, max: 5 });
      type('3.123456');
      key('Enter');
      type('0');
      key('Enter');
      type('9');
      key('Enter');
      expect(onCommit.mock.calls).toEqual([[3.1235], [1], [5]]);
    });

    it.each(['2', 'abc', ''])('no confirma «%s»', (value) => {
      const { onCommit } = setup();
      type(value);
      key('Enter');
      expect(onCommit).not.toHaveBeenCalled();
      expect(input().value).toBe('2.00');
    });

    it('sin tocar no confirma', () => {
      const { onCommit } = setup({ value: null });
      fireEvent.blur(input());
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('en estado mixto confirma también el cero', () => {
      const { onCommit } = setup({ value: null });
      type('0');
      key('Enter');
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(0);
    });

    it('Escape descarta', () => {
      const { onCommit } = setup();
      type('7');
      key('Escape');
      fireEvent.blur(input());
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  describe('pasos', () => {
    it('botones y flechas suben y bajan un paso', () => {
      const { onCommit } = setup({ step: 0.5 });
      increase();
      decrease();
      key('ArrowUp');
      key('ArrowDown');
      expect(onCommit.mock.calls).toEqual([[2.5], [1.5], [2.5], [1.5]]);
    });

    it('parten de lo tecleado', () => {
      const { onCommit } = setup({ step: 1 });
      type('10');
      increase();
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(11);
    });

    it('con un borrador inválido parten del valor', () => {
      const { onCommit } = setup({ step: 1 });
      type('x');
      increase();
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(3);
    });

    it('sin valor parten del mínimo, o de cero', () => {
      const { onCommit } = setup({ value: null, min: 4, step: 1 });
      increase();
      expect(onCommit).toHaveBeenCalledWith(5);
    });

    it('sin valor ni mínimo parten de cero', () => {
      const { onCommit } = setup({ value: null, step: 1 });
      increase();
      expect(onCommit).toHaveBeenCalledWith(1);
    });

    it('en el límite no confirman', () => {
      const { onCommit } = setup({ min: 2, max: 2 });
      increase();
      decrease();
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  describe('arrastre', () => {
    let frames: FrameRequestCallback[] = [];

    beforeEach(() => {
      frames = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const pointer = (
      target: Element | Window,
      type: string,
      clientX: number,
      clientY: number,
      button = 0,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button }),
      );
    };
    const down = (button = 0) => pointer(input(), 'pointerdown', 100, 100, button);
    const move = (x: number, y: number) => pointer(window, 'pointermove', x, y);
    const up = (x: number, y: number) => pointer(window, 'pointerup', x, y);
    const runFrames = () => {
      for (const frame of frames.splice(0)) frame(0);
    };

    it.each<[string, Partial<NumberInputProps>, [number, number], number]>([
      ['en y, hacia arriba aumenta', {}, [100, 80], 4],
      ['en y sin invertir, hacia abajo aumenta', { invert: false }, [100, 120], 4],
      ['en x, hacia la derecha aumenta', { axis: 'x' }, [130, 100], 5],
      ['respeta el máximo', { max: 2.5 }, [100, 0], 2.5],
      ['respeta el mínimo', { min: 1.5 }, [100, 200], 1.5],
    ])('%s', (_, props, [x, y], expected) => {
      const { onCommit } = setup(props);
      down();
      move(x, y);
      expect(input().value).toBe(expected.toFixed(2));
      up(x, y);
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(expected);
    });

    it('previsualiza una vez por fotograma con el último valor', () => {
      const { onPreview } = setup();
      down();
      move(100, 90);
      move(100, 80);
      expect(frames).toHaveLength(1);
      runFrames();
      expect(onPreview).toHaveBeenCalledExactlyOnceWith(4);
    });

    it('al confirmar no revierte la vista previa', () => {
      const { onPreview } = setup();
      down();
      move(100, 80);
      runFrames();
      up(100, 80);
      expect(onPreview).not.toHaveBeenCalledWith(null);
    });

    it('Escape cancela y revierte la vista previa', () => {
      const { onCommit, onPreview } = setup();
      down();
      move(100, 80);
      runFrames();
      fireEvent.keyDown(window, { key: 'Escape' });
      up(100, 80);
      expect(onCommit).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenLastCalledWith(null);
      expect(input().value).toBe('2.00');
    });

    it('otra tecla no cancela', () => {
      const { onCommit } = setup();
      down();
      move(100, 80);
      fireEvent.keyDown(window, { key: 'a' });
      up(100, 80);
      expect(onCommit).toHaveBeenCalledOnce();
    });

    it('volver al valor inicial no confirma y revierte', () => {
      const { onCommit, onPreview } = setup();
      down();
      move(100, 80);
      runFrames();
      move(100, 100);
      up(120, 100);
      expect(onCommit).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenLastCalledWith(null);
    });

    it('un clic sin arrastre pone el foco para teclear', () => {
      const { onCommit, onPreview } = setup();
      down();
      up(101, 101);
      expect(document.activeElement).toBe(input());
      expect(onCommit).not.toHaveBeenCalled();
      expect(onPreview).not.toHaveBeenCalled();
    });

    it.each<[string, Partial<NumberInputProps>, number]>([
      ['deshabilitado', { disabled: true }, 0],
      ['sin valor', { value: null }, 0],
      ['con el botón derecho', {}, 2],
    ])('%s no empieza', (_, props, button) => {
      const { onCommit } = setup(props);
      down(button);
      move(100, 50);
      up(100, 50);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('con el foco puesto el arrastre es selección de texto', () => {
      const { onCommit } = setup();
      fireEvent.focus(input());
      down();
      move(100, 50);
      up(100, 50);
      expect(onCommit).not.toHaveBeenCalled();
    });
  });
});
