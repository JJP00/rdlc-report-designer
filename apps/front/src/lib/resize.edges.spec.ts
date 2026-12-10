import { describe, expect, it } from 'vitest';
import {
  computeResize,
  MIN_SIZE_CM,
  resizeBoundary,
  resizeBoundaryTo,
  type BoxCm,
  type ResizeInput,
} from './resize';

const bounds = { width: 10, height: 10 };
const resize = (start: BoxCm, handle: ResizeInput['handle'], extra: Partial<ResizeInput> = {}) =>
  computeResize({ start, handle, dxCm: 0, dyCm: 0, snap: false, snapCm: 0.5, ...extra });
const box = (left: number, top: number, width = 3, height = 3): BoxCm => ({
  left,
  top,
  width,
  height,
});

describe('computeResize: tamaño mínimo e imán', () => {
  it.each<[ResizeInput['handle'], Partial<ResizeInput>, BoxCm]>([
    ['e', { dxCm: -5 }, box(2, 2, MIN_SIZE_CM, 3)],
    ['w', { dxCm: 5 }, box(5 - MIN_SIZE_CM, 2, MIN_SIZE_CM, 3)],
    ['s', { dyCm: -5 }, box(2, 2, 3, MIN_SIZE_CM)],
    ['n', { dyCm: 5 }, box(2, 5 - MIN_SIZE_CM, 3, MIN_SIZE_CM)],
  ])('%s al cruzarse ancla el borde que no se arrastra', (handle, extra, expected) => {
    expect(resize(box(2, 2), handle, extra)).toEqual(expected);
  });

  it.each<[ResizeInput['handle'], BoxCm]>([
    ['se', box(1.2, 1.3, 3, 3)],
    ['sw', box(1, 1.3, 3, 3)],
    ['ne', box(1.2, 1.5, 3, 3)],
    ['nw', box(1, 1.5, 3, 3)],
  ])('%s solo imanta la posición de los bordes que mueve', (handle, expected) => {
    expect(resize(box(1.2, 1.3, 3.1, 2.9), handle, { snap: true })).toEqual(expected);
  });
});

describe('computeResize: dentro de la región', () => {
  it.each<[string, BoxCm, ResizeInput['handle'], Partial<ResizeInput>, BoxCm]>([
    ['este que desborda se recorta sin mover el origen', box(8, 1), 'e', {}, box(8, 1, 2, 3)],
    ['sur que desborda se recorta sin mover el origen', box(1, 8), 's', {}, box(1, 8, 3, 2)],
    [
      'oeste que arrastra un desborde mueve el origen',
      box(8, 1),
      'w',
      { dxCm: 0.5 },
      box(7.5, 1, 2.5, 3),
    ],
    [
      'norte que arrastra un desborde mueve el origen',
      box(1, 8),
      'n',
      { dyCm: 0.5 },
      box(1, 7.5, 3, 2.5),
    ],
    ['oeste dentro de la región no se toca', box(2, 1), 'w', { dxCm: 1 }, box(3, 1, 2, 3)],
    ['norte dentro de la región no se toca', box(1, 2), 'n', { dyCm: 1 }, box(1, 3, 3, 2)],
    [
      'oeste que se sale por la izquierda se recorta',
      box(1, 1),
      'w',
      { dxCm: -2 },
      box(0, 1, 4, 3),
    ],
    ['norte que se sale por arriba se recorta', box(1, 1), 'n', { dyCm: -2 }, box(1, 0, 3, 4)],
    ['este con origen negativo solo lo devuelve', box(-1, 1), 'e', {}, box(0, 1, 3, 3)],
    ['sur con origen negativo solo lo devuelve', box(1, -1), 's', {}, box(1, 0, 3, 3)],
    ['origen fuera a lo ancho deja el mínimo', box(11, 1), 'e', {}, box(11, 1, MIN_SIZE_CM, 3)],
    ['origen fuera a lo alto deja el mínimo', box(1, 11), 's', {}, box(1, 11, 3, MIN_SIZE_CM)],
    ['el tirador horizontal no recorta el alto', box(1, 9), 'e', {}, box(1, 9, 3, 3)],
    ['el tirador vertical no recorta el ancho', box(9, 1), 's', {}, box(9, 1, 3, 3)],
    ['el tirador horizontal no sube un alto negativo', box(1, -1), 'w', {}, box(1, -1, 3, 3)],
  ])('%s', (_, start, handle, extra, expected) => {
    expect(resize(start, handle, { bounds, ...extra })).toEqual(expected);
  });

  it('un recorte nunca deja menos que el mínimo', () => {
    expect(resize(box(-5, -5), 'nw', { bounds })).toEqual(box(0, 0, MIN_SIZE_CM, MIN_SIZE_CM));
  });
});

describe('computeResize: anidados (sin límites)', () => {
  it.each<[ResizeInput['handle'], BoxCm, BoxCm]>([
    ['w', box(-1, 1), box(0, 1, 2, 3)],
    ['e', box(-1, 1), box(0, 1, 3, 3)],
    ['n', box(1, -1), box(1, 0, 3, 2)],
    ['s', box(1, -1), box(1, 0, 3, 3)],
    ['w', box(-5, 1), box(0, 1, MIN_SIZE_CM, 3)],
    ['n', box(1, -5), box(1, 0, 3, MIN_SIZE_CM)],
  ])('%s sobre %o no sale del papel por arriba o la izquierda', (handle, start, expected) => {
    expect(resize(start, handle)).toEqual(expected);
  });

  it('por la derecha y abajo no hay límite', () => {
    expect(resize(box(50, 50), 'se', { dxCm: 1, dyCm: 1 })).toEqual(box(50, 50, 4, 4));
  });
});

describe('fronteras de la rejilla', () => {
  it.each([
    ['cm', 2.54, 3.54],
    ['mm', 25.4, 35.4],
    ['in', 1, 1.3937],
    ['pt', 72, 100.3465],
  ] as const)('%s: suma el desplazamiento en cm y conserva la unidad', (unit, value, expected) => {
    expect(resizeBoundary({ value, unit }, 1, null)).toEqual({ value: expected, unit });
  });

  it.each<[number | null, number]>([
    [0.5, 2.5],
    [0, 2.3],
    [-1, 2.3],
    [null, 2.3],
  ])('con imán %s da %d', (snapCm, expected) => {
    expect(resizeBoundary({ value: 2, unit: 'cm' }, 0.3, snapCm).value).toBe(expected);
  });

  it('imanta a décimas por defecto', () => {
    expect(resizeBoundary({ value: 2, unit: 'cm' }, 0.33).value).toBe(2.3);
  });

  it('un valor absoluto nunca baja del mínimo', () => {
    expect(resizeBoundaryTo({ value: 2, unit: 'mm' }, 0)).toEqual({ value: 0.5, unit: 'mm' });
  });
});
