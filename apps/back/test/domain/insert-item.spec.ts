import type { NewItemSpec, ScopeRef } from '@rdlc-designer/contracts';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { appliedOf, undoAll } from './command-test-utils.js';

/**
 * `insertItem` sobre un informe mínimo: el XML exacto de cada tipo de item, los
 * nombres libres, la normalización de la posición según el destino y los
 * rechazos. El corpus real se cubre en `item-commands.spec.ts`.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

const textbox = (name: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${name}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

/** Cuerpo 15 × 5 cm, encabezado de 2 cm y pie de 1 cm, cada banda con un item. */
function report(bodyItems = textbox('Existente'), extra = ''): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
    '<ReportSections><ReportSection>' +
    `<Body><ReportItems>${bodyItems}</ReportItems><Height>5cm</Height></Body>` +
    '<Width>15cm</Width>' +
    `<Page><PageHeader><Height>2cm</Height><ReportItems>${textbox('EnCabecera')}</ReportItems></PageHeader>` +
    `<PageFooter><Height>1cm</Height><ReportItems>${textbox('EnPie')}</ReportItems></PageFooter></Page>` +
    `</ReportSection></ReportSections>${extra}</Report>`
  );
}

function open(xml = report()): {
  ctx: CommandContext;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
} {
  const doc = adapter.parse(xml);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

const GEOMETRY = { top: cm(1), left: cm(2), width: cm(4), height: cm(0.5) };

function insert(
  ctx: CommandContext,
  item: NewItemSpec,
  scope: ScopeRef = { kind: 'body' },
  index = 0,
) {
  return applyCommand(ctx, { cmd: 'insertItem', scope, index, item });
}

/** XML del elemento `<tag Name="name">…</tag>` completo. */
function elementXml(output: string, tag: string, name: string): string {
  const start = output.indexOf(`<${tag} Name="${name}"`);
  const end = output.indexOf(`</${tag}>`, start);
  return start === -1 ? '' : output.slice(start, end + tag.length + 3);
}

const xsdProblems = (xml: string): string[] => validator.validate(xml).problems;

const EMPTY_TEXT_CONTENT =
  '<CanGrow>true</CanGrow><Paragraphs><Paragraph><TextRuns><TextRun><Value></Value></TextRun></TextRuns></Paragraph></Paragraphs>';

const GEOMETRY_XML = '<Top>1cm</Top><Left>2cm</Left><Height>0.5cm</Height><Width>4cm</Width>';

describe('insertItem · XML de cada tipo', () => {
  it.each([
    ['textbox', 'Textbox', 'Textbox1', EMPTY_TEXT_CONTENT],
    ['rectangle', 'Rectangle', 'Rectangle1', ''],
    ['line', 'Line', 'Line1', ''],
    ['image', 'Image', 'Image1', '<Source>External</Source><Sizing>FitProportional</Sizing>'],
  ] as const)(
    '%s sin nombre nace como %s con un nombre libre y solo sus hijos obligatorios',
    (kind, tag, name, content) => {
      const { ctx, doc } = open();

      const applied = insert(ctx, { kind, ...GEOMETRY });

      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(applied.value.createdId).toBe(name);
      expect(applied.value.applied).toEqual([{ id: name, values: { kind, ...GEOMETRY } }]);
      const geometry = GEOMETRY_XML;
      expect(elementXml(adapter.serialize(doc), tag, name)).toBe(
        `<${tag} Name="${name}">${geometry}${content}</${tag}>`,
      );
    },
  );

  // `Image` exige `Value` para el XSD: se rellena después con `setImageOptions`.
  it.each(['textbox', 'rectangle', 'line'] as const)('%s recién insertado valida XSD', (kind) => {
    const { ctx, doc } = open();
    expect(xsdProblems(adapter.serialize(doc))).toEqual([]);

    expect(insert(ctx, { kind, ...GEOMETRY }).isRight()).toBe(true);

    expect(xsdProblems(adapter.serialize(doc))).toEqual([]);
  });

  it('se coloca en el índice pedido entre sus hermanos', () => {
    const { ctx } = open(report(`${textbox('A')}${textbox('B')}`));

    expect(
      insert(ctx, { kind: 'line', name: 'Medio', ...GEOMETRY }, { kind: 'body' }, 1).isRight(),
    ).toBe(true);

    const items = ctx.index.get('A')!.parent!.children();
    expect(items.map((node) => node.attribute('Name'))).toEqual(['A', 'Medio', 'B']);
  });
});

describe('insertItem · Tablix nuevo', () => {
  const rows = (tablix: RdlcNode): RdlcNode[] =>
    tablix.child('TablixBody')!.child('TablixRows')!.children('TablixRow');

  it('reparte el tamaño total en 3 columnas y 2 filas y valida XSD', () => {
    const { ctx, doc } = open();

    const applied = insert(ctx, {
      kind: 'tablix',
      top: cm(1),
      left: cm(2),
      width: cm(9),
      height: cm(2),
    });

    expect(applied.isRight() && applied.value.createdId).toBe('Tablix1');
    const tablix = DocumentIndex.build(doc.root).get('Tablix1')!;
    const columns = tablix.child('TablixBody')!.child('TablixColumns')!.children('TablixColumn');
    expect(columns.map((column) => column.child('Width')?.text())).toEqual(['3cm', '3cm', '3cm']);
    expect(rows(tablix).map((row) => row.child('Height')?.text())).toEqual(['1cm', '1cm']);
    expect(['Top', 'Left', 'Height', 'Width'].map((tag) => tablix.child(tag)?.text())).toEqual([
      '1cm',
      '2cm',
      '2cm',
      '9cm',
    ]);
    expect(xsdProblems(adapter.serialize(doc))).toEqual([]);
  });

  it('las seis celdas nacen con textboxes vacíos y con nombres que saltan los usados', () => {
    // `textbox2` ya existe: ni siquiera con otra caja se puede repetir.
    const { ctx, doc } = open(report(textbox('textbox2')));

    expect(insert(ctx, { kind: 'tablix', ...GEOMETRY }).isRight()).toBe(true);

    const textboxes = rows(DocumentIndex.build(doc.root).get('Tablix1')!).flatMap((row) =>
      row
        .child('TablixCells')!
        .children('TablixCell')
        .map((cell) => cell.child('CellContents')!.child('Textbox')!),
    );
    expect(textboxes.map((node) => node.attribute('Name'))).toEqual([
      'Textbox1',
      'Textbox3',
      'Textbox4',
      'Textbox5',
      'Textbox6',
      'Textbox7',
    ]);
    expect(elementXml(adapter.serialize(doc), 'Textbox', 'Textbox1')).toBe(
      `<Textbox Name="Textbox1">${EMPTY_TEXT_CONTENT}</Textbox>`,
    );
  });
});

describe('insertItem · normalización de la posición', () => {
  const far = { top: cm(999), left: cm(999), width: cm(4), height: cm(0.5) };
  const negative = { top: cm(-3), left: cm(-2), width: cm(4), height: cm(0.5) };

  it.each([
    ['body', 4.5],
    ['pageHeader', 1.5],
    ['pageFooter', 0.5],
  ] as const)('en %s no se sale de **su** banda', (kind, maxTop) => {
    const { ctx } = open();

    const applied = insert(ctx, { kind: 'line', name: 'Lejos', ...far }, { kind });

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(appliedOf(applied.value, 'Lejos')).toMatchObject({ top: cm(maxTop), left: cm(11) });
  });

  const CELL = '<TablixCornerCell><CellContents /></TablixCornerCell>';
  const NESTED =
    '<Rectangle Name="Box"><Height>1cm</Height><Width>2cm</Width></Rectangle>' +
    `<Tablix Name="T"><TablixCorner><TablixCornerRows><TablixCornerRow>${CELL}</TablixCornerRow></TablixCornerRows></TablixCorner>` +
    '<TablixColumnHierarchy><TablixMembers><TablixMember><TablixHeader><Size>1cm</Size><CellContents /></TablixHeader></TablixMember></TablixMembers></TablixColumnHierarchy></Tablix>';

  it.each([
    ['un rectángulo', { kind: 'rectangle', id: 'Box' }],
    ['una cabecera de miembro', { kind: 'tablixHeader', id: 'T', axis: 'column', path: [0] }],
    ['una esquina', { kind: 'tablixCorner', id: 'T', row: 0, col: 0 }],
  ] as [string, ScopeRef][])(
    'dentro de %s las coordenadas son locales: solo se impide que sean negativas',
    (_name, scope) => {
      const beyond = open(report(NESTED));
      const applied = insert(beyond.ctx, { kind: 'line', name: 'Lejos', ...far }, scope);
      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(appliedOf(applied.value, 'Lejos')).toMatchObject({ top: cm(999), left: cm(999) });

      const below = open(report(NESTED));
      const clamped = insert(below.ctx, { kind: 'line', name: 'Debajo', ...negative }, scope);
      expect(clamped.isRight()).toBe(true);
      if (!clamped.isRight()) return;
      expect(appliedOf(clamped.value, 'Debajo')).toMatchObject({ top: cm(0), left: cm(0) });
    },
  );
});

describe('insertItem · nombres', () => {
  const GROUPED =
    '<Tablix Name="T"><TablixRowHierarchy><TablixMembers><TablixMember><Group Name="PorCliente" /></TablixMember></TablixMembers></TablixRowHierarchy></Tablix>';

  it.each([
    ['el de otro item', 'Existente'],
    ['el de otro item con otras mayúsculas', 'EXISTENTE'],
    ['el de un grupo', 'PorCliente'],
    ['el de un grupo con otras mayúsculas', 'porcliente'],
  ])('rechaza %s indicando el nombre y sin tocar el documento', (_name, name) => {
    const xml = report(`${textbox('Existente')}${GROUPED}`);
    const { ctx, doc } = open(xml);

    const applied = insert(ctx, { kind: 'textbox', name, ...GEOMETRY });

    expect(applied.isLeft() && applied.value.reason).toBe('nameTaken');
    expect(applied.isLeft() && applied.value.params).toEqual({ name });
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('acepta el nombre de un campo de DataSet (no comparte espacio de nombres)', () => {
    const fields =
      '<DataSets><DataSet Name="Ventas"><Fields><Field Name="Importe"><DataField>Importe</DataField></Field></Fields></DataSet></DataSets>';
    const { ctx } = open(report(textbox('Existente'), fields));

    const applied = insert(ctx, { kind: 'textbox', name: 'Importe', ...GEOMETRY });

    expect(applied.isRight() && applied.value.createdId).toBe('Importe');
  });
});

describe('insertItem · cabecera y esquina admiten un solo item', () => {
  function tablixWith(content: string): string {
    return report(
      `<Tablix Name="T"><TablixCorner><TablixCornerRows><TablixCornerRow><TablixCornerCell><CellContents>${content}</CellContents></TablixCornerCell></TablixCornerRow></TablixCornerRows></TablixCorner>` +
        `<TablixColumnHierarchy><TablixMembers><TablixMember><TablixHeader><Size>1cm</Size><CellContents>${content}</CellContents></TablixHeader></TablixMember></TablixMembers></TablixColumnHierarchy></Tablix>`,
    );
  }

  const SCOPES: [string, ScopeRef, string][] = [
    [
      'cabecera',
      { kind: 'tablixHeader', id: 'T', axis: 'column', path: [0] },
      'headerCellOccupied',
    ],
    ['esquina', { kind: 'tablixCorner', id: 'T', row: 0, col: 0 }, 'cornerCellOccupied'],
  ];

  it.each(SCOPES)('%s ocupada: se rechaza sin tocar el documento', (_name, scope, reason) => {
    const xml = tablixWith(textbox('Ocupante'));
    const { ctx, doc } = open(xml);

    const applied = insert(ctx, { kind: 'textbox', ...GEOMETRY }, scope);

    expect(applied.isLeft() && applied.value.reason).toBe(reason);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  // `ColSpan`, `RowSpan` (y el `Height` que también se ignora) no son report items.
  it.each(SCOPES)('%s sin report items cuenta como vacía', (_name, scope) => {
    const { ctx } = open(
      tablixWith('<ColSpan>1</ColSpan><RowSpan>1</RowSpan><Height>1cm</Height>'),
    );

    expect(insert(ctx, { kind: 'textbox', ...GEOMETRY }, scope).isRight()).toBe(true);
  });
});

describe('insertItem · estilo', () => {
  it('un `style` vacío no añade nada ni aparece en el eco', () => {
    const plain = open();
    expect(insert(plain.ctx, { kind: 'textbox', name: 'N', ...GEOMETRY }).isRight()).toBe(true);
    const styled = open();

    const applied = insert(styled.ctx, { kind: 'textbox', name: 'N', ...GEOMETRY, style: {} });

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(appliedOf(applied.value, 'N')).toStrictEqual({ kind: 'textbox', ...GEOMETRY });
    expect(adapter.serialize(styled.doc)).toBe(adapter.serialize(plain.doc));
  });

  it.each([
    ['format', { format: 'N2' }, '<Format>N2</Format>'],
    ['listStyle', { listStyle: 'Bulleted' }, '<ListStyle>Bulleted</ListStyle>'],
  ] as const)(
    '`%s` se escribe en el texto y figura en el eco aunque no viva en el item',
    (_key, style, xml) => {
      const { ctx, doc } = open();

      const applied = insert(ctx, { kind: 'textbox', name: 'N', ...GEOMETRY, style });

      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(appliedOf(applied.value, 'N')?.['style']).toMatchObject(style);
      expect(elementXml(adapter.serialize(doc), 'Textbox', 'N')).toContain(xml);
    },
  );
});

describe('insertItem · reparto de la rejilla de un Tablix nuevo', () => {
  // Regresión: se acumulaba el reparto sin redondear y las tres columnas de una
  // tabla de 10cm sumaban 9.999999cm.
  it('las columnas suman exactamente el ancho pedido', () => {
    const { ctx } = open(report(textbox('Existente')));

    const applied = insert(ctx, { kind: 'tablix', name: 'Nueva', ...GEOMETRY, width: cm(10) });
    expect(applied.isRight()).toBe(true);

    const widths = DocumentIndex.build(ctx.root)
      .get('Nueva')!
      .child('TablixBody')!
      .child('TablixColumns')!
      .children('TablixColumn')
      .map((column) => column.child('Width')!.text());
    expect(widths).toEqual(['3.333333cm', '3.333333cm', '3.333334cm']);
  });
});

describe('insertItem · celda sin caja y eco del estilo', () => {
  it('en una celda cuya rejilla no da una caja, las coordenadas siguen siendo locales', () => {
    // Sin el alto de la fila no hay caja: se respeta lo pedido, sin ajustar al cuerpo.
    const { ctx } = open(
      report(
        '<Tablix Name="T"><TablixBody><TablixColumns><TablixColumn><Width>3cm</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><TablixCells><TablixCell /></TablixCells></TablixRow></TablixRows></TablixBody></Tablix>',
      ),
    );

    const applied = insert(
      ctx,
      { kind: 'line', name: 'N', top: cm(999), left: cm(999), width: cm(4), height: cm(0.5) },
      { kind: 'tablixCell', id: 'T', row: 0, col: 0 },
    );

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(appliedOf(applied.value, 'N')).toMatchObject({ top: cm(999), left: cm(999) });
  });

  it('un parche que no aplica nada no aparece en el eco', () => {
    const { ctx } = open();

    const applied = insert(ctx, { kind: 'textbox', name: 'N', ...GEOMETRY, style: { format: '' } });

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(appliedOf(applied.value, 'N')).toStrictEqual({ kind: 'textbox', ...GEOMETRY });
  });
});

describe('insertItem · destino sin ReportItems', () => {
  const EMPTY_RECTANGLE = report(
    `${textbox('Existente')}<Rectangle Name="Box"><Height>2cm</Height></Rectangle>`,
  );

  // Regresión (antes del arreglo): `insertItem` crea el `<ReportItems>` que falta pero su inverso solo
  // quita el item: queda un `<ReportItems>` vacío, que el XSD no admite (y el
  // guardado valida contra el XSD).
  it('el undo no deja un <ReportItems> vacío', () => {
    const { ctx, doc } = open(EMPTY_RECTANGLE);
    const applied = insert(
      ctx,
      { kind: 'textbox', name: 'N', ...GEOMETRY },
      { kind: 'rectangle', id: 'Box' },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(xsdProblems(adapter.serialize(doc))).toEqual([]);
    expect(adapter.serialize(doc)).toBe(EMPTY_RECTANGLE);
  });

  // Regresión (antes del arreglo): el contenedor se crea **antes** de validar el nombre y el estilo: un
  // comando rechazado deja el documento modificado e inválido.
  it('un comando rechazado no modifica el documento', () => {
    const { ctx, doc } = open(EMPTY_RECTANGLE);

    const applied = insert(
      ctx,
      { kind: 'textbox', name: 'Existente', ...GEOMETRY },
      { kind: 'rectangle', id: 'Box' },
    );

    expect(applied.isLeft()).toBe(true);
    expect(adapter.serialize(doc)).toBe(EMPTY_RECTANGLE);
  });
});

describe('insertItem · celda del body ocupada (admite un solo item)', () => {
  const withCell = (occupant: string) =>
    report(
      `<Tablix Name="T"><TablixBody><TablixColumns><TablixColumn><Width>3cm</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><Height>1cm</Height><TablixCells><TablixCell><CellContents>${occupant}<ColSpan>1</ColSpan></CellContents></TablixCell></TablixCells></TablixRow></TablixRows></TablixBody></Tablix>`,
    );
  const CELL = { kind: 'tablixCell', id: 'T', row: 0, col: 0 } as const;

  it('con contenido se rechaza sin tocar el documento', () => {
    const source = withCell(
      '<Textbox Name="Ocupante"><Paragraphs><Paragraph><TextRuns><TextRun><Value>=Fields!X.Value</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>',
    );
    const { ctx, doc } = open(source);

    const result = insert(ctx, { kind: 'rectangle', ...GEOMETRY }, CELL);

    expect(result.value).toMatchObject({ reason: 'cellOccupied' });
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('un Textbox vacío se sustituye en su sitio, y el undo lo devuelve', () => {
    const source = withCell(
      '<Textbox Name="Hueco"><Paragraphs><Paragraph><TextRuns><TextRun><Value /></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>',
    );
    const { ctx, doc } = open(source);
    const contents = ctx.index.get('Hueco')!.parent!;

    const result = insert(ctx, { kind: 'rectangle', name: 'Nuevo', ...GEOMETRY }, CELL);
    if (!result.isRight()) throw new Error('rechazado');

    expect(contents.children().map((child) => child.attribute('Name') ?? child.tagName)).toEqual([
      'Nuevo',
      'ColSpan',
    ]);
    expect(undoAll(ctx, result.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });
});
