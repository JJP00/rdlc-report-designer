import type { ItemDto, ProjectionDto, TablixDto } from '@rdlc-designer/contracts';
import { createTranslator } from '@rdlc-designer/i18n';
import { describe, expect, it } from 'vitest';
import { makeProjection } from './bench';
import { tablixGrid } from './grid';
import { breadcrumbEntries, hierarchyTree, type HierarchyNode } from './hierarchy';
import {
  flattenVisible,
  indexOfKey,
  isExpandedAt,
  nextVisibleIndex,
  parentIndexOf,
  TREE_KEYS,
  treeKeyboardTarget,
  type FlatNode,
} from './hierarchyNav';

const en = createTranslator('en').t;
const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string) => ({ id, top: cm(0), left: cm(0), width: cm(1), height: cm(1) });
const text = (id: string): ItemDto => ({ ...box(id), kind: 'textbox', paragraphs: [] });
const rect = (id: string, ...children: ItemDto[]): ItemDto => ({
  ...box(id),
  kind: 'rectangle',
  children,
});
const table = (id: string, rows: TablixDto['body']['rows'], columns = 3): TablixDto => ({
  ...box(id),
  kind: 'tablix',
  body: { columns: Array.from({ length: columns }, () => cm(1)), rows },
  rowHierarchy: [],
  columnHierarchy: [],
});

describe('árbol y migas con tablas', () => {
  const outer = table(
    'outer',
    [{ height: cm(1), cells: [{ content: rect('holder', text('deep')) }, { content: null }] }],
    2,
  );
  const base = makeProjection(0);
  const projection: ProjectionDto = {
    ...base,
    page: {
      ...base.page,
      body: { ...base.page.body, items: [outer] },
      footer: { ...base.page.footer, items: [rect('wrap', text('foot'))] },
    },
  };
  const labels = (selection: Parameters<typeof breadcrumbEntries>[1]) =>
    breadcrumbEntries(projection, selection, en).map((entry) => entry.label);
  const cell = (row: number, col: number) => en('tablix.hierarchy.cell', { row, col });
  const report = en('tablix.hierarchy.report');

  it('baja por la celda y por lo que hay dentro de ella', () => {
    expect(labels({ itemId: 'deep' })).toEqual([
      report,
      en('tablix.hierarchy.regionBody'),
      'outer',
      cell(1, 1),
      'holder',
      'deep',
    ]);
    expect(labels({ itemId: 'holder' }).slice(-2)).toEqual([cell(1, 1), 'holder']);
  });

  it('en el pie, la región es la del pie', () => {
    expect(labels({ itemId: 'foot' })).toEqual([
      report,
      en('tablix.hierarchy.regionFooter'),
      'wrap',
      'foot',
    ]);
  });

  it('una celda seleccionada dentro de un contenedor incluye la ruta', () => {
    expect(labels({ cell: { id: 'outer', row: 0, col: 1 } }).slice(-2)).toEqual([
      'outer',
      cell(1, 2),
    ]);
    const nested = {
      ...projection,
      page: { ...projection.page, body: { ...projection.page.body, items: [rect('box', outer)] } },
    };
    expect(
      breadcrumbEntries(nested, { cell: { id: 'outer', row: 0, col: 0 } }, en).map((e) => e.label),
    ).toContain('box');
  });

  it.each<[Parameters<typeof breadcrumbEntries>[1]]>([
    [{}],
    [{ itemId: 'ghost' }],
    [{ cell: { id: 'ghost', row: 0, col: 0 } }],
  ])('con %j solo queda la raíz', (selection) => {
    expect(labels(selection)).toEqual([report]);
  });

  it('las celdas del árbol tienen clave, tipo y contenido propios', () => {
    const [, bodyNode] = hierarchyTree(projection, en);
    const [tableNode] = bodyNode!.children;
    expect(tableNode).toMatchObject({
      key: 'outer',
      kind: 'tablix',
      target: { kind: 'item', id: 'outer' },
    });
    expect(tableNode!.children.map((node) => [node.key, node.kind, node.children.length])).toEqual([
      ['outer-0-0', 'cell', 1],
      ['outer-0-1', 'cell', 0],
    ]);
    expect(tableNode!.children[1]!.children).toStrictEqual([]);
  });

  it('las tres regiones llevan su nombre', () => {
    expect(hierarchyTree(projection, en).map((node) => [node.key, node.label])).toEqual([
      ['pageHeader', en('tablix.hierarchy.regionHeader')],
      ['body', en('tablix.hierarchy.regionBody')],
      ['pageFooter', en('tablix.hierarchy.regionFooter')],
    ]);
  });

  it('un item con `children` que no es lista no tiene hijos', () => {
    const odd = { ...text('odd'), children: 'x' } as unknown as ItemDto;
    const only = {
      ...projection,
      page: { ...projection.page, body: { ...projection.page.body, items: [odd] } },
    };
    expect(hierarchyTree(only, en)[1]!.children[0]!.children).toEqual([]);
  });
});

describe('teclado del árbol: casos límite', () => {
  const node = (key: string, ...children: HierarchyNode[]): HierarchyNode => ({
    key,
    label: key,
    kind: 'region',
    children,
  });
  // a (expandido: b) · c
  const nodes = [node('a', node('b')), node('c')];
  const rows: FlatNode[] = flattenVisible(nodes, new Set());

  it('las teclas consumidas son las del patrón', () => {
    expect(TREE_KEYS).toEqual([
      'ArrowDown',
      'ArrowUp',
      'ArrowRight',
      'ArrowLeft',
      'Home',
      'End',
      'Enter',
      ' ',
    ]);
    for (const key of TREE_KEYS) {
      expect(treeKeyboardTarget(rows, 1, key) !== undefined).toBe(true);
    }
  });

  it('una hoja no añade filas aunque no esté colapsada', () => {
    expect(flattenVisible([node('x')], new Set()).map((row) => row.node.key)).toEqual(['x']);
  });

  it.each([null, undefined, ''])('la clave %o no está en la lista', (key) => {
    const odd: FlatNode[] = [{ node: node(''), depth: 0 }];
    expect(indexOfKey(odd, key)).toBe(-1);
  });

  it('sin filas no hay siguiente', () => {
    expect(nextVisibleIndex([], 0, 1)).toBe(-1);
    expect(nextVisibleIndex([], 0, -1)).toBe(-1);
  });

  it.each([
    [0, true],
    [1, false],
    [2, false],
    [3, false],
    [-1, false],
  ])('la fila %i está expandida: %s', (index, expanded) => {
    expect(isExpandedAt(rows, index)).toBe(expanded);
  });

  it.each([
    [0, -1],
    [1, 0],
    [2, -1],
    [9, -1],
  ])('el padre de la fila %i es %i', (index, parent) => {
    expect(parentIndexOf(rows, index)).toBe(parent);
  });

  it('← desde una hija sube al padre, aunque sea la primera fila', () => {
    expect(treeKeyboardTarget(rows, 1, 'ArrowLeft')).toEqual({ type: 'focus', index: 0 });
  });
});

describe('rejilla con celdas fusionadas', () => {
  const empty = { content: null };
  const edges = (segments: { fixed: number; from: number; to: number }[]) =>
    segments.map((segment) => [segment.fixed, segment.from, segment.to]);

  it('una fusión en medio parte la línea en dos tramos', () => {
    // 3×3 con la fila central fusionada en sus dos primeras columnas.
    const grid = tablixGrid(
      table('t', [
        { height: cm(1), cells: [empty, empty, empty] },
        { height: cm(1), cells: [{ content: null, colSpan: 2 }, empty] },
        { height: cm(1), cells: [empty, empty, empty] },
      ]),
    );
    expect(edges(grid.vertical)).toEqual([
      [1, 0, 1],
      [1, 2, 3],
      [2, 0, 3],
      [3, 0, 3],
    ]);
    expect(edges(grid.horizontal)).toEqual([
      [1, 0, 3],
      [2, 0, 3],
      [3, 0, 3],
    ]);
  });

  it('una fusión vertical en medio parte la horizontal', () => {
    const grid = tablixGrid(
      table('t', [
        { height: cm(1), cells: [empty, { content: null, rowSpan: 2 }, empty] },
        { height: cm(1), cells: [empty, empty] },
      ]),
    );
    expect(edges(grid.horizontal)).toEqual([
      [1, 0, 1],
      [1, 2, 3],
      [2, 0, 3],
    ]);
  });

  it('una línea cruzada hasta el final termina donde empieza la fusión', () => {
    const grid = tablixGrid(
      table(
        't',
        [
          { height: cm(1), cells: [empty, empty] },
          { height: cm(1), cells: [{ content: null, colSpan: 2 }] },
        ],
        2,
      ),
    );
    expect(edges(grid.vertical)).toEqual([
      [1, 0, 1],
      [2, 0, 2],
    ]);
  });

  it('una línea cruzada entera no se dibuja', () => {
    const grid = tablixGrid(
      table('t', [{ height: cm(1), cells: [{ content: null, colSpan: 2 }] }], 2),
    );
    expect(edges(grid.vertical)).toEqual([[2, 0, 1]]);
  });
});
