import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import {
  cellSpan,
  leafAt,
  leafCount,
  leafInsertionPoint,
  memberAt,
  memberChainAt,
  memberLeafRange,
  positionedCells,
  rowSpanCoverage,
  tablixCells,
  tablixColumns,
  tablixRows,
  usesSlotCells,
} from '../../src/domain/document/commands/tablixParts.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';

/**
 * Piezas del Tablix compartidas por geometría, estructura, grupos y pegado: la
 * rejilla (en qué columna cae cada `TablixCell` según la convención de la fila)
 * y la navegación por las jerarquías (cada hoja es una fila/columna del body).
 */

const adapter = new TrueFormatXmlAdapter();
const parse = (xml: string): RdlcNode => adapter.parse(xml).root;

/** `_` es una `TablixCell` vacía; `c2`/`r3` declaran `ColSpan`/`RowSpan`; `x` nada. */
function rowOf(...specs: string[]): RdlcNode {
  const cells = specs.map((spec) => {
    if (spec === '_') return '<TablixCell />';
    const spans = spec
      .split(' ')
      .filter((part) => part !== 'x')
      .map((part) => {
        const tag = part.startsWith('c') ? 'ColSpan' : 'RowSpan';
        return `<${tag}>${part.slice(1)}</${tag}>`;
      })
      .join('');
    return `<TablixCell><CellContents>${spans}</CellContents></TablixCell>`;
  });
  return parse(`<TablixRow><TablixCells>${cells.join('')}</TablixCells></TablixRow>`);
}

describe('tablixParts · lectura de la rejilla', () => {
  it.each([
    ['<Tablix />'],
    ['<Tablix><TablixBody /></Tablix>'],
    ['<Tablix><TablixBody><TablixColumns /><TablixRows /></TablixBody></Tablix>'],
  ])('un Tablix sin rejilla (%s) no tiene filas ni columnas', (xml) => {
    expect(tablixColumns(parse(xml))).toEqual([]);
    expect(tablixRows(parse(xml))).toEqual([]);
  });

  it('una fila sin TablixCells no tiene celdas', () => {
    expect(tablixCells(parse('<TablixRow />'))).toEqual([]);
  });

  it.each([
    ['<TablixCell />', 1],
    ['<TablixCell><CellContents /></TablixCell>', 1],
    ['<TablixCell><CellContents><ColSpan>3</ColSpan></CellContents></TablixCell>', 3],
    ['<TablixCell><CellContents><ColSpan>0</ColSpan></CellContents></TablixCell>', 1],
    ['<TablixCell><CellContents><ColSpan>-2</ColSpan></CellContents></TablixCell>', 1],
    ['<TablixCell><CellContents><ColSpan>abc</ColSpan></CellContents></TablixCell>', 1],
  ])('cellSpan de %s es %i (un valor no positivo o ilegible cuenta como 1)', (xml, span) => {
    expect(cellSpan(parse(xml), 'ColSpan')).toBe(span);
  });

  it.each<[string, string[], number, boolean[] | undefined, boolean]>([
    ['sin fusiones', ['x', 'x'], 2, undefined, false],
    ['sin fusiones y sin cobertura', ['x', 'x'], 2, [false, false], false],
    ['con un ColSpan que desborda', ['c2', '_'], 2, undefined, true],
    ['con una columna tapada por un RowSpan', ['_', 'x'], 2, [true, false], true],
    ['con solo anclas (menos celdas que columnas)', ['c2', 'x'], 3, [true, false, false], false],
  ])('usesSlotCells: fila %s', (_, cells, columns, covered, expected) => {
    expect(usesSlotCells(rowOf(...cells), columns, covered)).toBe(expected);
  });

  /** `columna` por celda; `*` marca las de relleno. */
  const layout = (cells: string[], columnCount?: number): string =>
    positionedCells(rowOf(...cells), columnCount)
      .map((entry) => `${entry.col}${entry.placeholder ? '*' : ''}`)
      .join(' ');

  it.each<[string, string[], number | undefined, string]>([
    ['SSRS: la celda i es la columna i', ['c3', '_', '_', 'x'], 4, '0 1* 2* 3'],
    ['SSRS con dos combinaciones', ['c2', '_', 'c2', '_'], 4, '0 1* 2 3*'],
    ['editor: los ColSpan se acumulan', ['c2', 'x'], 3, '0 2'],
    ['editor con menos celdas que columnas', ['c2', 'x'], 4, '0 2'],
    ['sin número de columnas se asume la del editor', ['c2', '_', 'x'], undefined, '0 2 3'],
  ])('positionedCells · %s', (_, cells, columnCount, expected) => {
    expect(layout(cells, columnCount)).toBe(expected);
  });

  const rows = [rowOf('c2 r2', '_', 'x'), rowOf('_', '_', 'x'), rowOf('x', 'x', 'x')];

  it.each([
    [0, [false, false, false]],
    [1, [true, true, false]],
    [2, [false, false, false]],
  ])('rowSpanCoverage de la fila %i con un bloque de 2×2 arriba', (row, expected) => {
    expect(rowSpanCoverage(rows, row, 3)).toEqual(expected);
  });

  it('rowSpanCoverage no crece aunque un span se salga de la rejilla', () => {
    expect(rowSpanCoverage([rowOf('x', 'c4 r2')], 1, 2)).toEqual([false, true]);
  });
});

describe('tablixParts · rejillas dañadas que el XSD admite', () => {
  it('un RowSpan en una celda de relleno no tapa filas: el relleno no cuenta', () => {
    // La celda 1 está bajo el ColSpan de la 0 y aun así declara un RowSpan.
    const rows = [rowOf('c2', 'r2', 'x'), rowOf('x', 'x', 'x')];
    expect(rowSpanCoverage(rows, 1, 3)).toEqual([false, false, false]);
  });

  it('rowSpanCoverage de una fila que la tabla no tiene (RowSpan que se sale) no falla', () => {
    expect(rowSpanCoverage([rowOf('r5', 'x')], 3, 2)).toEqual([true, false]);
  });
});

describe('tablixParts · navegación por la jerarquía', () => {
  const member = (label: string, ...children: string[]): string =>
    `<TablixMember><DataElementName>${label}</DataElementName>${
      children.length ? `<TablixMembers>${children.join('')}</TablixMembers>` : ''
    }</TablixMember>`;

  /** Hojas: h(0) · a(1) · b(2) · c(3) · f(4), con `G[a S[b c]]`. */
  const hierarchy = parse(
    `<TablixRowHierarchy><TablixMembers>${member('h')}${member('G', member('a'), member('S', member('b'), member('c')))}${member('f')}</TablixMembers></TablixRowHierarchy>`,
  );
  const members = hierarchy.child('TablixMembers')!;
  const label = (node: RdlcNode | null | undefined): string | undefined =>
    node?.child('DataElementName')?.text();
  /** Etiqueta del miembro dueño de un `TablixMembers` (`raíz` si no lo hay). */
  const owner = (container: RdlcNode): string => label(container.parent) ?? 'raíz';
  const at = (ref: { container: RdlcNode; index: number }): string =>
    `${owner(ref.container)}[${ref.index}]`;

  it.each([
    [0, 'h@raíz[0]'],
    [1, 'G@raíz[1] a@G[0]'],
    [3, 'G@raíz[1] S@G[1] c@S[1]'],
    [4, 'f@raíz[2]'],
  ])('memberChainAt(%i) va de la raíz a la hoja', (leaf, expected) => {
    expect(
      memberChainAt(hierarchy, leaf)
        ?.map((ref) => `${label(ref.member)}@${at(ref)}`)
        .join(' '),
    ).toBe(expected);
  });

  it.each([
    [0, 'h@raíz[0]'],
    [2, 'b@S[0]'],
    [4, 'f@raíz[2]'],
  ])('leafAt(%i) es la hoja con su contenedor', (leaf, expected) => {
    const ref = leafAt(hierarchy, leaf)!;
    expect(`${label(ref.member)}@${at(ref)}`).toBe(expected);
  });

  it.each([
    ['una hoja más allá del final', hierarchy, 5],
    ['un índice negativo', hierarchy, -1],
    ['sin jerarquía', undefined, 0],
    ['una jerarquía sin TablixMembers', parse('<TablixRowHierarchy />'), 0],
  ])('memberChainAt y leafAt no encuentran nada con %s', (_, tree, leaf) => {
    expect(memberChainAt(tree, leaf)).toBeUndefined();
    expect(leafAt(tree, leaf)).toBeUndefined();
  });

  it.each([
    [[0], 'h', { start: 0, end: 0 }],
    [[1], 'G', { start: 1, end: 3 }],
    [[1, 1], 'S', { start: 2, end: 3 }],
    [[2], 'f', { start: 4, end: 4 }],
  ])('memberLeafRange de %j (%s) son sus hojas', (path, name, range) => {
    const target = memberAt(members, path)!;
    expect(label(target)).toBe(name);
    expect(memberLeafRange(hierarchy, target)).toEqual(range);
    expect(leafCount(target)).toBe(range.end - range.start + 1);
  });

  it('memberLeafRange de un miembro ajeno o sin jerarquía no existe', () => {
    const stranger = parse(member('x'));
    expect(memberLeafRange(hierarchy, stranger)).toBeUndefined();
    expect(memberLeafRange(undefined, stranger)).toBeUndefined();
    expect(memberLeafRange(parse('<TablixRowHierarchy />'), stranger)).toBeUndefined();
  });

  it.each([
    [0, 'raíz[0]'],
    [1, 'G[0]'],
    [2, 'S[0]'],
    [3, 'S[1]'],
    // Justo detrás del grupo ya no se está dentro de él.
    [4, 'raíz[2]'],
    [5, 'raíz[3]'],
  ])('leafInsertionPoint(%i) es %s', (leaf, expected) => {
    expect(at(leafInsertionPoint(members, leaf))).toBe(expected);
  });

  it.each([[[3]], [[1, 5]], [[1, 1, 2]]])('memberAt(%j) fuera de rango no existe', (path) => {
    expect(memberAt(members, path)).toBeUndefined();
  });
});

/* Una ruta que "atraviesa" una hoja no puede resolver a una hermana: los
 * comandos con `path` editarían otro miembro en vez de rechazarla. */
describe('regresión · una ruta de miembro no continúa bajo una hoja', () => {
  it('setMemberVisibility la rechaza con rowPathMissing y no toca el documento', () => {
    const doc = adapter.parse(
      '<Report><Tablix Name="T"><TablixRowHierarchy><TablixMembers><TablixMember /><TablixMember /></TablixMembers></TablixRowHierarchy></Tablix></Report>',
    );
    const before = adapter.serialize(doc);

    const result = applyCommand(
      { root: doc.root, index: DocumentIndex.build(doc.root) },
      { cmd: 'setMemberVisibility', id: 'T', axis: 'row', path: [0, 1], hidden: true },
    );

    expect(result.isLeft()).toBe(true);
    if (result.isLeft()) expect(result.value.reason).toBe('rowPathMissing');
    expect(adapter.serialize(doc)).toBe(before);
  });
});
