import type { NewItemSpec, ScopeRef } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { tablixCellBox } from '../../src/domain/document/commands/scope.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * Resolución de scopes: dónde acaba un item insertado o movido a cada tipo de
 * contenedor (bandas, rectángulo, celda, cabecera y esquina de Tablix) y qué
 * pasa cuando el destino no existe.
 */

const adapter = new TrueFormatXmlAdapter();

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

const textbox = (name: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${name}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

function report(sections: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">${sections}</Report>`;
}

function section(body: string, page = ''): string {
  return report(
    `<ReportSections><ReportSection>${body}<Width>15cm</Width>${page}</ReportSection></ReportSections>`,
  );
}

/**
 * Tablix `T`: columnas de 2, 3 y 4 cm; filas de 1, 0.5 y 0.7 cm.
 * - (0,0) baja dos filas (`RowSpan`).
 * - (1,1) no tiene `CellContents`.
 * - (2,0) ocupa dos columnas (`ColSpan`, convención del editor).
 * La columna 0 tiene cabecera con `CellContents`; la columna 1, no.
 */
const TABLIX =
  '<Tablix Name="T">' +
  '<TablixCorner><TablixCornerRows><TablixCornerRow><TablixCornerCell><CellContents /></TablixCornerCell></TablixCornerRow></TablixCornerRows></TablixCorner>' +
  '<TablixBody><TablixColumns>' +
  '<TablixColumn><Width>2cm</Width></TablixColumn><TablixColumn><Width>3cm</Width></TablixColumn><TablixColumn><Width>4cm</Width></TablixColumn>' +
  '</TablixColumns><TablixRows>' +
  '<TablixRow><Height>1cm</Height><TablixCells><TablixCell><CellContents><RowSpan>2</RowSpan></CellContents></TablixCell><TablixCell><CellContents /></TablixCell><TablixCell><CellContents /></TablixCell></TablixCells></TablixRow>' +
  '<TablixRow><Height>0.5cm</Height><TablixCells><TablixCell /><TablixCell /><TablixCell><CellContents /></TablixCell></TablixCells></TablixRow>' +
  '<TablixRow><Height>0.7cm</Height><TablixCells><TablixCell><CellContents><ColSpan>2</ColSpan></CellContents></TablixCell><TablixCell><CellContents /></TablixCell></TablixCells></TablixRow>' +
  '</TablixRows></TablixBody>' +
  '<TablixColumnHierarchy><TablixMembers>' +
  '<TablixMember><TablixHeader><Size>1cm</Size><CellContents /></TablixHeader></TablixMember>' +
  '<TablixMember />' +
  '<TablixMember />' +
  '</TablixMembers></TablixColumnHierarchy>' +
  '</Tablix>';

const BODY = `<Body><ReportItems><Rectangle Name="Box" />${TABLIX}</ReportItems><Height>5cm</Height></Body>`;

function open(xml: string): {
  ctx: CommandContext;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
} {
  const doc = adapter.parse(xml);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

const NEW_TEXTBOX: NewItemSpec = {
  kind: 'textbox',
  name: 'Nuevo',
  top: cm(0.25),
  left: cm(0.5),
  width: cm(1),
  height: cm(0.4),
};

function insert(ctx: CommandContext, scope: ScopeRef) {
  return applyCommand(ctx, { cmd: 'insertItem', scope, index: 0, item: NEW_TEXTBOX });
}

/** El item recién insertado, buscado en el árbol (el índice no se refresca solo). */
function inserted(ctx: CommandContext): RdlcNode {
  return DocumentIndex.build(ctx.root).get('Nuevo')!;
}

/** Cadena de tags desde el padre del nodo hasta `ReportSection` o `Tablix`. */
function ancestors(node: RdlcNode, depth: number): string[] {
  const tags: string[] = [];
  let current = node.parent;
  while (current && tags.length < depth) {
    tags.push(current.tagName);
    current = current.parent;
  }
  return tags;
}

function tablixCell(ctx: CommandContext, row: number, cellIndex: number): RdlcNode {
  const rows = ctx.index.get('T')!.child('TablixBody')!.child('TablixRows')!;
  const cells = rows.children('TablixRow')[row]!.child('TablixCells')!;
  return cells.children('TablixCell')[cellIndex]!;
}

describe('scopes · bandas', () => {
  const BANDS = section(
    '<Body><Height>5cm</Height></Body>',
    '<Page><PageHeader><Height>2cm</Height></PageHeader><PageFooter><Height>1cm</Height></PageFooter></Page>',
  );

  it.each([
    ['body', 'Body'],
    ['pageHeader', 'PageHeader'],
    ['pageFooter', 'PageFooter'],
  ] as const)('%s sin ReportItems: lo crea y mete ahí el item', (kind, band) => {
    const { ctx } = open(BANDS);

    expect(insert(ctx, { kind }).isRight()).toBe(true);

    expect(ancestors(inserted(ctx), 2)).toEqual(['ReportItems', band]);
  });

  it.each([
    ['body', 'Body'],
    ['pageHeader', 'PageHeader'],
    ['pageFooter', 'PageFooter'],
  ] as const)('moveItem a %s sin ReportItems: el undo quita el que creó', (kind, band) => {
    const xml = section(
      '<Body><Height>5cm</Height></Body>',
      '<Page><PageHeader><Height>2cm</Height></PageHeader><PageFooter><Height>1cm</Height></PageFooter></Page>',
    ).replace(
      `<${band}>`,
      `<${band}><ReportItems><Rectangle Name="Holder"><ReportItems>${textbox('Hijo')}</ReportItems></Rectangle></ReportItems>`,
    );
    // El destino es **otra** banda: la que no tiene `ReportItems`.
    const target = kind === 'body' ? 'pageHeader' : kind === 'pageHeader' ? 'pageFooter' : 'body';
    const targetBand = { body: 'Body', pageHeader: 'PageHeader', pageFooter: 'PageFooter' }[target];
    const { ctx, doc } = open(xml);

    const applied = applyCommand(ctx, {
      cmd: 'moveItem',
      id: 'Hijo',
      toScope: { kind: target },
      toIndex: 0,
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(ancestors(DocumentIndex.build(doc.root).get('Hijo')!, 2)).toEqual([
      'ReportItems',
      targetBand,
    ]);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  const items = (name: string): string => `<ReportItems>${textbox(name)}</ReportItems>`;

  it.each(['body', 'pageHeader', 'pageFooter'] as const)(
    'moveItem a %s que ya tiene items: el undo no se lleva su contenedor',
    (kind) => {
      const xml = section(
        `<Body><ReportItems><Rectangle Name="Holder">${items('Hijo')}</Rectangle></ReportItems><Height>5cm</Height></Body>`,
        `<Page><PageHeader><Height>2cm</Height>${items('Cabecera')}</PageHeader><PageFooter><Height>1cm</Height>${items('Pie')}</PageFooter></Page>`,
      );
      const { ctx, doc } = open(xml);

      const applied = applyCommand(ctx, {
        cmd: 'moveItem',
        id: 'Hijo',
        toScope: { kind },
        toIndex: 0,
      });
      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      const targetBand = { body: 'Body', pageHeader: 'PageHeader', pageFooter: 'PageFooter' }[kind];
      expect(ancestors(DocumentIndex.build(doc.root).get('Hijo')!, 2)).toEqual([
        'ReportItems',
        targetBand,
      ]);

      expect(undoAll(ctx, applied.value).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(xml);
    },
  );
});

describe('scopes · celdas bajo un RowSpan', () => {
  const cellWith = (name: string, span = ''): string =>
    `<TablixCell><CellContents>${textbox(name)}${span}</CellContents></TablixCell>`;
  const TALL = section(
    `<Body><ReportItems><Tablix Name="T"><TablixBody><TablixColumns><TablixColumn /><TablixColumn /></TablixColumns><TablixRows><TablixRow><TablixCells>${cellWith('Alta', '<RowSpan>2</RowSpan>')}${cellWith('B')}</TablixCells></TablixRow><TablixRow><TablixCells><TablixCell />${cellWith('C')}</TablixCells></TablixRow></TablixRows></TablixBody></Tablix></ReportItems><Height>5cm</Height></Body>`,
  );

  // Regresión: el scope resolvía al relleno oculto y el item quedaba dentro de él.
  it('la posición cubierta no es un destino y el documento no cambia', () => {
    const { ctx, doc } = open(TALL);

    const applied = insert(ctx, { kind: 'tablixCell', id: 'T', row: 1, col: 0 });

    expect(applied.isLeft() && applied.value.reason).toBe('scopeContainerMissing');
    expect(adapter.serialize(doc)).toBe(TALL);
  });
});

describe('scopes · destino inexistente', () => {
  const WITH_ITEMS = section(BODY);
  const MOVABLE = section(
    `<Body><ReportItems>${textbox('Suelto')}<Rectangle Name="Box" />${TABLIX}</ReportItems><Height>5cm</Height></Body>`,
  );

  const MISSING: [string, ScopeRef][] = [
    ['cabecera de página sin <Page>', { kind: 'pageHeader' }],
    ['pie de página sin <Page>', { kind: 'pageFooter' }],
    ['rectángulo que no existe', { kind: 'rectangle', id: 'Nadie' }],
    ['celda de un Tablix que no existe', { kind: 'tablixCell', id: 'Nadie', row: 0, col: 0 }],
    ['celda de algo que no es un Tablix', { kind: 'tablixCell', id: 'Box', row: 0, col: 0 }],
    ['fila fuera de la rejilla', { kind: 'tablixCell', id: 'T', row: 9, col: 0 }],
    ['columna fuera de la rejilla', { kind: 'tablixCell', id: 'T', row: 0, col: 9 }],
    ['cabecera de un Tablix que no existe', header('Nadie', [0])],
    ['cabecera con una ruta que no existe', header('T', [7])],
    ['cabecera de un miembro sin TablixHeader', header('T', [1])],
    ['cabecera en un eje sin jerarquía', { ...header('T', [0]), axis: 'row' } as ScopeRef],
    ['esquina de un Tablix que no existe', { kind: 'tablixCorner', id: 'Nadie', row: 0, col: 0 }],
    ['esquina de un item sin TablixCorner', { kind: 'tablixCorner', id: 'Box', row: 0, col: 0 }],
    ['fila de esquina que no existe', { kind: 'tablixCorner', id: 'T', row: 4, col: 0 }],
    ['celda de esquina que no existe', { kind: 'tablixCorner', id: 'T', row: 0, col: 4 }],
  ];

  function header(id: string, path: number[]): ScopeRef {
    return { kind: 'tablixHeader', id, axis: 'column', path };
  }

  it.each(MISSING)('insertItem en %s se rechaza sin tocar el documento', (_name, scope) => {
    const { ctx, doc } = open(WITH_ITEMS);

    const applied = insert(ctx, scope);

    expect(applied.isLeft() && applied.value.code).toBe('E_COMMAND_REJECTED');
    expect(applied.isLeft() && applied.value.reason).toBe('scopeContainerMissing');
    expect(adapter.serialize(doc)).toBe(WITH_ITEMS);
    expect(doc.isDirty()).toBe(false);
  });

  it.each(MISSING)('moveItem a %s se rechaza sin tocar el documento', (_name, toScope) => {
    const { ctx, doc } = open(MOVABLE);

    const applied = applyCommand(ctx, { cmd: 'moveItem', id: 'Suelto', toScope, toIndex: 0 });

    expect(applied.isLeft() && applied.value.reason).toBe('scopeContainerMissing');
    expect(adapter.serialize(doc)).toBe(MOVABLE);
  });

  it.each(['body', 'pageHeader', 'pageFooter'] as const)(
    'sin ReportSections no hay %s donde insertar',
    (kind) => {
      const { ctx } = open(report(''));

      const applied = insert(ctx, { kind });

      expect(applied.isLeft() && applied.value.reason).toBe('scopeContainerMissing');
    },
  );
});

describe('scopes · estructuras incompletas', () => {
  const BARE_TABLIX = '<Tablix Name="T"><TablixCorner /></Tablix>';
  const items = (content: string): string =>
    `<Body><ReportItems>${content}</ReportItems><Height>5cm</Height></Body>`;

  it.each<[string, string, ScopeRef]>([
    ['sección sin <Body>', section(''), { kind: 'body' }],
    ['<Page> sin encabezado', section(items(''), '<Page />'), { kind: 'pageHeader' }],
    ['<Page> sin pie', section(items(''), '<Page />'), { kind: 'pageFooter' }],
    [
      'esquina sin filas',
      section(items(BARE_TABLIX)),
      { kind: 'tablixCorner', id: 'T', row: 0, col: 0 },
    ],
  ])('%s: se rechaza sin tocar el documento', (_name, xml, scope) => {
    const { ctx, doc } = open(xml);

    const applied = insert(ctx, scope);

    expect(applied.isLeft() && applied.value.reason).toBe('scopeContainerMissing');
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('un <Group> sin nombre no impide comprobar si un nombre está libre', () => {
    const { ctx } = open(
      section(
        items(
          '<Tablix Name="T"><TablixRowHierarchy><TablixMembers><TablixMember><Group /></TablixMember></TablixMembers></TablixRowHierarchy></Tablix>',
        ),
      ),
    );

    expect(insert(ctx, { kind: 'body' }).isRight()).toBe(true);
  });

  it('renombrar un grupo al nombre de otro se rechaza aunque ya difieran solo en mayúsculas', () => {
    const member = (name: string): string =>
      `<TablixMember><Group Name="${name}" /></TablixMember>`;
    const xml = section(
      items(
        `<Tablix Name="T"><TablixRowHierarchy><TablixMembers>${member('Cliente')}${member('cliente')}</TablixMembers></TablixRowHierarchy></Tablix>`,
      ),
    );
    const { ctx, doc } = open(xml);

    const applied = applyCommand(ctx, {
      cmd: 'setGroupName',
      id: 'T',
      axis: 'row',
      path: [1],
      name: 'Cliente',
    });

    expect(applied.isLeft() && applied.value.reason).toBe('nameTaken');
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('`tablixCellBox` de una celda que no existe no devuelve caja', () => {
    const { ctx } = open(section(BODY));

    expect(tablixCellBox(ctx, { kind: 'tablixCell', id: 'T', row: 9, col: 0 })).toBeUndefined();
    expect(tablixCellBox(ctx, { kind: 'tablixCell', id: 'Nadie', row: 0, col: 0 })).toBeUndefined();
  });
});

describe('scopes · piezas del Tablix', () => {
  it('cabecera de miembro: el item entra en su CellContents con la geometría pedida', () => {
    const { ctx } = open(section(BODY));

    const applied = insert(ctx, { kind: 'tablixHeader', id: 'T', axis: 'column', path: [0] });
    expect(applied.isRight()).toBe(true);

    const node = inserted(ctx);
    expect(ancestors(node, 3)).toEqual(['CellContents', 'TablixHeader', 'TablixMember']);
    expect(node.child('Width')?.text()).toBe('1cm');
  });

  it('esquina: conserva posición y tamaño pedidos (la caja de la celda del body no aplica)', () => {
    const { ctx } = open(section(BODY));

    const applied = insert(ctx, { kind: 'tablixCorner', id: 'T', row: 0, col: 0 });
    expect(applied.isRight()).toBe(true);

    const node = inserted(ctx);
    expect(ancestors(node, 2)).toEqual(['CellContents', 'TablixCornerCell']);
    expect(['Top', 'Left', 'Width', 'Height'].map((tag) => node.child(tag)?.text())).toEqual([
      '0.25cm',
      '0.5cm',
      '1cm',
      '0.4cm',
    ]);
  });

  it('celda del body sin CellContents: lo crea y mete ahí el item', () => {
    const { ctx } = open(section(BODY));

    expect(insert(ctx, { kind: 'tablixCell', id: 'T', row: 1, col: 1 }).isRight()).toBe(true);

    expect(tablixCell(ctx, 1, 1).child('CellContents')?.child('Textbox')?.attribute('Name')).toBe(
      'Nuevo',
    );
  });

  it('`col` es la columna de rejilla: tras un ColSpan, la columna 2 es la segunda celda', () => {
    const { ctx } = open(section(BODY));

    expect(insert(ctx, { kind: 'tablixCell', id: 'T', row: 2, col: 2 }).isRight()).toBe(true);

    expect(tablixCell(ctx, 2, 1).child('CellContents')?.child('Textbox')?.attribute('Name')).toBe(
      'Nuevo',
    );
  });

  it.each([
    ['una celda simple', 0, 2, '4cm', '1cm'],
    ['una celda con RowSpan (suma las dos filas)', 0, 0, '2cm', '1.5cm'],
    ['una celda con ColSpan (suma las dos columnas)', 2, 0, '5cm', '0.7cm'],
  ])('en %s el item toma la caja de la celda', (_name, row, col, width, height) => {
    const { ctx } = open(section(BODY));

    expect(insert(ctx, { kind: 'tablixCell', id: 'T', row, col }).isRight()).toBe(true);

    const node = inserted(ctx);
    expect(['Top', 'Left', 'Width', 'Height'].map((tag) => node.child(tag)?.text())).toEqual([
      '0cm',
      '0cm',
      width,
      height,
    ]);
  });

  it.each([
    ['el ancho de una columna', '<Width>3cm</Width>'],
    ['el alto de una fila', '<Height>0.7cm</Height>'],
    [
      'las columnas',
      TABLIX.slice(TABLIX.indexOf('<TablixColumns>'), TABLIX.indexOf('<TablixRows>')),
    ],
  ])('si la rejilla no declara %s, se respeta el tamaño pedido', (_name, measure) => {
    // Sin la medida no hay caja que calcular: nada de cajas a medias.
    const { ctx } = open(section(BODY).replace(measure, ''));

    expect(insert(ctx, { kind: 'tablixCell', id: 'T', row: 2, col: 0 }).isRight()).toBe(true);

    const node = inserted(ctx);
    expect(node.child('Width')?.text()).toBe('1cm');
    expect(node.child('Height')?.text()).toBe('0.4cm');
  });
});
