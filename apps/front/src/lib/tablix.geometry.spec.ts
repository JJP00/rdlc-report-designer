import type { ItemDto, TablixDto, TablixMemberDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { makeProjection } from './bench';
import {
  canMergeSelection,
  cellBoxAt,
  cellSelectionOfContents,
  containerGroupPath,
  findCellAt,
  findOwnerTablix,
  formatIndexList,
  hitSelectionCell,
  isCellInRange,
  isCellSelected,
  isRectangleSelection,
  memberChain,
  memberForLeafGroup,
  rangeCols,
  rangeRows,
  selectedCellContents,
  selectionCells,
  selectionCols,
  selectionCopyCells,
  selectionRows,
  tablixColumnsTree,
  tablixHeaderSlots,
  tablixLayout,
  tablixRowsTree,
  tablixTree,
  type SelectedCell,
} from './tablix';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string) => ({ id, top: cm(0), left: cm(0), width: cm(1), height: cm(1) });
const text = (id: string): ItemDto => ({ ...box(id), kind: 'textbox', paragraphs: [] });
const rect = (id: string, ...children: ItemDto[]): ItemDto => ({
  ...box(id),
  kind: 'rectangle',
  children,
});

const table = (id: string, rows: TablixDto['body']['rows'], extra: Partial<TablixDto> = {}) =>
  ({
    ...box(id),
    kind: 'tablix',
    body: { columns: [cm(1), cm(2), cm(4)], rows },
    rowHierarchy: [],
    columnHierarchy: [],
    ...extra,
  }) satisfies TablixDto;

describe('selección de celdas', () => {
  const selection: SelectedCell = {
    id: 't',
    row: 10,
    col: 3,
    endRow: 11,
    endCol: 4,
    extra: [
      { row: 2, col: 11 },
      { row: 10, col: 3 },
    ],
  };

  it('el rango cuenta filas y columnas, extremos incluidos', () => {
    const range = { row0: 2, row1: 5, col0: 1, col1: 1 };
    expect([rangeRows(range), rangeCols(range)]).toEqual([4, 1]);
  });

  it.each([
    [10, 3, true],
    [11, 4, true],
    [9, 3, false],
    [12, 3, false],
    [10, 2, false],
    [10, 5, false],
  ])('(%i, %i) dentro del rectángulo: %s', (row, col, inside) => {
    expect(isCellInRange({ row, col }, selection)).toBe(inside);
  });

  it.each([
    [2, 11, true],
    [2, 10, false],
    [3, 11, false],
    [11, 4, true],
  ])('(%i, %i) seleccionada: %s', (row, col, selected) => {
    expect(isCellSelected({ row, col }, selection)).toBe(selected);
  });

  it('sin sueltas, fuera del rectángulo no está', () => {
    expect(isCellSelected({ row: 0, col: 0 }, { id: 't', row: 1, col: 1 })).toBe(false);
  });

  it('no repite una suelta que ya estaba en el rectángulo', () => {
    expect(selectionCells(selection)).toHaveLength(5);
  });

  it('filas y columnas salen únicas y en orden numérico', () => {
    expect(selectionRows(selection)).toEqual([2, 10, 11]);
    expect(selectionCols(selection)).toEqual([3, 4, 11]);
  });

  it.each<[SelectedCell, boolean]>([
    [{ id: 't', row: 0, col: 0 }, false],
    [{ id: 't', row: 0, col: 0, endCol: 1 }, true],
    [{ id: 't', row: 0, col: 2, extra: [{ row: 0, col: 1 }] }, true],
    [{ id: 't', row: 0, col: 0, extra: [{ row: 0, col: 2 }] }, false],
    [{ id: 't', row: 0, col: 0, extra: [{ row: 1, col: 1 }] }, false],
    [{ id: 't', row: 0, col: 0, endRow: 1 }, false],
    [{ id: 't', row: 0, col: 10, extra: [{ row: 0, col: 9 }] }, true],
  ])('%j se puede fusionar: %s', (candidate, mergeable) => {
    expect(canMergeSelection(candidate)).toBe(mergeable);
  });

  it('sabe si es un rectángulo completo', () => {
    expect(isRectangleSelection({ id: 't', row: 0, col: 0, endRow: 1, endCol: 1 })).toBe(true);
    expect(isRectangleSelection(selection)).toBe(false);
  });

  it.each([
    [[], ''],
    [[0], '1–1'],
    [[0, 1, 2], '1–3'],
    [[0, 2], '1, 3'],
  ])('%j se etiqueta «%s»', (indexes, label) => {
    expect(formatIndexList(indexes)).toBe(label);
  });

  it('el click derecho conserva la celda de su tabla dentro de la selección', () => {
    const cells = [
      { id: 'otra', row: 10, col: 3 },
      { id: 't', row: 0, col: 0 },
      { id: 't', row: 11, col: 3 },
    ];
    expect(hitSelectionCell(cells, selection)).toBe(cells[2]);
    expect(hitSelectionCell(undefined, selection)).toBeUndefined();
    expect(hitSelectionCell(cells, null)).toBeUndefined();
  });
});

describe('geometría con cabeceras', () => {
  const member = (path: number[], start: number, span: number) => ({ path, start, span });
  const withHeaders = table(
    't',
    [
      { height: cm(0.5), cells: [{ content: text('a') }, { content: null }, { content: null }] },
      { height: cm(1.5), cells: [{ content: null }, { content: null }, { content: null }] },
    ],
    {
      headers: {
        offset: { top: cm(0), left: cm(0) },
        columns: [
          {
            size: cm(10),
            cells: [text('c0'), null],
            members: [member([0], 0, 1), member([1], 1, 2)],
          },
          { size: cm(20), cells: [null], members: [member([1, 0], 2, 1)] },
        ],
        rows: [
          { size: cm(100), cells: [text('r0')], members: [member([0], 0, 2)] },
          { size: cm(200), cells: [], members: [member([0, 0], 1, 1)] },
        ],
        corner: [[text('k'), null]],
      },
    },
  );

  it('las cabeceras desplazan la rejilla y suman al total', () => {
    const layout = tablixLayout(withHeaders);
    expect(layout.offset).toEqual({ x: 300, y: 30 });
    expect([layout.width, layout.height]).toEqual([307, 32]);
    expect(layout.cells.map((cell) => [cell.x, cell.y]).slice(0, 4)).toEqual([
      [300, 30],
      [301, 30],
      [303, 30],
      [300, 30.5],
    ]);
  });

  it('coloca cada hueco de cabecera según su miembro', () => {
    expect(
      tablixHeaderSlots(withHeaders).headers.map((slot) => [
        slot.axis,
        slot.path.join('.'),
        slot.x,
        slot.y,
        slot.width,
        slot.height,
        slot.content?.id ?? null,
      ]),
    ).toEqual([
      ['column', '0', 300, 0, 1, 10, 'c0'],
      ['column', '1', 301, 0, 6, 10, null],
      ['column', '1.0', 303, 10, 4, 20, null],
      ['row', '0', 0, 30, 100, 2, 'r0'],
      ['row', '0.0', 100, 30.5, 200, 1.5, null],
    ]);
  });

  it('la esquina es la cuadrícula de bandas, aunque falten celdas', () => {
    expect(
      tablixHeaderSlots(withHeaders).corners.map((slot) => [
        slot.row,
        slot.col,
        slot.x,
        slot.y,
        slot.width,
        slot.height,
        slot.content?.id ?? null,
      ]),
    ).toEqual([
      [0, 0, 0, 0, 100, 10, 'k'],
      [0, 1, 100, 0, 200, 10, null],
      [1, 0, 0, 10, 100, 20, null],
      [1, 1, 100, 10, 200, 20, null],
    ]);
  });

  it('sin cabeceras no hay huecos', () => {
    expect(tablixHeaderSlots(table('t', []))).toStrictEqual({ headers: [], corners: [] });
  });

  it('una banda sin miembros ocupa sitio pero no ofrece huecos', () => {
    const slots = tablixHeaderSlots(
      table('t', [], {
        headers: {
          offset: { top: cm(0), left: cm(0) },
          columns: [{ size: cm(1), cells: [] }],
          rows: [{ size: cm(1), cells: [] }],
          corner: [],
        },
      }),
    );
    expect(slots.headers).toEqual([]);
    expect(slots.corners).toHaveLength(1);
  });
});

describe('celdas fusionadas', () => {
  // Fila 0: [A (2 columnas)][B]; filas 1–2: [C (2 filas)][D][E] / [·][F][G].
  const merged = table('t', [
    { height: cm(1), cells: [{ content: text('A'), colSpan: 2 }, { content: text('B') }] },
    {
      height: cm(1),
      cells: [{ content: text('C'), rowSpan: 2 }, { content: text('D') }, { content: text('E') }],
    },
    { height: cm(1), cells: [{ content: null }, { content: text('F') }, { content: null }] },
  ]);
  const select = (row: number, col: number, endRow = row, endCol = col): SelectedCell => ({
    id: 't',
    row,
    col,
    endRow,
    endCol,
  });
  const ids = (selection: SelectedCell) =>
    selectedCellContents(merged, selection).map((item) => item.id);

  it('el punto cae en su celda, bordes incluidos', () => {
    const at = (x: number, y: number) => findCellAt(merged, x, y)?.content?.id;
    expect(at(0, 0)).toBe('A');
    expect(at(3, 1)).toBe('A');
    expect(at(3.5, 1.5)).toBe('E');
    expect(at(7, 2)).toBe('E');
    expect(at(-0.1, 0.5)).toBeUndefined();
    expect(at(0.5, -0.1)).toBeUndefined();
    expect(at(7.1, 0.5)).toBeUndefined();
    expect(at(0.5, 3.1)).toBeUndefined();
  });

  it('la celda se busca por su ancla exacta', () => {
    expect(cellBoxAt(merged, 1, 1)?.content?.id).toBe('D');
    expect(cellBoxAt(merged, 0, 1)).toBeUndefined();
  });

  it.each<[SelectedCell, string[]]>([
    [select(0, 1), ['A']],
    [select(0, 0, 0, 1), ['A']],
    [select(0, 2), ['B']],
    [select(1, 1), ['D']],
    [select(2, 1), ['F']],
    [select(1, 2), ['E']],
    [select(0, 0, 1, 2), ['A', 'B', 'C', 'D', 'E']],
    [select(2, 2), []],
    [select(9, 9), []],
  ])('el contenido de %j es %j', (selection, expected) => {
    expect(ids(selection)).toEqual(expected);
  });

  it('copia una vez cada fusionada, en orden de lectura', () => {
    expect(
      selectionCopyCells(merged, {
        ...select(1, 1),
        extra: [
          { row: 0, col: 1 },
          { row: 0, col: 0 },
        ],
      }),
    ).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 1 },
    ]);
    expect(selectionCopyCells(merged, select(0, 2, 1, 2))).toEqual([
      { row: 0, col: 2 },
      { row: 1, col: 2 },
    ]);
    expect(selectionCopyCells(merged, select(9, 9))).toEqual([]);
  });
});

describe('contenido ↔ celdas y tabla dueña', () => {
  const inner = table('inner', [
    { height: cm(1), cells: [{ content: null }, { content: text('deep') }] },
  ]);
  const outer = table('outer', [
    {
      height: cm(1),
      cells: [{ content: rect('holder', rect('mid', text('nested'))) }, { content: inner }],
    },
    { height: cm(1), cells: [{ content: null }, { content: text('plain') }] },
  ]);
  const base = makeProjection(1);
  const projection = {
    ...base,
    page: { ...base.page, body: { ...base.page.body, items: [...base.page.body.items, outer] } },
  };

  it.each<[string, string | undefined]>([
    ['outer', 'outer'],
    ['inner', 'inner'],
    ['holder', 'outer'],
    ['nested', 'outer'],
    ['deep', 'inner'],
    ['plain', 'outer'],
    ['Textbox1', undefined],
    ['ghost', undefined],
  ])('la tabla de «%s» es %s', (id, owner) => {
    expect(findOwnerTablix(projection, id)?.id).toBe(owner);
  });

  it('una celda de una tabla anidada contiene lo de dentro', () => {
    const wrapper = table('wrap', [{ height: cm(1), cells: [{ content: rect('r', inner) }] }]);
    const only = {
      ...base,
      page: { ...base.page, body: { ...base.page.body, items: [wrapper] } },
    };
    expect(findOwnerTablix(only, 'deep')?.id).toBe('inner');
  });

  it('convierte contenidos en selección de celdas', () => {
    expect(cellSelectionOfContents(projection, ['plain', 'holder'])).toStrictEqual({
      id: 'outer',
      row: 1,
      col: 1,
      extra: [{ row: 0, col: 0 }],
    });
    expect(cellSelectionOfContents(projection, ['deep'])).toStrictEqual({
      id: 'inner',
      row: 0,
      col: 1,
    });
  });

  it.each<[string[]]>([[[]], [['nested']], [['plain', 'Textbox1']], [['plain', 'deep']]])(
    'con %j no hay selección de celdas',
    (ids) => {
      expect(cellSelectionOfContents(projection, ids)).toBeNull();
    },
  );
});

describe('jerarquía de filas y columnas', () => {
  const node = (
    path: number[],
    children: TablixMemberDto[] = [],
    extra: Partial<TablixMemberDto> = {},
  ): TablixMemberDto => ({ path, children, total: 'none', ...extra });

  // 0: estática · 1: grupo «g» [1.0: grupo hoja «h» · 1.1: grupo «i» [hoja]] · 2: estática
  const hierarchy = [
    node([0]),
    node(
      [1],
      [
        node([1, 0], [], { expression: '=h', hidden: false }),
        node([1, 1], [node([1, 1, 0])], { expression: '=i' }),
      ],
      { expression: '=g', total: 'after', hidden: '=x' },
    ),
    node([2]),
  ];
  const grouped = table('t', [], { rowHierarchy: hierarchy });

  it('aplana el árbol con profundidad, hojas y opciones', () => {
    expect(tablixTree(hierarchy).map(({ member: _, ...entry }) => entry)).toStrictEqual([
      { kind: 'row', depth: 0, path: [0], leafStart: 0, leafEnd: 0, total: 'none', index: 0 },
      {
        kind: 'group',
        depth: 0,
        path: [1],
        leafStart: 1,
        leafEnd: 2,
        total: 'after',
        expression: '=g',
        hidden: '=x',
      },
      {
        kind: 'group',
        depth: 1,
        path: [1, 0],
        leafStart: 1,
        leafEnd: 1,
        total: 'none',
        expression: '=h',
        hidden: false,
        index: 1,
      },
      {
        kind: 'group',
        depth: 1,
        path: [1, 1],
        leafStart: 2,
        leafEnd: 2,
        total: 'none',
        expression: '=i',
      },
      { kind: 'row', depth: 2, path: [1, 1, 0], leafStart: 2, leafEnd: 2, total: 'none', index: 2 },
      { kind: 'row', depth: 0, path: [2], leafStart: 3, leafEnd: 3, total: 'none', index: 3 },
    ]);
  });

  it('un contenedor sin expresión también es un grupo', () => {
    expect(tablixTree([node([0], [node([0, 0])])])[0]!.kind).toBe('group');
  });

  it.each([
    ['filas', tablixRowsTree, 2],
    ['columnas', tablixColumnsTree, 3],
  ] as const)('sin jerarquía, las %s son hojas sueltas', (_, tree, count) => {
    const bare = table('t', [
      { height: cm(1), cells: [] },
      { height: cm(1), cells: [] },
    ]);
    expect(tree(bare)).toStrictEqual(
      Array.from({ length: count }, (__, index) => ({
        kind: 'row',
        depth: 0,
        path: [index],
        member: { path: [index], total: 'none', children: [] },
        total: 'none',
        index,
        leafStart: index,
        leafEnd: index,
      })),
    );
  });

  it('con jerarquía manda ella', () => {
    expect(tablixRowsTree(grouped)).toHaveLength(6);
    const columns = table('t', [], { columnHierarchy: [node([0])] });
    expect(tablixColumnsTree(columns)).toHaveLength(1);
    expect(tablixColumnsTree(columns)[0]!.member).toBe(columns.columnHierarchy[0]);
  });

  const paths = (chain: TablixMemberDto[] | undefined) =>
    chain?.map((entry) => entry.path.join('.'));

  it.each<[number, string[] | undefined]>([
    [0, ['0']],
    [1, ['1', '1.0']],
    [2, ['1', '1.1', '1.1.0']],
    [3, ['2']],
    [4, undefined],
  ])('cadena de la fila %i', (index, expected) => {
    expect(paths(memberChain(grouped, 'row', index))).toEqual(expected);
  });

  it('cada eje usa su jerarquía', () => {
    const both = table('t', [], { rowHierarchy: [node([0])], columnHierarchy: [node([7])] });
    expect(paths(memberChain(both, 'column', 0))).toEqual(['7']);
  });

  it.each<[number, number[] | undefined, number[] | undefined]>([
    [0, undefined, undefined],
    [1, [1], [1, 0]],
    [2, [1, 1], [1, 1]],
    [3, undefined, undefined],
    [9, undefined, undefined],
  ])('grupos de la fila %i: contenedor %j, dueño %j', (index, container, owner) => {
    expect(containerGroupPath(grouped, 'row', index)).toEqual(container);
    expect(memberForLeafGroup(grouped, 'row', index)?.path).toEqual(owner);
  });

  it('un contenedor sin expresión no cuenta como grupo', () => {
    const staticParent = table('t', [], {
      rowHierarchy: [node([0], [node([0, 0])])],
    });
    expect(containerGroupPath(staticParent, 'row', 0)).toBeUndefined();
    expect(memberForLeafGroup(staticParent, 'row', 0)).toBeUndefined();
  });
});

describe('selección y contención: casos que dependen del orden', () => {
  it('las columnas se ordenan como números aunque lleguen desordenadas', () => {
    const selection: SelectedCell = { id: 't', row: 0, col: 10, extra: [{ row: 0, col: 9 }] };
    expect(selectionCols(selection)).toEqual([9, 10]);
  });

  it('encuentra la tabla de un item junto a otros, dentro de contenedores de una celda', () => {
    const nested = table('nested', [
      { height: cm(1), cells: [{ content: null }, { content: text('other') }] },
      { height: cm(1), cells: [{ content: rect('inner', text('x'), text('target')) }] },
    ]);
    const owner = table('owner', [
      { height: cm(1), cells: [{ content: rect('group', text('sibling'), nested) }] },
    ]);
    const base = makeProjection(0);
    const projection = {
      ...base,
      page: { ...base.page, body: { ...base.page.body, items: [owner] } },
    };
    expect(findOwnerTablix(projection, 'target')?.id).toBe('nested');
    expect(findOwnerTablix(projection, 'sibling')?.id).toBe('owner');
  });
});
