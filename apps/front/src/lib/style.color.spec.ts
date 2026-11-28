import { afterEach, describe, expect, it, vi } from 'vitest';
import { contrastColor, paintColor, toHexColor, toPt } from './style';

const DARK = '#111827';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('paintColor', () => {
  it.each([undefined, '', '=Fields!C.Value'])('«%s» usa el defecto', (value) => {
    expect(paintColor(value, 'red')).toBe('red');
  });

  it('pregunta al navegador si entiende el color', () => {
    const supports = vi.fn((property: string, value: string) => value === 'Silver');
    vi.stubGlobal('CSS', { supports });
    expect(paintColor('Silver', 'red')).toBe('Silver');
    expect(paintColor('nope', 'red')).toBe('red');
    expect(supports).toHaveBeenCalledWith('color', 'nope');
  });

  it.each([
    ['sin CSS', undefined],
    ['sin `CSS.supports`', {}],
  ])('%s se fía del valor', (_, css) => {
    vi.stubGlobal('CSS', css);
    expect(paintColor('nope', 'red')).toBe('nope');
  });
});

describe('toHexColor', () => {
  /** Canvas que normaliza como el navegador; lo desconocido se ignora. */
  function stubCanvas(table: Record<string, string>, context = true) {
    let fill = '';
    const getContext = vi.fn(() =>
      context
        ? {
            get fillStyle() {
              return fill;
            },
            set fillStyle(value: string) {
              if (value.startsWith('#000000')) fill = '#000000';
              else if (value in table) fill = table[value]!;
            },
          }
        : null,
    );
    const createElement = vi.fn(() => ({ getContext }));
    vi.stubGlobal('document', { createElement });
    return { createElement, getContext };
  }

  it('un hex de seis cifras no necesita canvas', () => {
    const { createElement } = stubCanvas({});
    expect(toHexColor('#AbCdEf', '#000001')).toBe('#AbCdEf');
    expect(createElement).not.toHaveBeenCalled();
  });

  it('convierte un nombre con el canvas', () => {
    const { createElement, getContext } = stubCanvas({ Silver: '#c0c0c0' });
    expect(toHexColor('Silver', '#000001')).toBe('#c0c0c0');
    expect(createElement).toHaveBeenCalledWith('canvas');
    expect(getContext).toHaveBeenCalledWith('2d');
  });

  it('lo que el canvas no entiende queda en negro', () => {
    stubCanvas({});
    expect(toHexColor('nope', '#000001')).toBe('#000000');
  });

  it.each([
    ['rgb(255, 128, 0)', '#ff8000'],
    ['rgba(1,2,3,0.5)', '#010203'],
    ['rgb(10,  200,   100)', '#0ac864'],
  ])('pasa «%s» a %s', (normalized, hex) => {
    stubCanvas({ c: normalized });
    expect(toHexColor('c', '#000001')).toBe(hex);
  });

  it.each(['x rgb(1,2,3)', 'hsl(1,2%,3%)', '#abc', 'x#aabbcc', '#aabbccdd'])(
    'una normalización ilegible («%s») usa el defecto',
    (normalized) => {
      stubCanvas({ c: normalized });
      expect(toHexColor('c', '#000001')).toBe('#000001');
    },
  );

  it.each(['x#aabbcc', '#aabbccdd'])('«%s» no es un hex válido por sí solo', (value) => {
    stubCanvas({ [value]: '#123456' });
    expect(toHexColor(value, '#000001')).toBe('#123456');
  });

  it('sin contexto 2D usa el defecto', () => {
    stubCanvas({}, false);
    expect(toHexColor('Silver', '#000001')).toBe('#000001');
  });

  it('sin documento usa el defecto', () => {
    vi.stubGlobal('document', undefined);
    expect(toHexColor('Silver', '#000001')).toBe('#000001');
  });
});

describe('contrastColor', () => {
  it.each([
    ['#000000', '#ffffff'],
    ['#ffffff', DARK],
    // La frontera de luminancia (0,179) cae entre estos dos grises.
    ['#757575', '#ffffff'],
    ['#767676', DARK],
    // Cada canal pesa distinto.
    ['#ff0000', DARK],
    ['#0000ff', '#ffffff'],
    ['#00ff00', DARK],
    ['#00007f', '#ffffff'],
  ])('sobre %s el texto es %s', (background, text) => {
    expect(contrastColor(background)).toBe(text);
  });

  it.each(['black', 'x#000000', '#000000ff', '#000'])('«%s» cae al texto oscuro', (value) => {
    expect(contrastColor(value)).toBe(DARK);
  });
});

describe('toPt', () => {
  it.each([
    [{ value: 2.54, unit: 'cm' as const }, 72],
    [{ value: 1, unit: 'in' as const }, 72],
  ])('%o son %d pt', (length, points) => {
    expect(toPt(length)).toBeCloseTo(points);
  });
});
