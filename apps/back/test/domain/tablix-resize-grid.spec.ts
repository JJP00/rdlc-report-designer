import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Length, RdlcCommand } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandOutcome } from '../../src/domain/document/commands/CommandContext.js';
import { scaleToSum } from '../../src/domain/document/commands/resizeTablix.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';

/**
 * Geometría del Tablix sobre una rejilla 3×3 controlada, con fusiones y
 * cabeceras anidadas: qué contenidos siguen a la rejilla (y cuáles no), con qué
 * medida exacta, cuándo se escribe la posición y el reparto proporcional.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

const cm = (value: number): Length => ({ value, unit: 'cm' });

/**
 * Textbox con ancho y alto declarados **desincronizados** (9cm): así se ve qué
 * contenidos toca cada comando y cuáles deja como estaban.
 */
const box = (name: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>x</Value></TextRun></TextRuns></Paragraph></Paragraphs><Height>9cm</Height><Width>9cm</Width></Textbox>`;

/** Los span van delante del item: el XSD no fija el orden en `CellContents`. */
const cell = (name: string, spans = ''): string =>
  `<TablixCell><CellContents>${spans}${box(name)}</CellContents></TablixCell>`;

const header = (name: string): string =>
  `<TablixHeader><Size>1cm</Size><CellContents>${box(name)}</CellContents></TablixHeader>`;

/** Miembros: [0] cubre las hojas 0-1 (la 1 con cabecera propia); [1] es la 2. */
const members = (prefix: string): string =>
  `<TablixMembers><TablixMember>${header(`${prefix}Group`)}<TablixMembers><TablixMember /><TablixMember>${header(`${prefix}Inner`)}</TablixMember></TablixMembers></TablixMember><TablixMember>${header(`${prefix}Last`)}</TablixMember></TablixMembers>`;

/**
 * Columnas y filas de 1, 2 y 3 cm.
 *
 *   A A B
 *   C D B
 *   E F G
 */
function gridXml(
  position = '',
  widths = ['1cm', '2cm', '3cm'],
  heights = ['1cm', '2cm', '3cm'],
): string {
  const rows = [
    [
      heights[0],
      [cell('A', '<ColSpan>2</ColSpan>'), '<TablixCell />', cell('B', '<RowSpan>2</RowSpan>')],
    ],
    [heights[1], [cell('C'), cell('D'), '<TablixCell />']],
    [heights[2], [cell('E'), cell('F'), cell('G')]],
  ] as const;
  return `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Tablix Name="T">${position}<TablixBody><TablixColumns>${widths.map((width) => `<TablixColumn><Width>${width}</Width></TablixColumn>`).join('')}</TablixColumns><TablixRows>${rows.map(([height, cells]) => `<TablixRow><Height>${height}</Height><TablixCells>${cells.join('')}</TablixCells></TablixRow>`).join('')}</TablixRows></TablixBody><TablixColumnHierarchy>${members('Col')}</TablixColumnHierarchy><TablixRowHierarchy>${members('Row')}</TablixRowHierarchy></Tablix>
        </ReportItems>
        <Height>10cm</Height>
      </Body>
      <Width>20cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;
}

function open(xml = gridXml()) {
  const doc = adapter.parse(xml);
  const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
  const before = adapter.serialize(doc);
  /** `{ nombre: 'ancho×alto' }` de los contenidos que ya no miden 9×9. */
  const resized = (): Record<string, string> =>
    Object.fromEntries(
      [...ctx.index.names()]
        .sort()
        .map((name) => ctx.index.get(name)!)
        .filter((node) => node.tagName === 'Textbox')
        .map((node) => [
          node.attribute('Name')!,
          `${node.child('Width')!.text()} × ${node.child('Height')!.text()}`,
        ])
        .filter(([, size]) => size !== '9cm × 9cm'),
    );
  const text = (tag: string): string | undefined => ctx.index.get('T')!.child(tag)?.text();
  return { doc, ctx, before, resized, text };
}

function applied(ctx: Parameters<typeof applyCommand>[0], command: RdlcCommand): CommandOutcome {
  const result = applyCommand(ctx, command);
  if (result.isLeft()) throw new Error(`rechazado: ${result.value.reason}`);
  return result.value;
}

const resizeTable = (
  size: { width: number; height: number },
  position: { top?: Length; left?: Length } = {},
): RdlcCommand => ({
  cmd: 'resizeTable',
  id: 'T',
  top: position.top ?? cm(0),
  left: position.left ?? cm(0),
  width: cm(size.width),
  height: cm(size.height),
});

describe('resize · qué contenidos siguen a la rejilla', () => {
  it('el fixture es válido contra el XSD', () => {
    expect(validator.validate(gridXml()).problems).toEqual([]);
  });

  it.each([
    [
      'resizeColumn: solo las celdas que cubren la columna y las cabeceras de columna',
      { cmd: 'resizeColumn', id: 'T', column: 1, width: cm(4) } as RdlcCommand,
      {
        A: '5cm × 9cm',
        ColGroup: '5cm × 9cm',
        ColInner: '4cm × 9cm',
        ColLast: '3cm × 9cm',
        D: '4cm × 9cm',
        F: '4cm × 9cm',
      },
    ],
    [
      'resizeRow: solo las celdas que cubren la fila y las cabeceras de fila',
      { cmd: 'resizeRow', id: 'T', row: 1, height: cm(5) } as RdlcCommand,
      {
        B: '9cm × 6cm',
        C: '9cm × 5cm',
        D: '9cm × 5cm',
        RowGroup: '9cm × 6cm',
        RowInner: '9cm × 5cm',
        RowLast: '9cm × 3cm',
      },
    ],
    [
      'resizeTable: todas las celdas (ambos ejes) y cada cabecera en el suyo',
      resizeTable({ width: 12, height: 12 }),
      {
        A: '6cm × 2cm',
        B: '6cm × 6cm',
        C: '2cm × 4cm',
        ColGroup: '6cm × 9cm',
        ColInner: '4cm × 9cm',
        ColLast: '6cm × 9cm',
        D: '4cm × 4cm',
        E: '2cm × 6cm',
        F: '4cm × 6cm',
        G: '6cm × 6cm',
        RowGroup: '9cm × 6cm',
        RowInner: '9cm × 4cm',
        RowLast: '9cm × 6cm',
      },
    ],
  ])('%s', (_, command, expected) => {
    const { doc, ctx, before, resized, text } = open();
    const outcome = applied(ctx, command);

    expect(resized()).toEqual(expected);
    // La rejilla no viaja en `applied`: hace falta la proyección completa.
    expect(outcome.snapshotOut).toBe(true);
    expect(outcome.applied).toEqual([{ id: 'T', values: {} }]);
    // El Tablix no declaraba caja ni posición y no se la inventa (en 0,0).
    expect(['Top', 'Left', 'Width', 'Height'].map(text)).toEqual(
      new Array<undefined>(4).fill(undefined),
    );
    expect(validator.validate(adapter.serialize(doc)).problems).toEqual([]);

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });
});

describe('resizeTable · posición', () => {
  it.each([
    ['sin Top y destino 0: no se crea', '', cm(0), undefined],
    ['sin Top y destino distinto de 0: se crea', '', cm(1.5), '1.5cm'],
    ['el mismo valor en otra unidad: no se reescribe', '<Top>10mm</Top>', cm(1), '10mm'],
    ['otro valor: se reescribe', '<Top>10mm</Top>', cm(2), '2cm'],
    ['vuelta a 0 de un Top declarado: se escribe', '<Top>10mm</Top>', cm(0), '0cm'],
  ])('%s', (_, position, top, expected) => {
    const { doc, ctx, before, text } = open(gridXml(position));
    const outcome = applied(ctx, resizeTable({ width: 6, height: 6 }, { top, left: top }));

    expect(text('Top')).toBe(expected);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it('la caja declarada pasa a sumar la rejilla y el undo recupera su texto exacto', () => {
    const { doc, ctx, before, text } = open(
      gridXml('<Height>60.0mm</Height><Width>60.0mm</Width>'),
    );
    const outcome = applied(ctx, resizeTable({ width: 12, height: 9 }));

    expect([text('Width'), text('Height')]).toEqual(['12cm', '9cm']);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });
});

describe('resize · rechazos con sus parámetros', () => {
  it.each([
    ['resizeColumn', { cmd: 'resizeColumn', id: 'X', column: 0, width: cm(1) } as RdlcCommand],
    ['resizeRow', { cmd: 'resizeRow', id: 'X', row: 0, height: cm(1) } as RdlcCommand],
    ['resizeTable', { ...resizeTable({ width: 1, height: 1 }), id: 'X' } as RdlcCommand],
  ])('%s sobre un item que no existe', (_, command) => {
    const result = applyCommand(open().ctx, command);
    expect(result.isLeft() && result.value).toMatchObject({
      code: 'E_COMMAND_REJECTED',
      reason: 'itemMissing',
      params: { id: 'X' },
    });
  });

  it.each([
    [
      { cmd: 'resizeColumn', id: 'T', column: 3, width: cm(1) } as RdlcCommand,
      'tablixHasNoColumn',
      { id: 'T', column: 3 },
    ],
    [
      { cmd: 'resizeRow', id: 'T', row: 3, height: cm(1) } as RdlcCommand,
      'tablixHasNoRow',
      { id: 'T', row: 3 },
    ],
    [
      { ...resizeTable({ width: 1, height: 1 }), id: 'A' } as RdlcCommand,
      'notATablix',
      { id: 'A' },
    ],
  ])('%j', (command, reason, params) => {
    const { doc, ctx, before } = open();
    const result = applyCommand(ctx, command);
    expect(result.isLeft() && result.value).toMatchObject({ reason, params });
    expect(adapter.serialize(doc)).toBe(before);
  });
});

describe('resize · el undo conserva el texto original de la rejilla', () => {
  // Regresión: el inverso reescribía la longitud ya parseada, que pasaba por el
  // mínimo de 0.05cm y se reformateaba.
  it.each([
    ['una fila más baja que el mínimo', '0.02cm'],
    ['un alto con ceros finales', '1.50cm'],
  ])('resizeRow: %s', (_, height) => {
    const { doc, ctx, before } = open(gridXml('', undefined, [height, '2cm', '3cm']));
    const outcome = applied(ctx, { cmd: 'resizeRow', id: 'T', row: 0, height: cm(4) });

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it.each([
    ['una columna más estrecha que el mínimo', '0.02cm'],
    ['un ancho con ceros finales', '1.50cm'],
  ])('resizeColumn: %s', (_, width) => {
    const { doc, ctx, before } = open(gridXml('', [width, '2cm', '3cm']));
    const outcome = applied(ctx, { cmd: 'resizeColumn', id: 'T', column: 0, width: cm(4) });

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it('resizeTable: una columna más estrecha que el mínimo', () => {
    const { doc, ctx, before } = open(gridXml('', ['0.02cm', '2cm', '3cm']));
    const outcome = applied(ctx, resizeTable({ width: 12, height: 6 }));

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });
});

describe('resize · el mínimo no reescribe lo que ya lo cumple', () => {
  it.each([
    ['resizeColumn', { cmd: 'resizeColumn', id: 'T', column: 0 } as const, 'width', 'TablixColumn'],
    ['resizeRow', { cmd: 'resizeRow', id: 'T', row: 0 } as const, 'height', 'TablixRow'],
  ])('%s: 0.5mm es justo el mínimo y se conserva en su unidad', (_, base, size, tag) => {
    const { doc, ctx } = open();
    applied(ctx, { ...base, [size]: { value: 0.5, unit: 'mm' } } as RdlcCommand);

    expect(adapter.serialize(doc)).toMatch(new RegExp(`<${tag}><(Width|Height)>0\\.5mm<`));
  });
});

describe('resize · celdas de relleno', () => {
  it('el contenido de una celda cubierta por un ColSpan no se toca', () => {
    const xml = gridXml().replace('<TablixCell />', cell('Hidden'));
    expect(validator.validate(xml).problems).toEqual([]);
    const { ctx, resized } = open(xml);

    applied(ctx, resizeTable({ width: 12, height: 12 }));

    expect(resized()).not.toHaveProperty('Hidden');
    // Las celdas visibles de esa misma fila sí siguen a la rejilla.
    expect(resized()).toMatchObject({ A: '6cm × 2cm', B: '6cm × 6cm' });
  });
});

describe('resize · ficheros incompletos', () => {
  /** Aplica, comprueba y exige el undo byte-exacto (documentos fuera del XSD). */
  function applyAndUndo(
    xml: string,
    command: RdlcCommand,
    check: (fixture: ReturnType<typeof open>) => void,
  ): void {
    const fixture = open(xml);
    const outcome = applied(fixture.ctx, command);
    check(fixture);
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.before);
  }

  it.each([
    [
      'resizeColumn crea el Width que le falta a la columna',
      gridXml().replace('<TablixColumn><Width>1cm</Width>', '<TablixColumn>'),
      { cmd: 'resizeColumn', id: 'T', column: 0, width: cm(4) } as RdlcCommand,
      '<TablixColumn><Width>4cm</Width></TablixColumn>',
    ],
    [
      'resizeRow crea el Height que le falta a la fila',
      gridXml().replace('<TablixRow><Height>1cm</Height>', '<TablixRow>'),
      { cmd: 'resizeRow', id: 'T', row: 0, height: cm(4) } as RdlcCommand,
      '<Height>4cm</Height>',
    ],
  ])('%s y el undo lo quita', (_, xml, command, expected) => {
    applyAndUndo(xml, command, ({ doc }) => {
      expect(adapter.serialize(doc)).toContain(expected);
    });
  });

  it.each([
    ['sin filas', 'TablixRows', 'TablixColumn', 'Width'],
    ['sin columnas', 'TablixColumns', 'TablixRow', 'Height'],
  ])('resizeTable en una rejilla %s reparte el otro eje', (_, emptied, item, tag) => {
    const xml = gridXml().replace(
      new RegExp(`<${emptied}>.*</${emptied}>`),
      `<${emptied}></${emptied}>`,
    );
    applyAndUndo(xml, resizeTable({ width: 12, height: 12 }), ({ ctx }) => {
      const sizes = ctx.index
        .get('T')!
        .child('TablixBody')!
        .child(`${item}s`)!
        .children(item)
        .map((node) => node.child(tag)!.text());
      expect(sizes).toEqual(['2cm', '4cm', '6cm']);
    });
  });

  it('un Top y un Left vacíos se escriben y el undo los vuelve a dejar vacíos', () => {
    applyAndUndo(
      gridXml('<Top></Top><Left />'),
      resizeTable({ width: 6, height: 6 }, { top: cm(1), left: cm(2) }),
      ({ text }) => {
        expect([text('Top'), text('Left')]).toEqual(['1cm', '2cm']);
      },
    );
  });

  it('las medidas vacías de columna y contenido vuelven vacías al deshacer', () => {
    const xml = gridXml('', ['', '2cm', '3cm']).replace(
      /(<Textbox Name="E".*?)<Width>9cm<\/Width>/,
      '$1<Width></Width>',
    );
    applyAndUndo(xml, { cmd: 'resizeColumn', id: 'T', column: 0, width: cm(4) }, ({ resized }) => {
      expect(resized().E).toBe('4cm × 9cm');
    });
  });

  it('un Height suelto en CellContents no se toma por el item de la celda', () => {
    const xml = gridXml().replace(
      '<CellContents><Textbox Name="E"',
      '<CellContents><Height>1cm</Height><Textbox Name="E"',
    );
    applyAndUndo(xml, { cmd: 'resizeColumn', id: 'T', column: 0, width: cm(4) }, ({ resized }) => {
      expect(resized().E).toBe('4cm × 9cm');
    });
  });

  it.each(['TablixColumnHierarchy', 'TablixRowHierarchy'])(
    'sin %s la rejilla y las celdas se redimensionan igual',
    (hierarchy) => {
      const xml = gridXml().replace(new RegExp(`<${hierarchy}>.*</${hierarchy}>`), '');
      expect(xml).not.toContain(hierarchy);
      applyAndUndo(xml, resizeTable({ width: 12, height: 12 }), ({ resized }) => {
        expect(resized()).toMatchObject({ E: '2cm × 6cm', G: '6cm × 6cm' });
      });
    },
  );

  // BUG: con `<Width />` o `<Height />` declarados sin valor, `resizeTable` los
  // rellena pero el inverso no los apunta (`previousText !== undefined`).
  it.fails.each(['Width', 'Height'])(
    'resizeTable: un %s vacío del Tablix vuelve a quedar vacío al deshacer',
    (tag) => {
      applyAndUndo(gridXml(`<${tag} />`), resizeTable({ width: 12, height: 12 }), () => {});
    },
  );
});

describe('scaleToSum · reparto proporcional', () => {
  const values = (lengths: Length[], target: number): number[] =>
    scaleToSum(lengths, cm(target)).map((length) => length.value);

  it.each([
    ['en proporción al tamaño actual', [1, 2, 3], 12, [2, 4, 6]],
    ['la última absorbe el redondeo', [1, 1, 1], 10, [3.333333, 3.333333, 3.333334]],
    ['todas a 0: a partes iguales', [0, 0, 0, 0], 10, [2.5, 2.5, 2.5, 2.5]],
    ['ninguna baja del mínimo', [0.001, 10], 1, [0.05, 0.95]],
    ['la última tampoco baja del mínimo', [1, 1], 0, [0.05, 0.05]],
    ['una sola se queda con todo', [3], 8, [8]],
    ['sin longitudes no hay reparto', [], 8, []],
  ])('%s', (_, current, target, expected) => {
    expect(values(current.map(cm), target)).toEqual(expected);
  });

  it('compara en cm aunque las unidades se mezclen', () => {
    expect(
      scaleToSum(
        [
          { value: 10, unit: 'mm' },
          { value: 3, unit: 'cm' },
        ],
        { value: 80, unit: 'mm' },
      ),
    ).toEqual([cm(2), cm(6)]);
  });
});
