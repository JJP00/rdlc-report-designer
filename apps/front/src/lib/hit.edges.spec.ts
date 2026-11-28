import type { ItemDto, TablixDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { hitTestItems, type HitOptions } from './hit';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string, left: number, top: number, width: number, height: number) => ({
  id,
  left: cm(left),
  top: cm(top),
  width: cm(width),
  height: cm(height),
});
const text = (id: string, left = 0, top = 0, width = 1, height = 1): ItemDto => ({
  ...box(id, left, top, width, height),
  kind: 'textbox',
  paragraphs: [],
});
const body = { kind: 'body' } as const;

describe('bordes de un item', () => {
  const items = [text('a', 1, 2, 3, 4)];
  const hit = (x: number, y: number) => hitTestItems(items, { x, y }, body).item?.id;

  it.each([
    [1, 2],
    [4, 6],
    [1, 6],
    [4, 2],
  ])('el borde (%d, %d) cuenta', (x, y) => {
    expect(hit(x, y)).toBe('a');
  });

  it.each([
    [0.99, 3],
    [4.01, 3],
    [2, 1.99],
    [2, 6.01],
  ])('(%d, %d) queda fuera', (x, y) => {
    expect(hit(x, y)).toBeUndefined();
  });
});

describe('anillo del borde del Tablix', () => {
  // En el origen: las coordenadas relativas son las del punto, sin redondeos.
  const table: TablixDto = {
    ...box('t', 0, 0, 5, 2),
    kind: 'tablix',
    body: {
      columns: [cm(2), cm(3)],
      rows: [
        { height: cm(1), cells: [{ content: null }, { content: null }] },
        { height: cm(1), cells: [{ content: null }, { content: null }] },
      ],
    },
    rowHierarchy: [],
    columnHierarchy: [],
  };
  const OUT = 4 / (96 / 2.54);
  const IN = 1 / (96 / 2.54);
  const hit = (x: number, y: number, options: HitOptions = { tablixBorder: true }) => {
    const result = hitTestItems([table], { x, y }, body, options);
    if (result.scope.kind === 'tablixCell') return 'celda';
    return result.item ? 'borde' : 'vacío';
  };

  it.each([
    ['izquierdo, límite exterior', -OUT, 1],
    ['izquierdo, límite interior', IN, 1],
    ['derecho, límite exterior', 5 + OUT, 1],
    ['derecho, límite interior', 5 - IN, 1],
    ['superior, límite exterior', 2.5, -OUT],
    ['superior, límite interior', 2.5, IN],
    ['inferior, límite exterior', 2.5, 2 + OUT],
    ['inferior, límite interior', 2.5, 2 - IN],
  ])('borde %s', (_, x, y) => {
    expect(hit(x, y)).toBe('borde');
  });

  it.each([
    [-OUT - 0.001, 1],
    [5 + OUT + 0.001, 1],
    [2.5, -OUT - 0.001],
    [2.5, 2 + OUT + 0.001],
  ])('más allá del anillo (%d, %d) no hay nada', (x, y) => {
    expect(hit(x, y)).toBe('vacío');
  });

  it.each([
    [IN + 0.001, 1],
    [5 - IN - 0.001, 1],
    [2.5, IN + 0.001],
    [2.5, 2 - IN - 0.001],
    [0.06, 1],
  ])('por dentro del anillo (%d, %d) manda la celda', (x, y) => {
    expect(hit(x, y)).toBe('celda');
  });

  it('el borde se inserta en el contenedor, con el punto sin trasladar', () => {
    expect(hitTestItems([table], { x: 0, y: 1 }, body, { tablixBorder: true })).toEqual({
      item: table,
      scope: body,
      index: 1,
      point: { x: 0, y: 1 },
    });
  });

  it.each([{}, { tablixBorder: false }])('sin la opción %o el borde es celda', (options) => {
    expect(hit(0, 1, options)).toBe('celda');
    expect(hit(-OUT, 1, options)).toBe('vacío');
  });

  it('el punto en la celda es relativo a ella', () => {
    expect(hitTestItems([table], { x: 2.5, y: 1.25 }, body).point).toEqual({ x: 0.5, y: 0.25 });
  });
});

describe('cabeceras y esquina', () => {
  // Banda de columna (alto 1) y de fila (ancho 2): la rejilla empieza en (2, 1).
  const table: TablixDto = {
    ...box('t', 10, 20, 11, 3),
    kind: 'tablix',
    body: {
      columns: [cm(3), cm(3), cm(3)],
      rows: [{ height: cm(2), cells: [{ content: null }, { content: null }, { content: null }] }],
    },
    rowHierarchy: [],
    columnHierarchy: [],
    headers: {
      offset: { top: cm(1), left: cm(2) },
      columns: [
        {
          size: cm(1),
          cells: [text('full', 8, 0, 3, 1), null],
          members: [
            { path: [1], start: 2, span: 1 },
            { path: [0], start: 0, span: 1 },
          ],
        },
      ],
      rows: [{ size: cm(2), cells: [text('loose', 0, 1, 2, 1)] }],
      corner: [[null]],
    },
  };
  const hit = (x: number, y: number) => hitTestItems([table], { x: 10 + x, y: 20 + y }, body);

  it('en una cabecera ocupada el scope es el hueco y el punto, relativo a él', () => {
    const result = hit(9, 0.25);
    expect(result.item?.id).toBe('full');
    expect(result.scope).toEqual({ kind: 'tablixHeader', id: 't', axis: 'column', path: [1] });
    expect(result.point).toEqual({ x: 1, y: 0.25 });
    expect(result).toMatchObject({ index: 0, slot: { width: 3, height: 1 } });
  });

  it('un contenido de cabecera sin hueco conocido se trata como item', () => {
    expect(hit(1, 2)).toEqual({
      item: table.headers!.rows[0]!.cells[0],
      scope: body,
      index: 1,
      point: { x: 11, y: 22 },
    });
  });

  it.each([
    [2, 0],
    [5, 1],
    [2.5, 1],
    [4, 0.5],
  ])('el hueco vacío incluye (%d, %d)', (x, y) => {
    const result = hit(x, y);
    expect(result.item).toBeUndefined();
    expect(result.scope).toEqual({ kind: 'tablixHeader', id: 't', axis: 'column', path: [0] });
    expect(result.point).toEqual({ x: x - 2, y });
  });

  it('la esquina vacía es un destino', () => {
    expect(hit(1, 0.5)).toEqual({
      scope: { kind: 'tablixCorner', id: 't', row: 0, col: 0 },
      index: 0,
      point: { x: 1, y: 0.5 },
      slot: { width: 2, height: 1 },
    });
  });

  it('bajo las cabeceras manda la rejilla', () => {
    expect(hit(3, 2).scope).toEqual({ kind: 'tablixCell', id: 't', row: 0, col: 0 });
  });

  it('en la banda de fila sin miembros, donde no hay contenido manda la tabla', () => {
    expect(hit(1, 2.5)).toEqual({ item: table, scope: body, index: 1, point: { x: 11, y: 22.5 } });
  });
});
