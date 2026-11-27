import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type {
  CommandContext,
  CommandOutcome,
  DomainCommand,
} from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';

/**
 * Estructura del Tablix sobre rejillas mínimas: cada caso comprueba la rejilla
 * **exacta** (qué celda queda dónde, con qué `ColSpan`/`RowSpan`) y las
 * jerarquías, además del XSD y del undo byte-exacto. Cubre las dos
 * convenciones de fusión (SSRS/BC, una celda por columna, y la del editor, solo
 * anclas) y los rechazos con su motivo y parámetros.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

/* ------------------------------- fixtures ------------------------------- */

/**
 * Celda en notación corta: `_` es una `TablixCell` vacía; `A c2 r3` es una
 * celda con el textbox `A`, `ColSpan` 2 y `RowSpan` 3. Lo que empieza por `<`
 * es XML ya escrito.
 */
function cellXml(spec: string): string {
  if (spec.startsWith('<')) return spec;
  const [name, ...spans] = spec.split(' ');
  if (name === '_') return '<TablixCell />';
  const tags = spans
    .map((span) => {
      const tag = span.startsWith('c') ? 'ColSpan' : 'RowSpan';
      return `<${tag}>${span.slice(1)}</${tag}>`;
    })
    .join('');
  return `<TablixCell><CellContents><Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${name}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>${tags}</CellContents></TablixCell>`;
}

const membersXml = (members: string[]): string =>
  `<TablixMembers>${members.join('')}</TablixMembers>`;
/** Hoja estática; la etiqueta la distingue de las que crean los comandos. */
const leaf = (label: string): string =>
  `<TablixMember><DataElementName>${label}</DataElementName></TablixMember>`;
/** Grupo (hoja si no se le dan hijos). */
const group = (name: string, ...children: string[]): string =>
  `<TablixMember><Group Name="${name}" />${children.length ? membersXml(children) : ''}</TablixMember>`;
/** Contenedor estático. */
const box = (...children: string[]): string =>
  `<TablixMember>${membersXml(children)}</TablixMember>`;

interface GridSpec {
  rows: string[][];
  /** Nº de columnas; por defecto, el de celdas de la primera fila. */
  columns?: number;
  rowMembers?: string[];
  columnMembers?: string[];
}

/** La fila i mide `i+1` cm de alto y la columna j `j+1` cm de ancho. */
function reportXml(spec: GridSpec): string {
  const columnCount = spec.columns ?? spec.rows[0]!.length;
  const columns = Array.from(
    { length: columnCount },
    (_, i) => `<TablixColumn><Width>${i + 1}cm</Width></TablixColumn>`,
  ).join('');
  const rows = spec.rows
    .map(
      (cells, i) =>
        `<TablixRow><Height>${i + 1}cm</Height><TablixCells>${cells.map(cellXml).join('')}</TablixCells></TablixRow>`,
    )
    .join('');
  const rowMembers = spec.rowMembers ?? spec.rows.map((_, i) => leaf(`f${i}`));
  const columnMembers =
    spec.columnMembers ?? Array.from({ length: columnCount }, (_, i) => leaf(`c${i}`));
  return `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Tablix Name="T">
            <TablixBody>
              <TablixColumns>${columns}</TablixColumns>
              <TablixRows>${rows}</TablixRows>
            </TablixBody>
            <TablixColumnHierarchy>${membersXml(columnMembers)}</TablixColumnHierarchy>
            <TablixRowHierarchy>${membersXml(rowMembers)}</TablixRowHierarchy>
          </Tablix>
        </ReportItems>
        <Height>5cm</Height>
      </Body>
      <Width>16cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;
}

interface Fixture {
  ctx: CommandContext;
  serialize: () => string;
}

function openXml(xml: string, mutate?: (tablix: RdlcNode) => void): Fixture {
  const doc = adapter.parse(xml);
  if (mutate) mutate(DocumentIndex.build(doc.root).get('T')!);
  return {
    ctx: { root: doc.root, index: DocumentIndex.build(doc.root) },
    serialize: () => adapter.serialize(doc),
  };
}

const openGrid = (spec: GridSpec): Fixture => openXml(reportXml(spec));

/* ------------------------------- lectura -------------------------------- */

function tablixOf(fixture: Fixture): RdlcNode {
  return fixture.ctx.index.get('T')!;
}

function bodyList(tablix: RdlcNode, container: string, tag: string): RdlcNode[] {
  return tablix.child('TablixBody')?.child(container)?.children(tag) ?? [];
}

/** Celda en la misma notación de la entrada; `+` es un textbox recién creado. */
function cellShape(cell: RdlcNode): string {
  const contents = cell.child('CellContents');
  if (!contents) return '_';
  const item = contents
    .children()
    .find((child) => child.tagName !== 'ColSpan' && child.tagName !== 'RowSpan');
  const name = item?.attribute('Name') ?? '()';
  const colSpan = contents.child('ColSpan')?.text();
  const rowSpan = contents.child('RowSpan')?.text();
  return [
    /^Textbox\d+$/.test(name) ? '+' : name,
    ...(colSpan ? [`c${colSpan}`] : []),
    ...(rowSpan ? [`r${rowSpan}`] : []),
  ].join(' ');
}

/** `Grupo[hijo hijo]`; las hojas que crean los comandos salen como `.`. */
function memberShape(member: RdlcNode): string {
  const name = member.child('Group')?.attribute('Name');
  const nested = member.child('TablixMembers');
  if (nested) {
    return `${name ?? ''}[${nested.children('TablixMember').map(memberShape).join(' ')}]`;
  }
  return name ?? member.child('DataElementName')?.text() ?? '.';
}

function snapshot(fixture: Fixture): {
  grid: string[];
  heights: string;
  widths: string;
  rowMembers: string;
  columnMembers: string;
} {
  const tablix = tablixOf(fixture);
  const hierarchy = (tag: string): string =>
    tablix.child(tag)!.child('TablixMembers')!.children('TablixMember').map(memberShape).join(' ');
  const rows = bodyList(tablix, 'TablixRows', 'TablixRow');
  return {
    grid: rows.map((row) =>
      row.child('TablixCells')!.children('TablixCell').map(cellShape).join(' | '),
    ),
    heights: rows.map((row) => row.child('Height')?.text()).join(' '),
    widths: bodyList(tablix, 'TablixColumns', 'TablixColumn')
      .map((column) => column.child('Width')?.text())
      .join(' '),
    rowMembers: hierarchy('TablixRowHierarchy'),
    columnMembers: hierarchy('TablixColumnHierarchy'),
  };
}

function textboxNames(node: RdlcNode): string[] {
  const own = node.tagName === 'Textbox' ? [node.attribute('Name')!] : [];
  return [...own, ...node.children().flatMap(textboxNames)];
}

/* ------------------------------ aplicación ------------------------------ */

function mustApply(fixture: Fixture, command: DomainCommand): CommandOutcome {
  const result = applyCommand(fixture.ctx, command);
  if (result.isLeft()) throw new Error(`Rechazado: ${result.value.reason}`);
  return result.value;
}

/**
 * Aplica el comando, comprueba XSD y nombres únicos, captura la forma y
 * verifica que el undo devuelve el XML byte a byte.
 */
function roundTrip(fixture: Fixture, command: DomainCommand): ReturnType<typeof snapshot> {
  const before = fixture.serialize();
  const outcome = mustApply(fixture, command);

  const problems = validator.validate(fixture.serialize()).problems;
  expect(problems, problems.join(' | ')).toEqual([]);
  const names = textboxNames(tablixOf(fixture));
  expect(new Set(names).size, names.join()).toBe(names.length);
  const shape = snapshot(fixture);

  const undone = undoAll(fixture.ctx, outcome);
  expect(undone.isRight()).toBe(true);
  expect(fixture.serialize()).toBe(before);
  return shape;
}

function rejectionOf(
  fixture: Fixture,
  command: DomainCommand,
): { code: string; reason: string; params?: unknown } {
  const result = applyCommand(fixture.ctx, command);
  if (result.isRight()) throw new Error(`Se esperaba un rechazo de ${command.cmd}`);
  const { code, reason, params } = result.value;
  return { code, reason, ...(params ? { params } : {}) };
}

/** El rechazo lleva código, motivo y parámetros, y no toca el documento. */
function expectRejected(
  fixture: Fixture,
  command: DomainCommand,
  reason: string,
  params?: Record<string, string | number>,
): void {
  const before = fixture.serialize();
  expect(rejectionOf(fixture, command)).toEqual({
    code: 'E_COMMAND_REJECTED',
    reason,
    ...(params ? { params } : {}),
  });
  expect(fixture.serialize()).toBe(before);
}

/* ------------------------------- rechazos ------------------------------- */

/** Un comando de cada tipo, válido sobre `PLAIN` (2×2 con la fila 1 en grupo). */
const EVERY_COMMAND: DomainCommand[] = [
  { cmd: 'addRow', id: 'T', row: 1 },
  { cmd: 'addRowOutsideGroup', id: 'T', row: 1, where: 'above' },
  { cmd: 'addRowInsideGroup', id: 'T', row: 1, where: 'below' },
  { cmd: 'addTotalRow', id: 'T', row: 1, where: 'below' },
  { cmd: 'deleteRow', id: 'T', row: 1 },
  { cmd: 'deleteRows', id: 'T', rows: [1] },
  { cmd: 'addColumn', id: 'T', column: 1 },
  { cmd: 'deleteColumn', id: 'T', column: 1 },
  { cmd: 'deleteColumns', id: 'T', columns: [1] },
  { cmd: 'mergeCells', id: 'T', row: 0, col: 0, rowSpan: 1, colSpan: 2 },
  { cmd: 'unmergeCells', id: 'T', row: 0, col: 0 },
];

const PLAIN: GridSpec = {
  rows: [
    ['A', 'B'],
    ['C', 'D'],
  ],
  rowMembers: [leaf('h'), group('G')],
};

describe('F2 · estructura del Tablix: rechazos', () => {
  it.each(EVERY_COMMAND)('$cmd sobre un Tablix inexistente: itemMissing', (command) => {
    expectRejected(openGrid(PLAIN), { ...command, id: 'Nope' } as DomainCommand, 'itemMissing', {
      id: 'Nope',
    });
  });

  it.each([
    ['TablixBody'],
    ['TablixBody/TablixRows'],
    ['TablixBody/TablixColumns'],
    ['TablixBody/TablixColumns/TablixColumn'],
    ['TablixRowHierarchy'],
    ['TablixRowHierarchy/TablixMembers'],
    ['TablixColumnHierarchy'],
    ['TablixColumnHierarchy/TablixMembers'],
  ])('sin %s el Tablix está incompleto', (path) => {
    const fixture = openXml(reportXml(PLAIN), (tablix) => {
      const tags = path.split('/');
      const last = tags.pop()!;
      const parent = tags.reduce((node, tag) => node.child(tag)!, tablix);
      for (const node of parent.children(last)) node.remove();
    });
    expectRejected(fixture, { cmd: 'addRow', id: 'T', row: 0 }, 'tablixIncomplete', { id: 'T' });
  });

  it.each<[DomainCommand, string, Record<string, string | number>]>([
    [{ cmd: 'addRow', id: 'T', row: 3 }, 'rowOutOfTablix', { id: 'T', row: 3 }],
    [
      { cmd: 'addRowOutsideGroup', id: 'T', row: 2, where: 'below' },
      'rowOutOfTablix',
      { id: 'T', row: 2 },
    ],
    [
      { cmd: 'addRowInsideGroup', id: 'T', row: 2, where: 'below' },
      'rowOutOfTablix',
      { id: 'T', row: 2 },
    ],
    [
      { cmd: 'addTotalRow', id: 'T', row: 2, where: 'below' },
      'rowOutOfTablix',
      { id: 'T', row: 2 },
    ],
    [{ cmd: 'deleteRow', id: 'T', row: 2 }, 'rowOutOfTablix', { id: 'T', row: 2 }],
    [{ cmd: 'unmergeCells', id: 'T', row: 2, col: 0 }, 'rowOutOfTablix', { id: 'T', row: 2 }],
    [{ cmd: 'addColumn', id: 'T', column: 3 }, 'columnOutOfTablix', { id: 'T', column: 3 }],
    [{ cmd: 'deleteColumn', id: 'T', column: 2 }, 'columnOutOfTablix', { id: 'T', column: 2 }],
    [
      { cmd: 'mergeCells', id: 'T', row: 2, col: 0, rowSpan: 1, colSpan: 2 },
      'mergeOutOfTablix',
      { id: 'T' },
    ],
    [
      { cmd: 'mergeCells', id: 'T', row: 0, col: 1, rowSpan: 1, colSpan: 2 },
      'mergeOutOfTablix',
      { id: 'T' },
    ],
  ])('índice justo fuera de la rejilla: %o', (command, reason, params) => {
    expectRejected(openGrid(PLAIN), command, reason, params);
  });

  it.each<DomainCommand>([
    { cmd: 'addRowOutsideGroup', id: 'T', row: 0, where: 'above' },
    { cmd: 'addRowInsideGroup', id: 'T', row: 0, where: 'below' },
    { cmd: 'addTotalRow', id: 'T', row: 0, where: 'below' },
  ])('$cmd en una fila sin grupo: rowNotInAGroup', (command) => {
    expectRejected(openGrid(PLAIN), command, 'rowNotInAGroup');
  });

  it.each<DomainCommand>([
    { cmd: 'addRowOutsideGroup', id: 'T', row: 1, where: 'above' },
    { cmd: 'addRowInsideGroup', id: 'T', row: 1, where: 'below' },
    { cmd: 'addTotalRow', id: 'T', row: 1, where: 'below' },
    { cmd: 'deleteRow', id: 'T', row: 1 },
  ])('$cmd sobre una fila sin miembro en la jerarquía', (command) => {
    const fixture = openGrid({ ...PLAIN, rowMembers: [group('G')] });
    expectRejected(fixture, command, 'rowHierarchyMemberMissing', { id: 'T', row: 1 });
  });

  it('deleteColumn sobre una columna sin miembro en la jerarquía', () => {
    const fixture = openGrid({ ...PLAIN, columnMembers: [leaf('c0')] });
    expectRejected(
      fixture,
      { cmd: 'deleteColumn', id: 'T', column: 1 },
      'columnHierarchyMemberMissing',
      { id: 'T', column: 1 },
    );
  });

  it('deleteColumn con una fila que no llega a esa columna: gridDoesNotCoverColumn', () => {
    const fixture = openGrid({ rows: [['A'], ['B', 'C']], columns: 2 });
    expectRejected(fixture, { cmd: 'deleteColumn', id: 'T', column: 1 }, 'gridDoesNotCoverColumn', {
      id: 'T',
      column: 1,
    });
  });

  it('no se puede borrar la última columna', () => {
    const fixture = openGrid({ rows: [['A'], ['B']] });
    expectRejected(fixture, { cmd: 'deleteColumn', id: 'T', column: 0 }, 'tablixNeedsColumn');
  });

  it('no se puede borrar la columna donde nace un RowSpan', () => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B'],
        ['_', 'C'],
      ],
    });
    expectRejected(fixture, { cmd: 'deleteColumn', id: 'T', column: 0 }, 'columnHasVerticalMerge');
  });

  it.each<DomainCommand>([
    { cmd: 'addRow', id: 'T', row: 1 },
    { cmd: 'addRowInsideGroup', id: 'T', row: 0, where: 'below' },
  ])('$cmd se rechaza si un RowSpan taparía todas las columnas de la fila nueva', (command) => {
    const fixture = openGrid({
      rows: [
        ['A c2 r2', '_'],
        ['_', '_'],
      ],
      rowMembers: [group('G'), leaf('b')],
    });
    // El estado del documento tras este rechazo tiene su propio bug (más abajo).
    expect(rejectionOf(fixture, command)).toEqual({
      code: 'E_COMMAND_REJECTED',
      reason: 'rowCoveredByMergedCells',
    });
  });

  it.each<[string, GridSpec, number, number, number]>([
    ['el ancla es más ancha que la selección', { rows: [['A c3', '_', '_', 'B']] }, 0, 0, 2],
    ['una celda interior sale de la selección', { rows: [['A', 'B c2', '_', 'C']] }, 0, 0, 2],
    [
      'una celda de la selección baja a otra fila',
      {
        rows: [
          ['A', 'B r2'],
          ['C', '_'],
        ],
      },
      0,
      0,
      2,
    ],
  ])('mergeCells: %s (selectionCutsMergedCell)', (_, spec, row, col, colSpan) => {
    expectRejected(
      openGrid(spec),
      { cmd: 'mergeCells', id: 'T', row, col, rowSpan: 1, colSpan },
      'selectionCutsMergedCell',
    );
  });

  it('mergeCells no absorbe otra celda ya combinada', () => {
    expectRejected(
      openGrid({ rows: [['A', 'B c2', '_', 'C']] }),
      { cmd: 'mergeCells', id: 'T', row: 0, col: 0, rowSpan: 1, colSpan: 3 },
      'selectionHasMergedCells',
    );
  });

  it.each<[string, string[][], number]>([
    [
      'tapa la primera columna de la selección',
      [
        ['A r2', 'B', 'C'],
        ['_', 'D', 'E'],
      ],
      0,
    ],
    [
      'tapa la última columna de la selección',
      [
        ['A', 'B r2', 'C'],
        ['D', '_', 'E'],
      ],
      0,
    ],
    [
      'es un bloque ancho que entra desde la izquierda',
      [
        ['A c2 r2', '_', 'B', 'C'],
        ['_', '_', 'D', 'E'],
      ],
      1,
    ],
  ])('mergeCells: un RowSpan de arriba %s', (_, rows, col) => {
    expectRejected(
      openGrid({ rows }),
      { cmd: 'mergeCells', id: 'T', row: 1, col, rowSpan: 1, colSpan: 2 },
      'selectionCrossesVerticalMerge',
    );
  });

  it.each<DomainCommand>([
    { cmd: 'mergeCells', id: 'T', row: 0, col: 1, rowSpan: 1, colSpan: 2 },
    { cmd: 'unmergeCells', id: 'T', row: 0, col: 1 },
  ])('$cmd en una celda de relleno: cellMissing', (command) => {
    expectRejected(openGrid({ rows: [['A c2', '_', 'B']] }), command, 'cellMissing', {
      id: 'T',
      row: 0,
      col: 1,
    });
  });

  it('unmergeCells sobre una celda sin combinar: cellNotMerged', () => {
    expectRejected(
      openGrid(PLAIN),
      { cmd: 'unmergeCells', id: 'T', row: 0, col: 0 },
      'cellNotMerged',
    );
  });
});

describe('F2 · estructura del Tablix: contrato del resultado', () => {
  it.each(EVERY_COMMAND)('$cmd pide al front la proyección completa', (command) => {
    const fixture = openGrid(PLAIN);
    if (command.cmd === 'unmergeCells') {
      mustApply(fixture, { cmd: 'mergeCells', id: 'T', row: 0, col: 0, rowSpan: 1, colSpan: 2 });
    }
    expect(mustApply(fixture, command).snapshotOut).toBe(true);
  });
});

/* ------------------------------- columnas ------------------------------- */

describe('F2 · addColumn: rejilla exacta con celdas combinadas', () => {
  const SSRS: GridSpec = {
    rows: [
      ['A c2', '_', 'B'],
      ['C', 'D', 'E'],
    ],
  };

  it.each([
    [0, ['+ | A c2 | _ | B', '+ | C | D | E']],
    [1, ['A c3 | _ | _ | B', 'C | + | D | E']],
    [2, ['A c2 | _ | + | B', 'C | D | + | E']],
    [3, ['A c2 | _ | B | +', 'C | D | E | +']],
  ])('fila SSRS con ColSpan, columna %i: solo se alarga si cae dentro', (column, grid) => {
    expect(roundTrip(openGrid(SSRS), { cmd: 'addColumn', id: 'T', column }).grid).toEqual(grid);
  });

  it.each([
    [0, '+ | A c2 | B | C'],
    [1, 'A c3 | B | C'],
    [2, 'A c2 | + | B | C'],
    [4, 'A c2 | B | C | +'],
  ])('fila del editor (solo anclas), columna %i: respeta la columna de rejilla', (column, row) => {
    const fixture = openGrid({ rows: [['A c2', 'B', 'C']], columns: 4 });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column }).grid).toEqual([row]);
  });

  it.each([
    [1, ['X | + | A c2 r2 | _ | Y', 'P | + | _ | _ | Q', 'R | + | S | V | W']],
    [2, ['X | A c3 r2 | _ | _ | Y', 'P | _ | _ | _ | Q', 'R | S | + | V | W']],
    [3, ['X | A c2 r2 | _ | + | Y', 'P | _ | _ | + | Q', 'R | S | V | + | W']],
  ])('bloque RowSpan×ColSpan, columna %i: relleno solo bajo el bloque', (column, grid) => {
    const fixture = openGrid({
      rows: [
        ['X', 'A c2 r2', '_', 'Y'],
        ['P', '_', '_', 'Q'],
        ['R', 'S', 'V', 'W'],
      ],
    });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column }).grid).toEqual(grid);
  });

  it('bajo un bloque del editor (la fila omite las celdas tapadas) no añade ninguna', () => {
    const fixture = openGrid({ rows: [['A c2 r2', 'B'], ['C']], columns: 3 });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column: 1 }).grid).toEqual([
      'A c3 r2 | B',
      'C',
    ]);
  });

  it.each([
    [0, ['+ | A r2 | B', '+ | _ | C']],
    [1, ['A r2 | + | B', '_ | + | C']],
  ])('junto a un RowSpan de una columna, columna %i: celdas normales', (column, grid) => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B'],
        ['_', 'C'],
      ],
    });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column }).grid).toEqual(grid);
  });

  it('la columna y su miembro nacen en el índice pedido, con el ancho indicado', () => {
    const shape = roundTrip(openGrid(PLAIN), {
      cmd: 'addColumn',
      id: 'T',
      column: 1,
      width: { value: 7, unit: 'mm' },
    });
    expect(shape.widths).toBe('1cm 7mm 2cm');
    expect(shape.columnMembers).toBe('c0 . c1');
  });
});

describe('F2 · deleteColumn: rejilla exacta con celdas combinadas', () => {
  const SSRS: GridSpec = {
    rows: [
      ['A c3', '_', '_', 'B'],
      ['C', 'D', 'E', 'F'],
    ],
  };

  it.each([
    [0, ['A c2 | _ | B', 'D | E | F']],
    [1, ['A c2 | _ | B', 'C | E | F']],
    [2, ['A c2 | _ | B', 'C | D | F']],
    [3, ['A c3 | _ | _', 'C | D | E']],
  ])('fila SSRS, columna %i: cae un relleno y el ancla se conserva', (column, grid) => {
    expect(roundTrip(openGrid(SSRS), { cmd: 'deleteColumn', id: 'T', column }).grid).toEqual(grid);
  });

  it.each([
    [0, 'A c1 | B | C'],
    [1, 'A c1 | B | C'],
    [2, 'A c2 | C'],
  ])('fila del editor, columna %i: dentro del span no se quita ningún nodo', (column, row) => {
    const fixture = openGrid({ rows: [['A c2', 'B', 'C']], columns: 4 });
    expect(roundTrip(fixture, { cmd: 'deleteColumn', id: 'T', column }).grid).toEqual([row]);
  });

  it.each([1, 2])('bloque RowSpan×ColSpan, columna %i: el bloque se estrecha', (column) => {
    const fixture = openGrid({
      rows: [
        ['X', 'A c2 r2', '_'],
        ['P', '_', '_'],
      ],
    });
    expect(roundTrip(fixture, { cmd: 'deleteColumn', id: 'T', column }).grid).toEqual([
      'X | A c1 r2',
      'P | _',
    ]);
  });
});

/* -------------------------------- filas --------------------------------- */

describe('F2 · addRow / deleteRow con RowSpan', () => {
  const BLOCK: GridSpec = {
    rows: [
      ['A c2 r2', '_', 'B'],
      ['_', '_', 'C'],
    ],
  };

  it.each([
    [1, ['A c2 r3 | _ | B', '_ | _ | +', '_ | _ | C']],
    [2, ['A c2 r2 | _ | B', '_ | _ | C', '+ | + | +']],
  ])('addRow en %i: solo las filas dentro del bloque lo alargan', (row, grid) => {
    expect(roundTrip(openGrid(BLOCK), { cmd: 'addRow', id: 'T', row }).grid).toEqual(grid);
  });

  it.each([
    [1, ['A r2 | B', '_ | D', 'E | F']],
    [2, ['A r2 | B', '_ | C', 'E | F']],
    [3, ['A r3 | B', '_ | C', '_ | D']],
  ])('deleteRow %i: solo acorta los RowSpan que llegan a esa fila', (row, grid) => {
    const fixture = openGrid({
      rows: [
        ['A r3', 'B'],
        ['_', 'C'],
        ['_', 'D'],
        ['E', 'F'],
      ],
    });
    expect(roundTrip(fixture, { cmd: 'deleteRow', id: 'T', row }).grid).toEqual(grid);
  });
});

describe('F2 · deleteRow / deleteColumn: limpieza de la jerarquía', () => {
  it.each([
    ['un grupo hoja', group('Solo'), 'a z'],
    ['un grupo con una sola hija', group('Solo', leaf('d')), 'a z'],
    ['grupos anidados que quedan vacíos', group('Out', box(group('In', leaf('d')))), 'a z'],
    [
      'solo el grupo interior si el exterior conserva hijos',
      group('Out', group('In', leaf('d')), leaf('s')),
      'a Out[s] z',
    ],
    ['nada más si quedan hermanas', group('Out', leaf('d'), leaf('s')), 'a Out[s] z'],
  ])('al borrar la fila 1 desaparece %s', (_, member, expected) => {
    const extraRow = expected.includes('[s]');
    const rows = ['A', 'D', ...(extraRow ? ['S'] : []), 'Z'].map((name) => [name, `${name}2`]);
    const fixture = openGrid({ rows, rowMembers: [leaf('a'), member, leaf('z')] });

    expect(roundTrip(fixture, { cmd: 'deleteRow', id: 'T', row: 1 }).rowMembers).toBe(expected);
  });

  it('al borrar la única columna de un grupo de columnas, el grupo desaparece', () => {
    const fixture = openGrid({
      rows: [['A', 'B', 'C']],
      columnMembers: [leaf('a'), group('Out', group('In', leaf('b'))), leaf('c')],
    });
    const shape = roundTrip(fixture, { cmd: 'deleteColumn', id: 'T', column: 1 });
    expect(shape.columnMembers).toBe('a c');
    expect(shape.grid).toEqual(['A | C']);
  });
});

describe('F2 · borrado en lote: índices en cualquier orden y atomicidad', () => {
  const FOUR: GridSpec = {
    rows: [
      ['A', 'B', 'C', 'D'],
      ['E', 'F', 'G', 'H'],
      ['I', 'J', 'K', 'L'],
      ['M', 'N', 'O', 'P'],
    ],
  };

  it('deleteRows con índices ascendentes borra las filas pedidas (no las desplazadas)', () => {
    const shape = roundTrip(openGrid(FOUR), { cmd: 'deleteRows', id: 'T', rows: [0, 2] });
    expect(shape.grid).toEqual(['E | F | G | H', 'M | N | O | P']);
    expect(shape.rowMembers).toBe('f1 f3');
  });

  it('deleteColumns con índices ascendentes borra las columnas pedidas', () => {
    const shape = roundTrip(openGrid(FOUR), { cmd: 'deleteColumns', id: 'T', columns: [0, 2] });
    expect(shape.grid).toEqual(['B | D', 'F | H', 'J | L', 'N | P']);
    expect(shape.columnMembers).toBe('c1 c3');
  });

  // Quedan líneas detrás de las borradas: restaurar en otro orden las descoloca.
  it('si falla el último borrado, deleteRows restaura los anteriores en su sitio', () => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B'],
        ['_', 'C'],
        ['D', 'E'],
        ['F', 'G'],
        ['H', 'I'],
        ['J', 'K'],
      ],
    });
    expectRejected(fixture, { cmd: 'deleteRows', id: 'T', rows: [0, 2, 4] }, 'rowHasVerticalMerge');
  });

  it('si falla el último borrado, deleteColumns restaura las anteriores en su sitio', () => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B', 'C', 'D', 'E', 'F'],
        ['_', 'G', 'H', 'I', 'J', 'K'],
      ],
    });
    expectRejected(
      fixture,
      { cmd: 'deleteColumns', id: 'T', columns: [0, 2, 4] },
      'columnHasVerticalMerge',
    );
  });
});

/* -------------------------------- grupos -------------------------------- */

describe('F2 · fila fuera/dentro con grupos anidados', () => {
  /** Filas: H · S (de `Outer`) · D1, D2 (de `Inner`) · F. */
  const NESTED: GridSpec = {
    rows: [['H'], ['S'], ['D1'], ['D2'], ['F']],
    rowMembers: [
      leaf('h'),
      group('Outer', leaf('s'), group('Inner', leaf('d1'), leaf('d2'))),
      leaf('f'),
    ],
  };

  describe.each(['addRowOutsideGroup', 'addTotalRow'] as const)('%s', (cmd) => {
    it.each<[number, 'above' | 'below', string, number, string]>([
      [3, 'above', 'h Outer[s . Inner[d1 d2]] f', 2, '3cm'],
      [2, 'below', 'h Outer[s Inner[d1 d2] .] f', 4, '4cm'],
      [1, 'above', 'h . Outer[s Inner[d1 d2]] f', 1, '2cm'],
      [1, 'below', 'h Outer[s Inner[d1 d2]] . f', 4, '4cm'],
    ])(
      'desde la fila %i (%s) sale solo del grupo más interno',
      (row, where, members, at, height) => {
        const shape = roundTrip(openGrid(NESTED), { cmd, id: 'T', row, where });
        expect(shape.rowMembers).toBe(members);
        expect(shape.grid.indexOf('+')).toBe(at);
        // El alto viene de la fila del borde del grupo junto a la que nace.
        expect(shape.heights.split(' ')[at]).toBe(height);
      },
    );
  });

  it('addRowInsideGroup en un grupo hoja anidado convierte ese grupo, no el exterior', () => {
    const fixture = openGrid({
      rows: [['S'], ['D']],
      rowMembers: [group('Outer', leaf('s'), group('Inner'))],
    });
    const shape = roundTrip(fixture, {
      cmd: 'addRowInsideGroup',
      id: 'T',
      row: 1,
      where: 'below',
    });
    expect(shape.rowMembers).toBe('Outer[s Inner[. .]]');
  });

  it.each<[number, 'above' | 'below', string, number, string]>([
    [2, 'above', 'h Outer[s Inner[. d1 d2]] f', 2, '3cm'],
    [2, 'below', 'h Outer[s Inner[d1 . d2]] f', 3, '3cm'],
    [3, 'above', 'h Outer[s Inner[d1 . d2]] f', 3, '4cm'],
    [3, 'below', 'h Outer[s Inner[d1 d2 .]] f', 4, '4cm'],
    [1, 'below', 'h Outer[s . Inner[d1 d2]] f', 2, '2cm'],
  ])(
    'addRowInsideGroup en la fila %i (%s) la deja pegada a esa fila',
    (row, where, members, at, height) => {
      const shape = roundTrip(openGrid(NESTED), {
        cmd: 'addRowInsideGroup',
        id: 'T',
        row,
        where,
      });
      expect(shape.rowMembers).toBe(members);
      expect(shape.grid.indexOf('+')).toBe(at);
      expect(shape.heights.split(' ')[at]).toBe(height);
    },
  );

  it('addRowInsideGroup dentro de un contenedor estático del grupo usa ese contenedor', () => {
    const fixture = openGrid({
      rows: [['A'], ['B'], ['C']],
      rowMembers: [group('G', box(leaf('a'), leaf('b')), leaf('c'))],
    });
    const shape = roundTrip(fixture, {
      cmd: 'addRowInsideGroup',
      id: 'T',
      row: 0,
      where: 'below',
    });
    expect(shape.rowMembers).toBe('G[[a . b] c]');
    expect(shape.grid).toEqual(['A', '+', 'B', 'C']);
  });

  const SORT =
    '<SortExpressions><SortExpression><Value>=1</Value></SortExpression></SortExpressions>';
  const HEADER = '<TablixHeader><Size>1cm</Size><CellContents /></TablixHeader>';

  it.each([
    ['solo Group', ''],
    ['Group y SortExpressions', SORT],
    ['Group, SortExpressions y TablixHeader', SORT + HEADER],
  ])('en un grupo hoja con %s, TablixMembers va justo detrás', (_, extra) => {
    const leafGroup = `<TablixMember><Group Name="G" />${extra}<KeepWithGroup>None</KeepWithGroup></TablixMember>`;
    const fixture = openGrid({ rows: [['H'], ['D']], rowMembers: [leaf('h'), leafGroup] });
    const childTags = (): string[] =>
      tablixOf(fixture)
        .child('TablixRowHierarchy')!
        .child('TablixMembers')!
        .children('TablixMember')[1]!
        .children()
        .map((child) => child.tagName);
    const before = childTags();
    const xml = fixture.serialize();

    const outcome = mustApply(fixture, {
      cmd: 'addRowInsideGroup',
      id: 'T',
      row: 1,
      where: 'below',
    });
    expect(childTags()).toEqual([...before.slice(0, -1), 'TablixMembers', 'KeepWithGroup']);
    expect(validator.validate(fixture.serialize()).problems).toEqual([]);

    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(fixture.serialize()).toBe(xml);
  });

  it.each([
    ['above', ['H', '+', 'D']],
    ['below', ['H', 'D', '+']],
  ] as const)(
    'en un grupo hoja, %s: la fila nueva queda a ese lado de la original',
    (where, grid) => {
      const fixture = openGrid({ rows: [['H'], ['D']], rowMembers: [leaf('h'), group('G')] });
      const shape = roundTrip(fixture, { cmd: 'addRowInsideGroup', id: 'T', row: 1, where });
      expect(shape.grid).toEqual(grid);
      expect(shape.rowMembers).toBe('h G[. .]');
    },
  );
});

/* ------------------------------ combinación ----------------------------- */

describe('F2 · mergeCells: resultado exacto', () => {
  it.each<[string, GridSpec, number, number, string]>([
    ['no toca las celdas anteriores', { rows: [['A', 'B', 'C', 'D']] }, 1, 2, 'A | B c2 | _ | D'],
    [
      'amplía una combinación existente',
      { rows: [['A c2', '_', 'B', 'C']] },
      0,
      3,
      'A c3 | _ | _ | C',
    ],
    ['admite un ancla vacía', { rows: [['_', 'B', 'C']] }, 0, 2, '() c2 | _ | C'],
    ['admite una celda cubierta vacía', { rows: [['A', '_', 'C']] }, 0, 2, 'A c2 | _ | C'],
    ['quita el RowSpan redundante del ancla', { rows: [['A r1', 'B']] }, 0, 2, 'A c2 | _'],
    ['reescribe un ColSpan 1 ya presente', { rows: [['A c1', 'B']] }, 0, 2, 'A c2 | _'],
  ])('%s', (_, spec, col, colSpan, row) => {
    const command: DomainCommand = { cmd: 'mergeCells', id: 'T', row: 0, col, rowSpan: 1, colSpan };
    expect(roundTrip(openGrid(spec), command).grid).toEqual([row]);
  });

  it('entre dos RowSpan contiguos que no pisa, la combinación se admite', () => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B', 'C', 'D r2'],
        ['_', 'E', 'F', '_'],
      ],
    });
    const shape = roundTrip(fixture, {
      cmd: 'mergeCells',
      id: 'T',
      row: 1,
      col: 1,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(shape.grid).toEqual(['A r2 | B | C | D r2', '_ | E c2 | _ | _']);
  });

  it('bajo un RowSpan que ya terminó, la combinación se admite', () => {
    const fixture = openGrid({
      rows: [
        ['A r2', 'B'],
        ['_', 'C'],
        ['D', 'E'],
      ],
    });
    const shape = roundTrip(fixture, {
      cmd: 'mergeCells',
      id: 'T',
      row: 2,
      col: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(shape.grid[2]).toBe('D c2 | _');
  });
});

describe('F2 · unmergeCells: resultado exacto', () => {
  it.each<[string, GridSpec, number, string[]]>([
    ['rellena los huecos SSRS', { rows: [['M c3', '_', '_', 'Z']] }, 0, ['M | + | + | Z']],
    [
      'inserta en su columna las celdas que faltan (editor)',
      { rows: [['X', 'M c2', 'Y']], columns: 4 },
      1,
      ['X | M | + | Y'],
    ],
    [
      'rellena un bloque RowSpan×ColSpan sin tocar la fila siguiente',
      {
        rows: [
          ['M c2 r2', '_', 'B'],
          ['_', '_', 'C'],
          ['D', '_', 'F'],
        ],
      },
      0,
      ['M | + | B', '+ | + | C', 'D | _ | F'],
    ],
    [
      'rellena el hueco bajo un RowSpan sin tocar la fila siguiente',
      {
        rows: [
          ['M r2', 'B'],
          ['_', 'C'],
          ['_', 'D'],
        ],
      },
      0,
      ['M | B', '+ | C', '_ | D'],
    ],
  ])('%s', (_, spec, col, grid) => {
    const command: DomainCommand = { cmd: 'unmergeCells', id: 'T', row: 0, col };
    expect(roundTrip(openGrid(spec), command).grid).toEqual(grid);
  });
});

/* -------------------------------- formato ------------------------------- */

describe('F2 · formato de la celda de referencia', () => {
  const styled = (name: string, color: string, span = ''): string =>
    `<TablixCell><CellContents><Textbox Name="${name}"><Style><BackgroundColor>${color}</BackgroundColor></Style></Textbox>${span}</CellContents></TablixCell>`;

  function backgrounds(fixture: Fixture, row: number): (string | undefined)[] {
    const rowNode = bodyList(tablixOf(fixture), 'TablixRows', 'TablixRow')[row]!;
    return rowNode
      .child('TablixCells')!
      .children('TablixCell')
      .map((cell) => {
        const style = cell.child('CellContents')?.child('Textbox')?.child('Style');
        return style?.child('BackgroundColor')?.text();
      });
  }

  it('una celda vacía no toma prestado el formato de otra columna ni de un span que no llega', () => {
    // Fila 1: la columna 0 está vacía de verdad; la 1 la tapa el RowSpan de `Q`.
    const fixture = openGrid({
      rows: [
        [styled('P', 'Red'), styled('Q', 'Blue', '<RowSpan>2</RowSpan>')],
        ['_', '_'],
      ],
    });

    mustApply(fixture, { cmd: 'addRow', id: 'T', row: 2, where: 'below' });

    expect(backgrounds(fixture, 2)).toEqual([undefined, 'Blue']);
  });

  it('un textbox vecino sin párrafos presta igualmente su Style', () => {
    const fixture = openGrid({ rows: [[styled('P', 'Gold')]] });

    mustApply(fixture, { cmd: 'addRow', id: 'T', row: 1, where: 'below' });

    expect(backgrounds(fixture, 1)).toEqual(['Gold']);
  });
});

/* ---------------------------- bugs conocidos ---------------------------- */

/* Un rechazo no pasa por el journal: si el comando mutara el árbol antes de
 * devolver el error, el cambio se quedaría en el documento sin poder deshacerse. */
describe('regresión · un rechazo de estructura no modifica el documento', () => {
  it('deleteColumn: el RowSpan está en una fila posterior a la primera', () => {
    const fixture = openGrid({
      rows: [
        ['A', 'B'],
        ['C r2', 'D'],
        ['_', 'E'],
      ],
    });
    expectRejected(fixture, { cmd: 'deleteColumn', id: 'T', column: 0 }, 'columnHasVerticalMerge');
  });

  it('addRow rechazado por rowCoveredByMergedCells', () => {
    const fixture = openGrid({
      rows: [
        ['A c2 r2', '_'],
        ['_', '_'],
      ],
    });
    expectRejected(fixture, { cmd: 'addRow', id: 'T', row: 1 }, 'rowCoveredByMergedCells');
  });

  it('addRowInsideGroup rechazado no deja el grupo hoja convertido', () => {
    const fixture = openGrid({
      rows: [
        ['A c2 r2', '_'],
        ['_', '_'],
      ],
      rowMembers: [group('G'), leaf('b')],
    });
    expectRejected(
      fixture,
      { cmd: 'addRowInsideGroup', id: 'T', row: 0, where: 'below' },
      'rowCoveredByMergedCells',
    );
  });
});

/* La cobertura por `RowSpan` se decide sobre la rejilla intacta: releer filas ya
 * mutadas desplazaba el bloque cuando antes de él había otro `ColSpan`. */
describe('regresión · addColumn dentro de un bloque precedido por otro ColSpan', () => {
  it('la fila tapada por el bloque gana un relleno, no un textbox', () => {
    const fixture = openGrid({
      rows: [
        ['B c2', '_', 'A c2 r2', '_'],
        ['C', 'D', '_', '_'],
      ],
    });
    mustApply(fixture, { cmd: 'addColumn', id: 'T', column: 3 });
    expect(snapshot(fixture).grid).toEqual(['B c2 | _ | A c3 r2 | _ | _', 'C | D | _ | _ | _']);
  });
});

/* ---------------------------- rejillas dañadas -------------------------- */

/*
 * Ficheros editados a mano o por otras herramientas pueden traer cosas que el
 * editor no genera: spans en celdas de relleno, spans que se salen de la tabla,
 * filas incompletas o jerarquías que no cuadran con el body. El comando no debe
 * lanzar excepciones ni agravar el daño, y el undo sigue siendo byte-exacto.
 */

/** Aplica sin exigir XSD (la entrada puede no cumplirlo) y comprueba el undo. */
function applyDamaged(fixture: Fixture, command: DomainCommand, check: () => void): void {
  const before = fixture.serialize();
  const outcome = mustApply(fixture, command);
  check();
  expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
  expect(fixture.serialize()).toBe(before);
}

const rowNodes = (fixture: Fixture): RdlcNode[] =>
  bodyList(tablixOf(fixture), 'TablixRows', 'TablixRow');

describe('F2 · un relleno que declara spans no cuenta como celda', () => {
  // La celda `X` está bajo el `ColSpan` de `A` y declara sus propios spans.
  it('addColumn no alarga el ColSpan del relleno', () => {
    const fixture = openGrid({ rows: [['A c2', 'X c3', 'C', 'D']] });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column: 3 }).grid).toEqual([
      'A c2 | X c3 | C | + | D',
    ]);
  });

  it('addColumn no trata el RowSpan del relleno como un bloque sobre la fila de abajo', () => {
    const fixture = openGrid({
      rows: [
        ['A c2', 'X c2 r2', 'C'],
        ['D', 'E', 'F'],
      ],
    });
    expect(roundTrip(fixture, { cmd: 'addColumn', id: 'T', column: 2 }).grid).toEqual([
      'A c2 | X c2 r2 | + | C',
      'D | E | + | F',
    ]);
  });

  it('addRow no alarga el RowSpan del relleno ni deja huecos bajo él', () => {
    const fixture = openGrid({ rows: [['A c2', 'X r2', 'C']] });
    expect(roundTrip(fixture, { cmd: 'addRow', id: 'T', row: 1 }).grid).toEqual([
      'A c2 | X r2 | C',
      '+ | + | +',
    ]);
  });

  it('deleteColumn actúa sobre la celda real de la columna, no sobre el relleno', () => {
    const fixture = openGrid({ rows: [['A c2', 'X c2', 'C']] });
    expect(roundTrip(fixture, { cmd: 'deleteColumn', id: 'T', column: 2 }).grid).toEqual([
      'A c2 | X c2',
    ]);
  });

  it('mergeCells se niega a combinar celdas que el relleno dice cruzar', () => {
    expectRejected(
      openGrid({ rows: [['A c2', 'X c3', 'C', 'D']] }),
      { cmd: 'mergeCells', id: 'T', row: 0, col: 2, rowSpan: 1, colSpan: 2 },
      'selectionCutsMergedCell',
    );
  });
});

describe('F2 · deleteColumn quita el relleno de la columna borrada', () => {
  const filler = (label: string): string =>
    `<TablixCell><DataElementName>${label}</DataElementName></TablixCell>`;

  it.each([
    [0, ['p1']],
    [1, ['p2']],
    [2, ['p1']],
  ])('columna %i de un ColSpan 3: quedan %j', (column, expected) => {
    const fixture = openGrid({ rows: [['A c3', filler('p1'), filler('p2'), 'B']] });
    applyDamaged(fixture, { cmd: 'deleteColumn', id: 'T', column }, () => {
      const labels = rowNodes(fixture)[0]!
        .child('TablixCells')!
        .children('TablixCell')
        .flatMap((cell) => cell.child('DataElementName')?.text() ?? []);
      expect(labels).toEqual(expected);
    });
  });
});

describe('F2 · spans que se salen de la tabla y filas incompletas', () => {
  it('deleteColumn con un ColSpan mayor que la tabla solo acorta el span', () => {
    const fixture = openGrid({ rows: [['A c3', '_']] });
    applyDamaged(fixture, { cmd: 'deleteColumn', id: 'T', column: 0 }, () => {
      expect(snapshot(fixture).grid[0]!.startsWith('A c2')).toBe(true);
      expect(snapshot(fixture).widths).toBe('2cm');
    });
  });

  it('unmergeCells con un RowSpan mayor que la tabla separa las filas que existen', () => {
    const fixture = openGrid({
      rows: [
        ['A r4', 'B'],
        ['_', 'C'],
      ],
    });
    applyDamaged(fixture, { cmd: 'unmergeCells', id: 'T', row: 0, col: 0 }, () => {
      expect(snapshot(fixture).grid).toEqual(['A | B', '+ | C']);
    });
  });

  it('unmergeCells no añade un segundo contenido a un hueco que ya tenía uno', () => {
    // `Z` está bajo el RowSpan de `A` y aun así trae contenido.
    const fixture = openGrid({
      rows: [
        ['A r2', 'B'],
        ['Z', 'C'],
      ],
    });
    applyDamaged(fixture, { cmd: 'unmergeCells', id: 'T', row: 0, col: 0 }, () => {
      expect(textboxNames(tablixOf(fixture))).toEqual(['A', 'B', 'Z', 'C']);
      const cells = rowNodes(fixture)[1]!.child('TablixCells')!.children('TablixCell');
      expect(cells.map((cell) => cell.children('CellContents').length)).toEqual([1, 1]);
    });
  });

  /** Quita `TablixCells` de la fila 1. */
  const withoutCells = (spec: GridSpec): Fixture =>
    openXml(reportXml(spec), (tablix) => {
      bodyList(tablix, 'TablixRows', 'TablixRow')[1]!.child('TablixCells')!.remove();
    });

  it('unmergeCells salta una fila del span que no tiene TablixCells', () => {
    const fixture = withoutCells({
      rows: [
        ['A r2', 'B'],
        ['_', 'C'],
      ],
    });
    applyDamaged(fixture, { cmd: 'unmergeCells', id: 'T', row: 0, col: 0 }, () => {
      const [first, second] = rowNodes(fixture);
      expect(first!.child('TablixCells')!.children('TablixCell').map(cellShape)).toEqual([
        'A',
        'B',
      ]);
      expect(second!.child('TablixCells')).toBeUndefined();
    });
  });

  it('addColumn completa las demás filas aunque una no tenga TablixCells', () => {
    const fixture = withoutCells({
      rows: [
        ['A', 'B'],
        ['C', 'D'],
      ],
    });
    applyDamaged(fixture, { cmd: 'addColumn', id: 'T', column: 1 }, () => {
      const [first, second] = rowNodes(fixture);
      expect(first!.child('TablixCells')!.children('TablixCell').map(cellShape)).toEqual([
        'A',
        '+',
        'B',
      ]);
      expect(second!.child('TablixCells')).toBeUndefined();
      const members = tablixOf(fixture).child('TablixColumnHierarchy')!.child('TablixMembers')!;
      expect(members.children('TablixMember').map(memberShape)).toEqual(['c0', '.', 'c1']);
    });
  });
});

describe('F2 · medidas y formato cuando la vecina no los tiene', () => {
  it('addRow en un body sin filas usa el alto por defecto', () => {
    const fixture = openGrid({ rows: [], columns: 2, rowMembers: [] });
    const before = fixture.serialize();
    const outcome = mustApply(fixture, { cmd: 'addRow', id: 'T', row: 0 });
    expect(snapshot(fixture)).toMatchObject({ grid: ['+ | +'], heights: '0.5cm' });
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(fixture.serialize()).toBe(before);
  });

  it.each<[DomainCommand, 'heights' | 'widths', string]>([
    [{ cmd: 'addRow', id: 'T', row: 1, where: 'below' }, 'heights', '0.5cm'],
    [{ cmd: 'addColumn', id: 'T', column: 1, where: 'right' }, 'widths', '2cm'],
  ])('%o con una vecina sin medida usa la de por defecto', (command, dimension, expected) => {
    const fixture = openXml(reportXml({ rows: [['A']] }), (tablix) => {
      bodyList(tablix, 'TablixRows', 'TablixRow')[0]!.child('Height')!.remove();
      bodyList(tablix, 'TablixColumns', 'TablixColumn')[0]!.child('Width')!.remove();
    });
    applyDamaged(fixture, command, () => {
      expect(snapshot(fixture)[dimension].split(' ')[1]).toBe(expected);
    });
  });

  it('un párrafo vecino sin TextRuns presta igualmente su estilo', () => {
    const noRuns =
      '<TablixCell><CellContents><Textbox Name="P"><Paragraphs><Paragraph><Style><TextAlign>Center</TextAlign></Style></Paragraph></Paragraphs></Textbox></CellContents></TablixCell>';
    const fixture = openGrid({ rows: [[noRuns]] });
    applyDamaged(fixture, { cmd: 'addRow', id: 'T', row: 1, where: 'below' }, () => {
      const created = rowNodes(fixture)[1]!
        .child('TablixCells')!
        .child('TablixCell')!
        .child('CellContents')!
        .child('Textbox')!;
      const paragraph = created.child('Paragraphs')!.child('Paragraph')!;
      expect(paragraph.child('Style')?.child('TextAlign')?.text()).toBe('Center');
    });
  });
});

describe('F2 · borrado con una jerarquía que no cuadra con el body', () => {
  it.each<[string, GridSpec, DomainCommand, string]>([
    [
      'filas',
      { rows: [['A'], ['B']], rowMembers: [leaf('a')] },
      { cmd: 'deleteRow', id: 'T', row: 0 },
      'TablixRowHierarchy',
    ],
    [
      'columnas',
      { rows: [['A', 'B']], columnMembers: [leaf('a')] },
      { cmd: 'deleteColumn', id: 'T', column: 0 },
      'TablixColumnHierarchy',
    ],
  ])('al quitar el último miembro de %s se conserva el TablixMembers raíz', (_, spec, cmd, tag) => {
    const fixture = openGrid(spec);
    applyDamaged(fixture, cmd, () => {
      const root = tablixOf(fixture).child(tag)!.child('TablixMembers');
      expect(root?.children('TablixMember')).toEqual([]);
    });
  });

  it('un miembro al que le queda otro TablixMembers no se borra con la fila', () => {
    // El XSD admite repetir `TablixMembers` dentro de un miembro.
    const twice = `<TablixMember>${membersXml([leaf('b')])}${membersXml([leaf('extra')])}</TablixMember>`;
    const fixture = openGrid({ rows: [['A'], ['B']], rowMembers: [leaf('a'), twice] });
    applyDamaged(fixture, { cmd: 'deleteRow', id: 'T', row: 1 }, () => {
      expect(snapshot(fixture).rowMembers).toBe('a [extra]');
    });
  });
});
