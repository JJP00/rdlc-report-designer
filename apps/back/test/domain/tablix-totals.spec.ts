import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { corpusByName } from '../golden/fixtures.js';

/**
 * F2.c · fila de **totales del grupo** (`addTotalRow`): nace pegada al grupo
 * (encima/debajo) y precarga cada celda con el agregado de su columna, con el
 * ámbito del grupo. La heurística es documental: `Sum` si el campo aparece en
 * algún `Sum(` del informe; si no, `First` (campos no aditivos).
 *
 * Caso real: `LinesTable` (SalesCreditMemoESP), grupo `LineNo` sobre las filas
 * 2–3; la fila 3 es el detalle (`BTCNoOfBoxes` se suma en el informe,
 * `ItemReferenceNo_Line` no) y la fila 2 es un resumen con `ColSpan`.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

function open(name: string): {
  xml: string;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
  index: DocumentIndex;
} {
  const { xml } = corpusByName(name);
  const doc = adapter.parse(xml);
  return { xml, doc, index: DocumentIndex.build(doc.root) };
}

function rowsOf(tablix: RdlcNode | undefined): RdlcNode[] {
  return tablix?.child('TablixBody')?.child('TablixRows')?.children('TablixRow') ?? [];
}

/** Todos los `<Value>` no vacíos de una fila (en orden de documento). */
function rowValues(row: RdlcNode | undefined): string[] {
  const values: string[] = [];
  const walk = (node: RdlcNode): void => {
    if (node.tagName === 'Value') {
      const text = node.text();
      if (text) values.push(text);
    }
    for (const child of node.children()) walk(child);
  };
  if (row) walk(row);
  return values;
}

function memberAt(hierarchy: RdlcNode | undefined, path: number[]): RdlcNode | undefined {
  let container = hierarchy?.child('TablixMembers');
  let member: RdlcNode | undefined;
  for (const index of path) {
    member = container?.children('TablixMember')[index];
    if (!member) return undefined;
    const nested = member.child('TablixMembers');
    if (nested) container = nested;
  }
  return member;
}

describe('F2.c · addTotalRow', () => {
  it('debajo del grupo: Sum/First por columna, XSD válido y undo byte-exacto', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    expect(rowsOf(index.get('LinesTable'))).toHaveLength(5);

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'addTotalRow', id: 'LinesTable', row: 3, where: 'below' },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const rows = rowsOf(index.get('LinesTable'));
    expect(rows).toHaveLength(6);
    // Nace pegada al grupo: después de su última hoja (índice 4).
    const values = rowValues(rows[4]);
    // Columna a columna: `Sum` solo para los campos que el informe ya suma
    // (cajas, cantidad e importe); el resto no son aditivos y van con `First`.
    const total = (aggregate: string, field: string): string =>
      `=${aggregate}(Fields!${field}.Value, "LineNo")`;
    expect(values).toEqual([
      total('First', 'ItemReferenceNo_Line'),
      total('First', 'Description_Line'),
      total('First', 'BTCReturn_Reason_Code'),
      total('First', 'BTCCountryOfOriginCode'),
      total('Sum', 'BTCNoOfBoxes'),
      total('First', 'BTCUoMCode'),
      total('First', 'BTCApplied_Unit_Price_FDW'),
      total('Sum', 'BTCQuantity'),
      total('First', 'LineDiscountPercentText_Line'),
      total('Sum', 'LineAmount_Line'),
    ]);
    // El detalle no se ha tocado.
    expect(rowValues(rows[3])).toContain('=Fields!LineAmount_Line.Value');

    const problems = validator.validate(adapter.serialize(doc)).problems;
    expect(problems, problems.join(' | ')).toEqual([]);

    const undo = undoAll({ root: doc.root, index }, applied.value);
    expect(undo.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('encima del grupo: la fila nace antes de su primera hoja y el grupo baja', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'addTotalRow', id: 'LinesTable', row: 2, where: 'above' },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const rows = rowsOf(index.get('LinesTable'));
    expect(rows).toHaveLength(6);
    expect(rowValues(rows[2])).toContain('=Sum(Fields!BTCNoOfBoxes.Value, "LineNo")');
    // El grupo (miembro [3] tras el insertado) sigue siendo el mismo.
    const hierarchy = index.get('LinesTable')?.child('TablixRowHierarchy');
    const group = memberAt(hierarchy, [3]);
    expect(group?.child('Group')?.attribute('Name')).toBe('LineNo');

    const problems = validator.validate(adapter.serialize(doc)).problems;
    expect(problems, problems.join(' | ')).toEqual([]);

    const undo = undoAll({ root: doc.root, index }, applied.value);
    expect(undo.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('un grupo hoja también admite total (su fila es el grupo)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    const before = rowsOf(index.get('Tablix7'));
    expect(before).toHaveLength(1);

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'addTotalRow', id: 'Tablix7', row: 0, where: 'below' },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const rows = rowsOf(index.get('Tablix7'));
    expect(rows).toHaveLength(2);
    // El importe (sumado en el informe) se agrega con el ámbito del grupo y el
    // porcentaje (`Format(...)`, no aditivo) con `First`.
    expect(rowValues(rows[1])).toEqual([
      '=First(Fields!VATPct_VatAmountLine.Value, "VATIdentifier_VatAmountLine")',
      '=Sum(Fields!VATAmount_VatAmountLine.Value, "VATIdentifier_VatAmountLine")',
    ]);

    const undo = undoAll({ root: doc.root, index }, applied.value);
    expect(undo.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('se rechaza si la fila no está dentro de un grupo', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');
    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'addTotalRow', id: 'Tablix3', row: 0, where: 'below' },
    );
    expect(applied.isLeft()).toBe(true);
    if (applied.isLeft()) expect(applied.value.reason).toBe('rowNotInAGroup');
  });
});

/* ---------------------- reglas de la heurística -------------------------- */

const textbox = (name: string, value: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${value}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

let boxes = 0;
const cell = (value: string): string =>
  `<TablixCell><CellContents>${textbox(`Celda${(boxes += 1)}`, value)}</CellContents></TablixCell>`;

/**
 * Tablix `T` con las filas dadas y la jerarquía indicada. Fuera de la tabla,
 * el informe suma `Qty` y `Spaced` (este con espacio antes del paréntesis).
 */
function totalsXml(rows: string[][], members: string): string {
  const columnCount = rows[0]!.length;
  const tablixRows = rows
    .map(
      (cells) =>
        `<TablixRow><Height>1cm</Height><TablixCells>${cells.join('')}</TablixCells></TablixRow>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Tablix Name="T">
            <TablixBody>
              <TablixColumns>${'<TablixColumn><Width>2cm</Width></TablixColumn>'.repeat(columnCount)}</TablixColumns>
              <TablixRows>${tablixRows}</TablixRows>
            </TablixBody>
            <TablixColumnHierarchy><TablixMembers>${'<TablixMember />'.repeat(columnCount)}</TablixMembers></TablixColumnHierarchy>
            <TablixRowHierarchy><TablixMembers>${members}</TablixMembers></TablixRowHierarchy>
          </Tablix>
          ${textbox('Suma', '=Sum(Fields!Qty.Value)')}
          ${textbox('SumaConEspacio', '=Sum (Fields!Spaced.Value)')}
        </ReportItems>
        <Height>5cm</Height>
      </Body>
      <Width>16cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;
}

const staticMember = '<TablixMember />';
const groupMember = (name: string, ...children: string[]): string =>
  `<TablixMember><Group Name="${name}" />${
    children.length ? `<TablixMembers>${children.join('')}</TablixMembers>` : ''
  }</TablixMember>`;

/** `Value` del textbox de cada celda de una fila (`''` si queda vacía). */
function cellValues(row: RdlcNode): string[] {
  return row
    .child('TablixCells')!
    .children('TablixCell')
    .map((entry) => rowValues(entry)[0] ?? '');
}

/** Inserta el total, valida el XSD, comprueba el undo y devuelve las filas. */
function totalsOf(xml: string, row: number, where: 'above' | 'below' = 'below'): string[][] {
  const doc = adapter.parse(xml);
  const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
  const before = adapter.serialize(doc);

  const applied = applyCommand(ctx, { cmd: 'addTotalRow', id: 'T', row, where });
  if (applied.isLeft()) throw new Error(`Rechazado: ${applied.value.reason}`);
  const problems = validator.validate(adapter.serialize(doc)).problems;
  expect(problems, problems.join(' | ')).toEqual([]);
  const result = rowsOf(ctx.index.get('T')).map(cellValues);

  expect(undoAll(ctx, applied.value).isRight()).toBe(true);
  expect(adapter.serialize(doc)).toBe(before);
  return result;
}

describe('F2.c · addTotalRow: qué agrega cada columna', () => {
  it.each([
    ['un campo que el informe ya suma', cell('=Fields!Qty.Value'), '=Sum(Fields!Qty.Value, "G")'],
    [
      'un campo sumado con espacio antes del paréntesis',
      cell('=Fields!Spaced.Value'),
      '=Sum(Fields!Spaced.Value, "G")',
    ],
    ['un campo que nadie suma', cell('=Fields!Name.Value'), '=First(Fields!Name.Value, "G")'],
    [
      'el mismo campo repetido en la expresión',
      cell('=Fields!Name.Value &amp; Fields!Name.Value'),
      '=First(Fields!Name.Value, "G")',
    ],
    ['dos campos distintos', cell('=Fields!Name.Value &amp; Fields!Qty.Value'), ''],
    ['una expresión sin campos', cell('=Today()'), ''],
    ['un literal que parece una referencia', cell('Fields!Qty.Value'), ''],
    [
      'un item que no es un textbox',
      '<TablixCell><CellContents><Line Name="L" /></CellContents></TablixCell>',
      '',
    ],
    ['una celda vacía', '<TablixCell />', ''],
  ])('%s', (_, detail, expected) => {
    // La segunda columna garantiza que la fila nueva sigue alineada.
    const xml = totalsXml([[detail, cell('=Fields!Qty.Value')]], groupMember('G'));
    expect(totalsOf(xml, 0)[1]).toEqual([expected, '=Sum(Fields!Qty.Value, "G")']);
  });

  it('manda la última fila del grupo; si no aporta campo, la de encima; nunca las de fuera', () => {
    const xml = totalsXml(
      [
        [cell('=Fields!Qty.Value'), cell('=Fields!Qty.Value'), cell('Resumen')],
        [cell('=Fields!Name.Value'), cell('Etiqueta'), cell('')],
        [cell('=Fields!Qty.Value'), cell('=Fields!Name.Value'), cell('=Fields!Name.Value')],
      ],
      groupMember('G', staticMember, staticMember) + staticMember,
    );
    expect(totalsOf(xml, 0)[2]).toEqual([
      '=First(Fields!Name.Value, "G")',
      '=Sum(Fields!Qty.Value, "G")',
      '',
    ]);
  });

  it('un ColSpan del detalle presta su campo a todas las columnas que cubre', () => {
    // El XSD admite los spans antes del item dentro de `CellContents`.
    const spanned = `<TablixCell><CellContents><ColSpan>2</ColSpan><RowSpan>1</RowSpan>${textbox('Ancha', '=Fields!Qty.Value')}</CellContents></TablixCell>`;
    const xml = totalsXml(
      [[spanned, '<TablixCell />', cell('=Fields!Name.Value')]],
      groupMember('G'),
    );
    expect(totalsOf(xml, 0)[1]).toEqual([
      '=Sum(Fields!Qty.Value, "G")',
      '=Sum(Fields!Qty.Value, "G")',
      '=First(Fields!Name.Value, "G")',
    ]);
  });

  it.each<[string, number, 'above' | 'below', number, string]>([
    ['interior (debajo)', 2, 'below', 4, '=First(Fields!Detalle.Value, "Interior")'],
    ['interior (encima)', 3, 'above', 2, '=First(Fields!Detalle.Value, "Interior")'],
    ['exterior', 1, 'above', 1, '=First(Fields!Detalle.Value, "Exterior")'],
  ])('con grupos anidados usa el ámbito del grupo %s', (_, row, where, at, expected) => {
    const xml = totalsXml(
      [
        [cell('=Fields!Cabecera.Value')],
        [cell('=Fields!Subtitulo.Value')],
        [cell('Etiqueta')],
        [cell('=Fields!Detalle.Value')],
        [cell('=Fields!Pie.Value')],
      ],
      staticMember +
        groupMember('Exterior', staticMember, groupMember('Interior', staticMember, staticMember)) +
        staticMember,
    );
    const result = totalsOf(xml, row, where);
    expect(result).toHaveLength(6);
    expect(result[at]).toEqual([expected]);
  });
});

describe('F2.c · addTotalRow con rejillas o textos incompletos', () => {
  /** Inserta el total sin exigir XSD (la entrada ya viene dañada) y comprueba el undo. */
  function damagedTotals(xml: string, where: 'above' | 'below' = 'below'): string[][] {
    const doc = adapter.parse(xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
    const before = adapter.serialize(doc);
    const applied = applyCommand(ctx, { cmd: 'addTotalRow', id: 'T', row: 0, where });
    if (applied.isLeft()) throw new Error(`Rechazado: ${applied.value.reason}`);
    const result = rowsOf(ctx.index.get('T')).map(cellValues);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
    return result;
  }

  const run = (inner: string): string =>
    `<TablixCell><CellContents><Textbox Name="Roto">${inner}</Textbox></CellContents></TablixCell>`;

  it.each([
    ['sin Paragraph', '<Paragraphs />'],
    ['sin TextRuns', '<Paragraphs><Paragraph /></Paragraphs>'],
    ['sin TextRun', '<Paragraphs><Paragraph><TextRuns /></Paragraph></Paragraphs>'],
    [
      'sin Value',
      '<Paragraphs><Paragraph><TextRuns><TextRun /></TextRuns></Paragraph></Paragraphs>',
    ],
  ])('un textbox de detalle %s deja su total vacío', (_, inner) => {
    const xml = totalsXml([[run(inner), cell('=Fields!Qty.Value')]], groupMember('G'));
    expect(damagedTotals(xml)[1]).toEqual(['', '=Sum(Fields!Qty.Value, "G")']);
  });

  it('una fila corta (sin celda en esa columna) cede el campo a la fila de encima', () => {
    const xml = totalsXml(
      [[cell('=Fields!Name.Value'), cell('=Fields!Qty.Value')], [cell('=Fields!Name.Value')]],
      groupMember('G', staticMember, staticMember),
    );
    expect(damagedTotals(xml)[2]).toEqual([
      '=First(Fields!Name.Value, "G")',
      '=Sum(Fields!Qty.Value, "G")',
    ]);
  });

  const SURPLUS_LEAVES = (): string =>
    totalsXml([[cell('=Fields!Qty.Value')]], groupMember('G', staticMember, staticMember));

  it('un grupo con más hojas que filas toma los campos de las filas que existen', () => {
    expect(damagedTotals(SURPLUS_LEAVES(), 'above')).toEqual([
      ['=Sum(Fields!Qty.Value, "G")'],
      ['=Fields!Qty.Value'],
    ]);
  });

  /*
   * BUG · con más hojas que filas, `below` pide insertar más allá del final del
   * body y `coverByRowSpan` lee `rows[index]!` sin que exista: el dominio lanza
   * un `TypeError` en vez de devolver un `Either`. Pasa también por
   * `addRowOutsideGroup`. Al corregirlo, quita `.fails`.
   */
  it.fails.each(['addTotalRow', 'addRowOutsideGroup'] as const)(
    '%s debajo de un grupo con más hojas que filas no lanza una excepción',
    (cmd) => {
      const doc = adapter.parse(SURPLUS_LEAVES());
      const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
      expect(() => applyCommand(ctx, { cmd, id: 'T', row: 0, where: 'below' })).not.toThrow();
    },
  );

  it('el relleno de un ColSpan no presta campo aunque declare su propio ColSpan', () => {
    const wide = (name: string, value: string): string =>
      `<TablixCell><CellContents>${textbox(name, value)}<ColSpan>2</ColSpan></CellContents></TablixCell>`;
    // Columnas 0-1 bajo `Ancla`; su relleno (columna 1) dice cubrir también la 2.
    const xml = totalsXml(
      [
        [
          wide('Ancla', '=Fields!Qty.Value'),
          wide('Relleno', '=Fields!Oculto.Value'),
          cell('=Fields!Name.Value'),
        ],
      ],
      groupMember('G'),
    );
    expect(damagedTotals(xml)[1]).toEqual([
      '=Sum(Fields!Qty.Value, "G")',
      '=Sum(Fields!Qty.Value, "G")',
      '=First(Fields!Name.Value, "G")',
    ]);
  });

  it('un Sum( escrito en un texto que no es una expresión del informe no cuenta', () => {
    const xml = totalsXml([[cell('=Fields!Name.Value')]], groupMember('G')).replace(
      '<ReportSections>',
      '<Description>Pendiente: Sum(Fields!Name.Value)</Description><ReportSections>',
    );
    expect(totalsOf(xml, 0)[1]).toEqual(['=First(Fields!Name.Value, "G")']);
  });
});
