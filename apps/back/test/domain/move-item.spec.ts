import type { ScopeRef } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import { appliedOf, undoAll } from './command-test-utils.js';

/**
 * G3 · `moveItem`: reparentar/reordenar (drag&drop) con un solo paso de undo.
 *
 * - `SalesCreditMemoESP · Rectangle1` (cabecera) tiene 8 textboxes hermanos.
 * - `BTCWhseShipment · Rectangle3` es un rectángulo **con tamaño explícito**
 *   (2.09 × 0.57 cm): al meterle un hijo que se sale, crece.
 */

const adapter = new TrueFormatXmlAdapter();

function open(name: string): {
  xml: string;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
  index: DocumentIndex;
} {
  const { xml } = corpusByName(name);
  const doc = adapter.parse(xml);
  return { xml, doc, index: DocumentIndex.build(doc.root) };
}

/** Nombres de los items dentro del `ReportItems` de un contenedor. */
function childNames(node: ReturnType<DocumentIndex['get']>): string[] {
  const items = node?.child('ReportItems');
  if (!items) return [];
  return items
    .children()
    .map((child) => child.attribute('Name'))
    .filter((name): name is string => name !== undefined);
}

/** Primer textbox dentro de una celda de Tablix que no declara longitudes. */
function findCellTextbox(index: DocumentIndex): string | undefined {
  for (const name of index.names()) {
    const node = index.get(name);
    if (!node || node.tagName !== 'Textbox' || node.child('Width')) continue;
    let current = node.parent;
    while (current && current.tagName !== 'TablixCell') current = current.parent;
    if (current) return name;
  }
  return undefined;
}

describe('G3 · moveItem', () => {
  it('saca un textbox de un rectángulo al cuerpo, con su posición nueva', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Textbox4',
        toScope: { kind: 'body' },
        toIndex: 0,
        top: { value: 5, unit: 'cm' },
        left: { value: 6, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const rebuilt = DocumentIndex.build(doc.root);
    const moved = rebuilt.get('Textbox4');
    // Se actualizan las etiquetas que ya traía (sin duplicarlas).
    expect(moved?.children('Top').map((tag) => tag.text())).toEqual(['5cm']);
    expect(moved?.children('Left').map((tag) => tag.text())).toEqual(['6cm']);
    expect(moved?.parent?.tagName).toBe('ReportItems');
    expect(moved?.parent?.parent?.tagName).toBe('Body');
    // Y ya no cuelga de Rectangle1.
    expect(childNames(rebuilt.get('Rectangle1'))).not.toContain('Textbox4');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('al entrar en el cuerpo materializa Width/Height (RB estira los items sin tamaño)', () => {
    const { xml, doc, index } = open('SalesShipment.rdlc');
    // Un textbox dentro de una celda no declara longitudes (las pone la celda).
    const cellTextbox = findCellTextbox(index);
    expect(cellTextbox).toBeDefined();
    if (!cellTextbox) return;

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: cellTextbox,
        toScope: { kind: 'body' },
        toIndex: 0,
        top: { value: 2, unit: 'cm' },
        left: { value: 3, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const moved = DocumentIndex.build(doc.root).get(cellTextbox);
    expect(moved?.parent?.parent?.tagName).toBe('Body');
    expect(moved?.child('Top')?.text()).toBe('2cm');
    expect(moved?.child('Left')?.text()).toBe('3cm');
    // Sin tamaño, Report Builder lo estira a toda la banda y tapa la tabla.
    expect(moved?.child('Width')?.text()).toBe('5cm');
    expect(moved?.child('Height')?.text()).toBe('1cm');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('al entrar en una celda quita Top/Left (los pone la celda) y el undo los restaura', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');
    // La celda (0,0) la ocupa `Rectangle3`: se vacía antes (una celda, un item).
    const emptied = applyCommand(
      { root: doc.root, index },
      { cmd: 'deleteItem', id: 'Rectangle3' },
    );
    expect(emptied.isRight()).toBe(true);
    const before = adapter.serialize(doc);
    const textbox = index.get('Textbox17')!;
    expect(textbox.child('Top')).toBeDefined();
    expect(textbox.child('Left')).toBeDefined();

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Textbox17',
        toScope: { kind: 'tablixCell', id: 'Tablix2', row: 0, col: 0 },
        toIndex: 0,
        // Aunque el arrastre traiga posición, dentro de una celda no se escribe.
        top: { value: 1, unit: 'cm' },
        left: { value: 1, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const moved = DocumentIndex.build(doc.root).get('Textbox17')!;
    expect(moved.parent?.parent?.tagName).toBe('TablixCell');
    expect(moved.child('Top')).toBeUndefined();
    expect(moved.child('Left')).toBeUndefined();

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it('rechaza mover un elemento dentro de sí mismo o de un descendiente', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');

    const intoItself = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Rectangle3',
        toScope: { kind: 'rectangle', id: 'Rectangle3' },
        toIndex: 0,
      },
    );
    expect(intoItself.isLeft()).toBe(true);
    if (intoItself.isLeft()) expect(intoItself.value.reason).toBe('moveIntoSelf');

    // `BTC_Header_Carrier` cuelga de `Rectangle3`: mover el padre ahí es un ciclo.
    const intoDescendant = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Rectangle3',
        toScope: { kind: 'rectangle', id: 'BTC_Header_Carrier' },
        toIndex: 0,
      },
    );
    expect(intoDescendant.isLeft()).toBe(true);
    if (intoDescendant.isLeft()) expect(intoDescendant.value.reason).toBe('moveIntoSelf');
  });

  it('reordena dentro del mismo contenedor (el índice cuenta el item en su sitio)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    // Rectangle1: [Textbox4, Textbox17, …, Textbox18]; mover el primero al final.
    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Textbox4',
        toScope: { kind: 'rectangle', id: 'Rectangle1' },
        toIndex: 8,
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const rebuilt = DocumentIndex.build(doc.root);
    expect(childNames(rebuilt.get('Rectangle1')).at(-1)).toBe('Textbox4');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('el rectángulo destino con tamaño explícito crece para envolver al hijo', () => {
    const { xml, doc, index } = open('BTCWhseShipment.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'Textbox24',
        toScope: { kind: 'rectangle', id: 'Rectangle3' },
        toIndex: 0,
        top: { value: 2, unit: 'cm' },
        left: { value: 3, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    // De 2.09 × 0.57 cm a 3 × 2: el textbox no declara tamaño (venía de una
    // celda), así que el rectángulo llega hasta su esquina.
    expect(appliedOf(applied.value, 'Rectangle3')).toEqual({
      width: { value: 3, unit: 'cm' },
      height: { value: 2, unit: 'cm' },
    });

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

const textbox = (name: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${name}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

function report(items: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
    `<ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>10cm</Height></Body><Width>15cm</Width></ReportSection></ReportSections></Report>`
  );
}

function openXml(xml: string): {
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
  index: DocumentIndex;
} {
  const doc = adapter.parse(xml);
  return { doc, index: DocumentIndex.build(doc.root) };
}

describe('moveItem · índice de destino', () => {
  const XML = report(
    `${textbox('A')}${textbox('B')}${textbox('C')}${textbox('D')}<Rectangle Name="R"><ReportItems>${textbox('X')}${textbox('Y')}</ReportItems></Rectangle>`,
  );

  // El índice se cuenta como lo ve quien arrastra: con el item aún en su sitio.
  it.each([
    ['A', 0, 'ABCD'],
    ['A', 1, 'ABCD'],
    ['A', 3, 'BCAD'],
    ['A', 4, 'BCDA'],
    ['B', 3, 'ACBD'],
    ['B', 4, 'ACDB'],
    ['C', 1, 'ACBD'],
    ['C', 2, 'ABCD'],
    ['C', 3, 'ABCD'],
    ['D', 0, 'DABC'],
    // Desde otro contenedor no hay hueco que descontar.
    ['X', 2, 'ABXCD'],
  ])('%s a la posición %i deja %s', (id, toIndex, expected) => {
    const { doc, index } = openXml(XML);
    const body = index.get('A')!.parent!;

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'moveItem', id, toScope: { kind: 'body' }, toIndex },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const order = body
      .children('Textbox')
      .map((node) => node.attribute('Name'))
      .join('');
    expect(order).toBe(expected);
    expect(undoAll({ root: doc.root, index }, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(XML);
  });
});

describe('moveItem · posición dentro de un rectángulo', () => {
  const XML = report(
    '<Textbox Name="A"><Top>1cm</Top><Left>1cm</Left></Textbox><Rectangle Name="R"><Height>5cm</Height><Width>5cm</Width></Rectangle>',
  );

  it('sustituye la posición que traía y el undo recupera la anterior', () => {
    const { doc, index } = openXml(XML);
    const ctx = { root: doc.root, index };

    const applied = applyCommand(ctx, {
      cmd: 'moveItem',
      id: 'A',
      toScope: { kind: 'rectangle', id: 'R' },
      toIndex: 0,
      top: { value: 2, unit: 'cm' },
      left: { value: 3, unit: 'cm' },
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    const moved = DocumentIndex.build(doc.root).get('A')!;
    expect(moved.children().map((tag) => `${tag.tagName}=${tag.text()}`)).toEqual([
      'Top=2cm',
      'Left=3cm',
    ]);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(XML);
  });
});

describe('moveItem · rechazos y límites', () => {
  it('un id que no existe se rechaza indicando cuál', () => {
    const { doc, index } = openXml(report(textbox('A')));

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'moveItem', id: 'Nadie', toScope: { kind: 'body' }, toIndex: 0 },
    );

    expect(applied.isLeft() && applied.value.reason).toBe('itemMissing');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'Nadie' });
  });

  it('un item ya eliminado (índice sin reconstruir) se rechaza sin reinsertarlo', () => {
    const { doc, index } = openXml(report(`${textbox('A')}${textbox('B')}`));
    const ctx = { root: doc.root, index };
    expect(applyCommand(ctx, { cmd: 'deleteItem', id: 'A' }).isRight()).toBe(true);
    const after = adapter.serialize(doc);

    const applied = applyCommand(ctx, {
      cmd: 'moveItem',
      id: 'A',
      toScope: { kind: 'body' },
      toIndex: 0,
    });

    expect(applied.isLeft() && applied.value.reason).toBe('itemHasNoContainer');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'A' });
    expect(adapter.serialize(doc)).toBe(after);
  });

  it('al entrar en una celda no se redimensiona el rectángulo que envuelve el Tablix', () => {
    // El Tablix ya se sale del rectángulo: solo crece un destino que sea rectángulo.
    const tablix =
      '<Tablix Name="T"><TablixBody><TablixColumns><TablixColumn><Width>5cm</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><Height>1cm</Height><TablixCells><TablixCell><CellContents /></TablixCell></TablixCells></TablixRow></TablixRows></TablixBody><Height>1cm</Height><Width>5cm</Width></Tablix>';
    const { doc, index } = openXml(
      report(
        `${textbox('A')}<Rectangle Name="Fuera"><ReportItems>${tablix}</ReportItems><Height>1cm</Height><Width>2cm</Width></Rectangle>`,
      ),
    );

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'moveItem',
        id: 'A',
        toScope: { kind: 'tablixCell', id: 'T', row: 0, col: 0 },
        toIndex: 0,
      },
    );

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(applied.value.applied).toBeUndefined();
    expect(index.get('Fuera')?.child('Width')?.text()).toBe('2cm');
  });

  // Regresión (antes del arreglo): el contenedor destino se crea **antes** de detectar el ciclo y el
  // rechazo deja un `<ReportItems>` vacío (XSD inválido) en el rectángulo.
  it('mover un rectángulo vacío dentro de sí mismo no modifica el documento', () => {
    const xml = report('<Rectangle Name="R"><Height>1cm</Height></Rectangle>');
    const { doc, index } = openXml(xml);

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'moveItem', id: 'R', toScope: { kind: 'rectangle', id: 'R' }, toIndex: 0 },
    );

    expect(applied.isLeft() && applied.value.reason).toBe('moveIntoSelf');
    expect(adapter.serialize(doc)).toBe(xml);
  });

  const OCCUPIED_TABLIX =
    `<Tablix Name="T"><TablixCorner><TablixCornerRows><TablixCornerRow><TablixCornerCell><CellContents>${textbox('Esquina')}</CellContents></TablixCornerCell></TablixCornerRow></TablixCornerRows></TablixCorner>` +
    `<TablixColumnHierarchy><TablixMembers><TablixMember><TablixHeader><Size>1cm</Size><CellContents>${textbox('Cabecera')}</CellContents></TablixHeader></TablixMember></TablixMembers></TablixColumnHierarchy></Tablix>`;

  // Regresión (antes del arreglo): `insertItem` y el pegado rechazan una cabecera o esquina ocupada;
  // `moveItem` no lo comprueba y deja dos report items en la misma celda.
  it.each<[string, ScopeRef, string]>([
    [
      'una cabecera',
      { kind: 'tablixHeader', id: 'T', axis: 'column', path: [0] },
      'headerCellOccupied',
    ],
    ['una esquina', { kind: 'tablixCorner', id: 'T', row: 0, col: 0 }, 'cornerCellOccupied'],
  ])('mover a %s ocupada se rechaza', (_name, toScope, reason) => {
    const { doc, index } = openXml(report(`${textbox('A')}${OCCUPIED_TABLIX}`));

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'moveItem', id: 'A', toScope, toIndex: 0 },
    );

    expect(applied.isLeft() && applied.value.reason).toBe(reason);
  });
});
