import type { RdlcCommand } from '@rdlc-designer/contracts';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type {
  CommandContext,
  AppliedCommand,
} from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * Bandas y ancho de sección sobre informes mínimos: el ajuste al contenido en
 * cada banda, lo que se crea cuando falta, los no-op y los rechazos. El corpus
 * real se cubre en `page-regions.spec.ts`.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

function report(sections: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">${sections}</Report>`;
}

function section(content: string): string {
  return report(`<ReportSections><ReportSection>${content}</ReportSection></ReportSections>`);
}

function items(name: string, geometry: string): string {
  return `<ReportItems><Rectangle Name="${name}">${geometry}</Rectangle></ReportItems>`;
}

const BODY = '<Body><Height>5cm</Height></Body>';

function open(xml: string): {
  ctx: CommandContext;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
} {
  const doc = adapter.parse(xml);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

function run(ctx: CommandContext, command: RdlcCommand): AppliedCommand {
  const applied = applyCommand(ctx, command);
  if (applied.isLeft()) throw new Error(`Rechazado: ${applied.value.reason}`);
  return applied.value;
}

/** Aplica, comprueba el XML y el XSD, y que el undo deja los bytes de partida. */
function expectRoundTrip(xml: string, command: RdlcCommand, expected: string): void {
  const { ctx, doc } = open(xml);
  const outcome = run(ctx, command);

  const output = adapter.serialize(doc);
  expect(output).toBe(expected);
  expect(validator.validate(output).problems).toEqual([]);

  expect(undoAll(ctx, outcome).isRight()).toBe(true);
  expect(adapter.serialize(doc)).toBe(xml);
}

describe('setSectionWidth · ajuste al contenido', () => {
  const narrow = '<Left>1cm</Left><Width>1cm</Width>';
  const wide = '<Left>10cm</Left><Width>2cm</Width>';

  function threeBands(widest: 'body' | 'header' | 'footer'): string {
    const of = (band: string): string => (band === widest ? wide : narrow);
    return section(
      `<Body>${items('B', of('body'))}<Height>5cm</Height></Body><Width>15cm</Width>` +
        `<Page><PageHeader><Height>2cm</Height>${items('H', of('header'))}</PageHeader>` +
        `<PageFooter><Height>2cm</Height>${items('F', of('footer'))}</PageFooter></Page>`,
    );
  }

  it.each(['body', 'header', 'footer'] as const)(
    'el borde derecho del contenido de %s limita el ancho',
    (widest) => {
      const xml = threeBands(widest);

      expectRoundTrip(
        xml,
        { cmd: 'setSectionWidth', width: cm(3) },
        xml.replace('<Width>15cm</Width>', '<Width>12cm</Width>'),
      );
    },
  );

  it.each([
    ['sin <Page>', `${BODY}<Width>15cm</Width>`],
    ['con un <Page> sin bandas', `${BODY}<Width>15cm</Width><Page />`],
    [
      'con bandas sin ReportItems',
      `${BODY}<Width>15cm</Width><Page><PageHeader><Height>1cm</Height></PageHeader><PageFooter><Height>1cm</Height></PageFooter></Page>`,
    ],
  ])('%s no hay contenido que lo limite', (_name, content) => {
    const xml = section(content);

    expectRoundTrip(
      xml,
      { cmd: 'setSectionWidth', width: cm(3) },
      xml.replace('<Width>15cm</Width>', '<Width>3cm</Width>'),
    );
  });

  it('una sección sin <Body> tampoco tiene contenido que lo limite', () => {
    // (Sin `Body` el informe no valida el XSD: es el caso defensivo.)
    const { ctx, doc } = open(section('<Width>15cm</Width>'));

    run(ctx, { cmd: 'setSectionWidth', width: cm(3) });

    expect(adapter.serialize(doc)).toBe(section('<Width>3cm</Width>'));
  });

  it('pedir exactamente el ancho del contenido conserva la unidad pedida', () => {
    const { ctx, doc } = open(threeBands('body'));

    run(ctx, { cmd: 'setSectionWidth', width: { value: 120, unit: 'mm' } });

    expect(adapter.serialize(doc)).toContain('</Body><Width>120mm</Width>');
  });

  it('si la sección no declara Width, lo crea en su sitio y el undo lo quita', () => {
    // (Sin `Width` el informe no valida el XSD: es el caso defensivo.)
    const xml = section(`${BODY}<Page />`);
    const { ctx, doc } = open(xml);

    const outcome = run(ctx, { cmd: 'setSectionWidth', width: cm(12) });

    expect(adapter.serialize(doc)).toBe(section(`${BODY}<Width>12cm</Width><Page />`));
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('setRegionHeight · ajuste al contenido y creación', () => {
  const HEADER = section(
    `${BODY}<Width>15cm</Width><Page><PageHeader><Height>3cm</Height>${items('H', '<Top>0.5cm</Top><Height>1.5cm</Height>')}</PageHeader></Page>`,
  );

  it.each([
    ['por encima del contenido, el pedido', cm(4), '4cm'],
    ['por debajo del contenido, el fondo del contenido', cm(1), '2cm'],
    ['justo en el contenido, el pedido con su unidad', { value: 20, unit: 'mm' }, '20mm'],
  ] as const)('escribe %s', (_name, height, written) => {
    expectRoundTrip(
      HEADER,
      { cmd: 'setRegionHeight', region: 'pageHeader', height },
      HEADER.replace('<Height>3cm</Height>', `<Height>${written}</Height>`),
    );
  });

  it.each([
    ['el cuerpo', 'body', '<Body><Style /></Body>', '<Body><Height>4cm</Height><Style /></Body>'],
    [
      'una banda',
      'pageHeader',
      '<Page><PageHeader><PrintOnFirstPage>true</PrintOnFirstPage></PageHeader></Page>',
      '<Page><PageHeader><Height>4cm</Height><PrintOnFirstPage>true</PrintOnFirstPage></PageHeader></Page>',
    ],
  ] as const)(
    'si %s no declara Height, lo crea en su orden canónico y el undo lo quita',
    (_name, region, before, after) => {
      const body = region === 'body' ? '' : BODY;
      const xml = section(
        region === 'body' ? `${before}<Width>15cm</Width>` : `${body}<Width>15cm</Width>${before}`,
      );

      expectRoundTrip(
        xml,
        { cmd: 'setRegionHeight', region, height: cm(4) },
        xml.replace(before, after),
      );
    },
  );

  it('crea la banda que falta con solo el alto pedido y el undo la quita', () => {
    const xml = section(`${BODY}<Width>15cm</Width><Page />`);
    const { ctx, doc } = open(xml);

    const outcome = run(ctx, { cmd: 'setRegionHeight', region: 'pageFooter', height: cm(2) });

    expect(adapter.serialize(doc)).toContain(
      '<PageFooter><Height>2cm</Height></PageFooter></Page>',
    );
    expect(validator.validate(adapter.serialize(doc)).problems).toEqual([]);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  // Regresión (antes del arreglo): si además falta `<Page>`, el inverso solo quita la banda y deja un
  // `<Page>` vacío (lo que BUG-14 corrigió en `setRegionPresent`).
  it('crear la banda en un informe sin <Page>: el undo quita también el <Page>', () => {
    const xml = section(`${BODY}<Width>15cm</Width>`);
    const { ctx, doc } = open(xml);

    const outcome = run(ctx, { cmd: 'setRegionHeight', region: 'pageHeader', height: cm(2) });
    expect(undoAll(ctx, outcome).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('cambios que no cambian nada', () => {
  const XML = section(
    `${BODY}<Width>15cm</Width><Page><PageHeader><Height>2cm</Height><PrintOnFirstPage>true</PrintOnFirstPage><PrintOnLastPage>false</PrintOnLastPage></PageHeader></Page>`,
  );

  it.each<RdlcCommand>([
    { cmd: 'setSectionWidth', width: cm(15) },
    { cmd: 'setRegionHeight', region: 'body', height: cm(5) },
    { cmd: 'setRegionHeight', region: 'pageHeader', height: cm(2) },
    {
      cmd: 'setHeaderFooterOptions',
      region: 'pageHeader',
      printOnFirstPage: true,
      printOnLastPage: false,
    },
  ])('$cmd con los valores actuales no marca el documento ni deja inverso', (command) => {
    const { ctx, doc } = open(XML);

    const outcome = run(ctx, command);

    expect(outcome.change.isEmpty).toBe(true);
    expect(doc.isDirty()).toBe(false);
    expect(adapter.serialize(doc)).toBe(XML);
  });

  it.each([
    ['insertar una banda que ya está', XML, 'pageHeader', true],
    ['quitar una banda que no está', XML, 'pageFooter', false],
    ['quitar una banda sin <Page>', section(`${BODY}<Width>15cm</Width>`), 'pageHeader', false],
  ] as const)('%s: sin cambios y con proyección completa', (_name, xml, region, present) => {
    const { ctx, doc } = open(xml);

    const outcome = run(ctx, { cmd: 'setRegionPresent', region, present });

    expect(outcome).toEqual({
      change: expect.objectContaining({ isEmpty: true }),
      snapshotOut: true,
    });
    expect(doc.isDirty()).toBe(false);
  });
});

describe('setHeaderFooterOptions', () => {
  const XML = section(
    `${BODY}<Width>15cm</Width><Page><PageHeader><Height>2cm</Height></PageHeader></Page>`,
  );

  it.each(['PrintOnFirstPage', 'PrintOnLastPage'] as const)(
    'con una sola opción escribe solo %s',
    (tag) => {
      const option = tag === 'PrintOnFirstPage' ? 'printOnFirstPage' : 'printOnLastPage';

      expectRoundTrip(
        XML,
        { cmd: 'setHeaderFooterOptions', region: 'pageHeader', [option]: false },
        XML.replace('</PageHeader>', `<${tag}>false</${tag}></PageHeader>`),
      );
    },
  );

  it('cambiar un flag existente solo toca ese y el undo restaura el anterior', () => {
    const xml = XML.replace(
      '</PageHeader>',
      '<PrintOnFirstPage>true</PrintOnFirstPage><PrintOnLastPage>true</PrintOnLastPage></PageHeader>',
    );

    expectRoundTrip(
      xml,
      { cmd: 'setHeaderFooterOptions', region: 'pageHeader', printOnLastPage: false },
      xml.replace(
        '<PrintOnLastPage>true</PrintOnLastPage>',
        '<PrintOnLastPage>false</PrintOnLastPage>',
      ),
    );
  });

  it.each([
    ['la banda', `${BODY}<Width>15cm</Width><Page />`],
    ['el <Page> y la banda', `${BODY}<Width>15cm</Width>`],
  ])('si faltaba %s, el undo se lleva lo que creó', (_name, content) => {
    const xml = section(content);
    const { ctx, doc } = open(xml);

    const outcome = run(ctx, {
      cmd: 'setHeaderFooterOptions',
      region: 'pageFooter',
      printOnFirstPage: true,
    });

    expect(adapter.serialize(doc)).toContain(
      '<PageFooter><PrintOnFirstPage>true</PrintOnFirstPage></PageFooter></Page>',
    );
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('sin ninguna opción se rechaza sin crear nada', () => {
    const xml = section(`${BODY}<Width>15cm</Width>`);
    const { ctx, doc } = open(xml);

    const applied = applyCommand(ctx, { cmd: 'setHeaderFooterOptions', region: 'pageHeader' });

    expect(applied.isLeft() && applied.value.reason).toBe('noOptionToChange');
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('tamaño y márgenes en un informe sin <Page>', () => {
  const XML = section(`${BODY}<Width>15cm</Width>`);

  it.each<[string, RdlcCommand, string]>([
    [
      'setPageSize',
      { cmd: 'setPageSize', width: cm(30), height: cm(20) },
      '<PageHeight>20cm</PageHeight><PageWidth>30cm</PageWidth>',
    ],
    [
      'setPageMargins',
      { cmd: 'setPageMargins', top: cm(1), bottom: cm(2), left: cm(3), right: cm(4) },
      '<LeftMargin>3cm</LeftMargin><RightMargin>4cm</RightMargin><TopMargin>1cm</TopMargin><BottomMargin>2cm</BottomMargin>',
    ],
  ])(
    '%s crea el <Page> con cada medida en su etiqueta y el undo lo quita',
    (_name, command, page) => {
      expectRoundTrip(
        XML,
        command,
        XML.replace('</ReportSection>', `<Page>${page}</Page></ReportSection>`),
      );
    },
  );
});

describe('comandos de página · informes sin las piezas necesarias', () => {
  const COMMANDS: RdlcCommand[] = [
    { cmd: 'setRegionHeight', region: 'body', height: cm(2) },
    { cmd: 'setSectionWidth', width: cm(10) },
    { cmd: 'setRegionPresent', region: 'pageHeader', present: true },
    { cmd: 'setHeaderFooterOptions', region: 'pageHeader', printOnFirstPage: true },
    { cmd: 'setPageSize', width: cm(21), height: cm(29.7) },
    { cmd: 'setPageMargins', top: cm(1), bottom: cm(1), left: cm(1), right: cm(1) },
  ];

  describe.each([
    ['sin ReportSections', report('')],
    ['sin ReportSection', report('<ReportSections />')],
  ])('%s', (_name, xml) => {
    it.each(COMMANDS)('$cmd se rechaza con reportSectionMissing', (command) => {
      const { ctx, doc } = open(xml);

      const applied = applyCommand(ctx, command);

      expect(applied.isLeft() && applied.value.code).toBe('E_COMMAND_REJECTED');
      expect(applied.isLeft() && applied.value.reason).toBe('reportSectionMissing');
      expect(adapter.serialize(doc)).toBe(xml);
    });
  });

  it('el alto del cuerpo en una sección sin <Body> se rechaza con bodyMissing', () => {
    const { ctx } = open(section('<Width>15cm</Width>'));

    const applied = applyCommand(ctx, { cmd: 'setRegionHeight', region: 'body', height: cm(2) });

    expect(applied.isLeft() && applied.value.reason).toBe('bodyMissing');
  });
});
