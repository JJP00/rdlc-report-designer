import type { ItemDto, ProjectionDto, ScopeRef, TablixDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { makeProjection } from './bench';
import {
  collectIds,
  countItems,
  findItem,
  findItemInList,
  findItemScope,
  findParentItemId,
  findSiblings,
  flattenItems,
  formatKinds,
  isCellContent,
  patchItem,
  scopeInsideItem,
  sortByZIndex,
  tablixHeaderItems,
  toCm,
} from './projection';

/**
 * Un árbol con un item en **cada** sitio posible: las tres bandas, rectángulos
 * anidados, celdas (con huecos y `ColSpan`), cabeceras, esquina y contenedores
 * dentro de todos ellos.
 */
const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string) => ({ id, top: cm(0), left: cm(0), width: cm(1), height: cm(1) });
const text = (id: string): ItemDto => ({ ...box(id), kind: 'textbox', paragraphs: [] });
const rect = (id: string, ...children: ItemDto[]): ItemDto => ({
  ...box(id),
  kind: 'rectangle',
  children,
});

const table: TablixDto = {
  ...box('table'),
  kind: 'tablix',
  body: {
    columns: [cm(1), cm(1), cm(1), cm(1)],
    rows: [
      { height: cm(1), cells: [{ content: null, colSpan: 2 }, { content: text('c02') }] },
      {
        height: cm(1),
        cells: [
          { content: null },
          { content: rect('cellRect', text('inCellA'), text('inCellB')) },
          { content: text('c12') },
        ],
      },
    ],
  },
  rowHierarchy: [],
  columnHierarchy: [],
  headers: {
    offset: { top: cm(1), left: cm(1) },
    columns: [{ size: cm(1), cells: [null, rect('colHead', text('inColHead'))] }],
    rows: [{ size: cm(1), cells: [text('rowHead')] }],
    corner: [[null, text('corner')]],
  },
};

function tree(): ProjectionDto {
  const base = makeProjection(0);
  const region = (items: ItemDto[]) => ({ width: cm(19), height: cm(5), items });
  return {
    ...base,
    page: {
      ...base.page,
      header: region([text('h1'), rect('hRect', text('hChild'))]),
      body: region([rect('outer', text('first'), rect('inner', text('deep'))), table]),
      footer: region([text('f1')]),
    },
  };
}

const ALL = [
  'h1',
  'hRect',
  'hChild',
  'outer',
  'first',
  'inner',
  'deep',
  'table',
  'c02',
  'cellRect',
  'inCellA',
  'inCellB',
  'c12',
  'colHead',
  'inColHead',
  'rowHead',
  'corner',
  'f1',
];

const body: ScopeRef = { kind: 'body' };
const inRect = (id: string): ScopeRef => ({ kind: 'rectangle', id });
const inCell = (row: number, col: number): ScopeRef => ({
  kind: 'tablixCell',
  id: 'table',
  row,
  col,
});

describe('recorrido', () => {
  it('aplana en orden de documento, cabeceras tras las celdas', () => {
    expect(flattenItems(tree()).map((item) => item.id)).toEqual(ALL);
    expect([...collectIds(tree())]).toEqual(ALL);
  });

  it('reúne las cabeceras sin huecos: columnas, filas y esquina', () => {
    expect(tablixHeaderItems(table).map((item) => item.id)).toEqual([
      'colHead',
      'rowHead',
      'corner',
    ]);
    expect(tablixHeaderItems({ ...table, headers: undefined })).toEqual([]);
  });

  it.each(ALL)('encuentra «%s» en el árbol y en una lista', (id) => {
    const projection = tree();
    expect(findItem(projection, id)?.id).toBe(id);
    const all = [
      ...projection.page.header.items,
      ...projection.page.body.items,
      ...projection.page.footer.items,
    ];
    expect(findItemInList(all, id)?.id).toBe(id);
  });

  it('un id que no existe no se encuentra', () => {
    expect(findItem(tree(), 'ghost')).toBeUndefined();
    expect(findItemInList(tree().page.body.items, 'ghost')).toBeUndefined();
  });

  it('cuenta por tipo y lo resume', () => {
    const counts = countItems(tree());
    expect(counts).toEqual({ total: 18, byKind: { textbox: 12, rectangle: 5, tablix: 1 } });
    expect(formatKinds({ textbox: 12, tablix: 1 })).toBe('12 textbox, 1 tablix');
  });
});

describe('jerarquía', () => {
  it.each<[string, string | undefined]>([
    ['h1', undefined],
    ['hChild', 'hRect'],
    ['outer', undefined],
    ['first', 'outer'],
    ['inner', 'outer'],
    ['deep', 'inner'],
    ['c02', 'table'],
    ['cellRect', 'table'],
    ['inCellB', 'cellRect'],
    ['c12', 'table'],
    ['colHead', 'table'],
    ['inColHead', 'colHead'],
    ['rowHead', 'table'],
    ['corner', 'table'],
    ['f1', undefined],
    ['ghost', undefined],
  ])('el contenedor de «%s» es %s', (id, parent) => {
    expect(findParentItemId(tree(), id)).toBe(parent);
  });

  it.each<[string, ScopeRef | undefined]>([
    ['h1', { kind: 'pageHeader' }],
    ['hChild', inRect('hRect')],
    ['table', body],
    ['deep', inRect('inner')],
    // La columna es la de la rejilla: cuenta los `ColSpan` y los huecos.
    ['c02', inCell(0, 2)],
    ['cellRect', inCell(1, 1)],
    ['c12', inCell(1, 2)],
    ['inCellA', inRect('cellRect')],
    ['colHead', undefined],
    ['rowHead', undefined],
    ['f1', { kind: 'pageFooter' }],
    ['ghost', undefined],
  ])('«%s» vive en %o', (id, scope) => {
    expect(findItemScope(tree(), id)).toEqual(scope);
  });

  it.each<[string, string[] | undefined]>([
    ['h1', ['h1', 'hRect']],
    ['first', ['first', 'inner']],
    ['table', ['outer', 'table']],
    ['f1', ['f1']],
    ['c12', ['c12']],
    ['inCellB', ['inCellA', 'inCellB']],
    ['rowHead', undefined],
    ['ghost', undefined],
  ])('hermanos de «%s»: %j', (id, siblings) => {
    expect(findSiblings(tree(), id)?.map((item) => item.id)).toEqual(siblings);
  });

  it.each(ALL)('es contenido de celda solo lo que cuelga directo de ella: «%s»', (id) => {
    expect(isCellContent(tree(), id)).toBe(
      ['c02', 'cellRect', 'c12', 'colHead', 'rowHead', 'corner'].includes(id),
    );
  });

  it.each<[ScopeRef, string, boolean]>([
    [{ kind: 'body' }, 'outer', false],
    [{ kind: 'pageHeader' }, 'hRect', false],
    [{ kind: 'pageFooter' }, 'f1', false],
    [inRect('outer'), 'outer', true],
    [inRect('inner'), 'outer', true],
    [inRect('outer'), 'inner', false],
    [inRect('cellRect'), 'table', true],
    [inCell(0, 0), 'table', true],
    [inRect('hRect'), 'outer', false],
  ])('%o está dentro de %s: %s', (scope, id, inside) => {
    expect(scopeInsideItem(tree(), scope, id)).toBe(inside);
  });

  it('una banda nunca está dentro de un item, aunque compartan nombre', () => {
    for (const kind of ['body', 'pageHeader', 'pageFooter'] as const) {
      expect(scopeInsideItem(tree(), { kind, id: 'outer' } as unknown as ScopeRef, 'outer')).toBe(
        false,
      );
    }
  });
});

describe('patchItem', () => {
  const patched = (id: string) => patchItem(tree(), id, { zIndex: 9 });

  it.each(ALL)('parchea «%s» sin tocar el original', (id) => {
    const original = tree();
    const snapshot = structuredClone(original);
    const next = patchItem(original, id, { zIndex: 9 });
    expect(findItem(next, id)?.zIndex).toBe(9);
    expect(flattenItems(next).filter((item) => item.zIndex === 9)).toHaveLength(1);
    expect(flattenItems(next).map((item) => item.id)).toEqual(ALL);
    expect(original).toEqual(snapshot);
  });

  it('con un id que no existe devuelve la misma proyección', () => {
    const original = tree();
    expect(patchItem(original, 'ghost', { zIndex: 9 })).toBe(original);
  });

  it.each([
    ['h1', ['body', 'footer']],
    ['deep', ['header', 'footer']],
    ['f1', ['header', 'body']],
  ] as const)('al parchear «%s» conserva las otras bandas', (id, untouched) => {
    const original = tree();
    const next = patchItem(original, id, { zIndex: 9 });
    for (const key of untouched) expect(next.page[key]).toBe(original.page[key]);
  });

  /** Tabla de la proyección parcheada y de la original. */
  const tables = (id: string) => {
    const original = tree();
    const next = patchItem(original, id, { zIndex: 9 });
    return {
      before: findItem(original, 'table') as TablixDto,
      after: findItem(next, 'table') as TablixDto,
    };
  };

  it.each(['c02', 'inCellA'])('una celda («%s») no recrea las cabeceras', (id) => {
    const { before, after } = tables(id);
    expect(after.headers).toBe(before.headers);
    expect(after.body).not.toBe(before.body);
    expect(after.body.columns).toBe(before.body.columns);
  });

  it('solo recrea la fila tocada', () => {
    const { before, after } = tables('c02');
    expect(after.body.rows[1]).toBe(before.body.rows[1]);
    expect(after.body.rows[0]!.cells[0]).toBe(before.body.rows[0]!.cells[0]);
  });

  it.each([
    ['inColHead', 'columns'],
    ['rowHead', 'rows'],
    ['corner', 'corner'],
  ] as const)('una cabecera («%s») conserva el cuerpo y las otras partes', (id, part) => {
    const { before, after } = tables(id);
    expect(after.body).toBe(before.body);
    expect(after.headers!.offset).toBe(before.headers!.offset);
    for (const other of ['columns', 'rows', 'corner'] as const) {
      if (other === part) expect(after.headers![other]).not.toBe(before.headers![other]);
      else expect(after.headers![other]).toBe(before.headers![other]);
    }
  });

  it('fuera de la tabla, la tabla es la misma', () => {
    const { before, after } = tables('first');
    expect(after).toBe(before);
  });

  it('una tabla sin cabeceras no las estrena', () => {
    const base = tree();
    const bare = {
      ...base,
      page: {
        ...base.page,
        body: { ...base.page.body, items: [{ ...table, headers: undefined } as ItemDto] },
      },
    };
    const next = patchItem(bare, 'c02', { zIndex: 9 });
    expect((findItem(next, 'table') as TablixDto).headers).toBeUndefined();
    expect(patchItem(bare, 'ghost', {})).toBe(bare);
  });

  it('parchear el item mismo sustituye solo sus claves', () => {
    expect(findItem(patched('table'), 'table')).toMatchObject({ kind: 'tablix', zIndex: 9 });
  });
});

describe('orden y unidades', () => {
  it('ordena por ZIndex y, a igualdad, por el orden del XML', () => {
    const items = [
      { ...text('a'), zIndex: 2 },
      text('b'),
      { ...text('c'), zIndex: 0 },
      { ...text('d'), zIndex: 2 },
      { ...text('e'), zIndex: -1 },
    ];
    expect(sortByZIndex(items).map((item) => item.id)).toEqual(['e', 'b', 'c', 'a', 'd']);
    expect(items[0]!.id).toBe('a');
  });

  it.each([
    [{ value: 2, unit: 'cm' as const }, 2],
    [{ value: 20, unit: 'mm' as const }, 2],
    [{ value: 1, unit: 'in' as const }, 2.54],
    [{ value: 72, unit: 'pt' as const }, 2.54],
  ])('%o son %d cm', (length, expected) => {
    expect(toCm(length)).toBeCloseTo(expected);
  });
});
