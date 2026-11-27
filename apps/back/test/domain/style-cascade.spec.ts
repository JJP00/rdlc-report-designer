import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StylePatch } from '@rdlc-designer/contracts';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandOutcome } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { appliedOf, undoAll } from './command-test-utils.js';

/**
 * `setStyle` en detalle, con documentos de laboratorio: cascada
 * run > párrafo > item, viñetas, lectura del `<Style>` que viaja en `applied`,
 * rechazos y undo byte-exacto.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

function reportWith(items: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>${items}</ReportItems>
        <Height>5cm</Height>
      </Body>
      <Width>10cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;
}

const run = (value: string, style = ''): string =>
  `<TextRun><Value>${value}</Value>${style}</TextRun>`;

const paragraph = (runs: string, rest = ''): string =>
  `<Paragraph><TextRuns>${runs}</TextRuns>${rest}</Paragraph>`;

const textbox = (paragraphs: string, style = ''): string =>
  `<Textbox Name="T"><Paragraphs>${paragraphs}</Paragraphs>${style}</Textbox>`;

function open(items: string) {
  const source = reportWith(items);
  const doc = adapter.parse(source);
  const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
  return { source, doc, ctx };
}

/** Aplica `setStyle` sobre `id` y exige que no se rechace. */
function style(ctx: ReturnType<typeof open>['ctx'], patch: StylePatch, id = 'T'): CommandOutcome {
  const result = applyCommand(ctx, { cmd: 'setStyle', id, style: patch });
  if (result.isLeft()) throw new Error(`rechazado: ${result.value.reason}`);
  return result.value;
}

function expectValid(xml: string): void {
  const problems = validator.validate(xml).problems;
  expect(problems, problems.join(' | ')).toEqual([]);
}

/** Hijos de un `<Style>` como `{ Tag: texto }`; falla si hay un tag repetido. */
function tagsOf(node: RdlcNode | undefined): Record<string, string> | undefined {
  const styleNode = node?.child('Style');
  if (!styleNode) return undefined;
  const entries = styleNode.children().map((child) => [child.tagName, child.text() ?? '']);
  expect(new Set(entries.map(([tag]) => tag)).size, 'tags repetidos').toBe(entries.length);
  return Object.fromEntries(entries) as Record<string, string>;
}

function paragraphsOf(ctx: ReturnType<typeof open>['ctx']): RdlcNode[] {
  return ctx.index.get('T')?.child('Paragraphs')?.children('Paragraph') ?? [];
}

function runsOf(ctx: ReturnType<typeof open>['ctx']): RdlcNode[] {
  return paragraphsOf(ctx).flatMap((p) => p.child('TextRuns')?.children('TextRun') ?? []);
}

describe('setStyle · rechazos', () => {
  it('un item inexistente se rechaza con su id', () => {
    const { ctx } = open(textbox(paragraph(run('x'))));
    const result = applyCommand(ctx, { cmd: 'setStyle', id: 'Nope', style: { color: 'Red' } });
    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({
      code: 'E_COMMAND_REJECTED',
      reason: 'itemMissing',
      params: { id: 'Nope' },
    });
  });

  it('las claves no soportadas se listan y no se aplica ni la parte válida', () => {
    const { source, doc, ctx } = open(textbox(paragraph(run('x'))));
    const result = applyCommand(ctx, {
      cmd: 'setStyle',
      id: 'T',
      style: { color: 'Red', lineHeight: '1pt', shadow: 'x' } as unknown as StylePatch,
    });
    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({
      reason: 'styleUnsupported',
      params: { properties: 'lineHeight, shadow' },
    });
    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setStyle · overrides de párrafo', () => {
  it('reescribe el override del párrafo que lo declara y no lo añade a los demás', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(
          run('a'),
          '<Style><Color>Black</Color><VerticalAlign>Top</VerticalAlign></Style>',
        ) + paragraph(run('b')),
      ),
    );

    const outcome = style(ctx, { color: 'Red' });

    const [first, second] = paragraphsOf(ctx);
    expect(tagsOf(first)).toEqual({ Color: 'Red', VerticalAlign: 'Top' });
    expect(tagsOf(second)).toBeUndefined();
    expect(outcome.snapshotOut).toBe(true);
    expectValid(adapter.serialize(doc));

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it.each<[string, string, StylePatch, string]>([
    [
      'override de párrafo',
      textbox(paragraph(run('a'), '<Style><Color></Color></Style>')),
      { color: 'Red' },
      '<Color>Red</Color></Style></Paragraph>',
    ],
    [
      'Style de un borde',
      textbox(paragraph(run('a')), '<Style><TopBorder><Style></Style></TopBorder></Style>'),
      { border: { top: { style: 'Solid' } } },
      '<TopBorder><Style>Solid</Style></TopBorder>',
    ],
    [
      'ListStyle',
      textbox(paragraph(run('a'), '<ListStyle></ListStyle>')),
      { listStyle: 'Bulleted' },
      '<ListStyle>Bulleted</ListStyle>',
    ],
  ])(
    'un elemento vacío (%s) se reescribe y vuelve a quedar vacío al deshacer',
    (_title, items, patch, written) => {
      const { source, doc, ctx } = open(items);

      const outcome = style(ctx, patch);
      expect(adapter.serialize(doc)).toContain(written);

      expect(undoAll(ctx, outcome).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(source);
    },
  );

  it.each([
    ['top', 'PaddingTop'],
    ['left', 'PaddingLeft'],
    ['bottom', 'PaddingBottom'],
    ['right', 'PaddingRight'],
  ] as const)(
    'padding.%s sincroniza solo %s en el párrafo; los otros lados no se tocan',
    (side, tag) => {
      const sides = (value: string): string =>
        `<Style><PaddingLeft>${value}</PaddingLeft><PaddingRight>${value}</PaddingRight><PaddingTop>${value}</PaddingTop><PaddingBottom>${value}</PaddingBottom></Style>`;
      const { source, doc, ctx } = open(textbox(paragraph(run('a'), sides('9pt')), sides('2pt')));

      const outcome = style(ctx, { padding: { [side]: { value: 5, unit: 'pt' } } });

      expect(tagsOf(paragraphsOf(ctx)[0])).toEqual({
        PaddingLeft: '9pt',
        PaddingRight: '9pt',
        PaddingTop: '9pt',
        PaddingBottom: '9pt',
        [tag]: '5pt',
      });
      expectValid(adapter.serialize(doc));
      expect(undoAll(ctx, outcome).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(source);
    },
  );

  it('un parche solo de borde no toca los overrides de texto de párrafos ni runs', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(run('a'), '<Style><FontSize>14pt</FontSize></Style>'),
        '<Style><FontSize>8pt</FontSize></Style>',
      ),
    );

    const outcome = style(ctx, { border: { top: { style: 'Solid' } } });

    expect(tagsOf(paragraphsOf(ctx)[0])).toEqual({ FontSize: '14pt' });
    expect(tagsOf(runsOf(ctx)[0])).toBeUndefined();
    expect(outcome.snapshotOut).toBeUndefined();
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('una clave presente con valor undefined no se escribe ni pisa overrides', () => {
    const { doc, ctx } = open(
      textbox(
        paragraph(run('a'), '<Style><Color>Blue</Color></Style>'),
        '<Style><Color>Red</Color></Style>',
      ),
    );

    style(ctx, { fontWeight: 'Bold', color: undefined, fontSize: undefined });

    expect(tagsOf(ctx.index.get('T'))).toEqual({ Color: 'Red', FontWeight: 'Bold' });
    expect(tagsOf(paragraphsOf(ctx)[0])).toEqual({ Color: 'Blue' });
    expectValid(adapter.serialize(doc));
  });
});

describe('setStyle · fuentes en los runs', () => {
  it('rellena en cada run lo que declara el item, con el valor efectivo del párrafo', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(
          run('a') + run('b', '<Style><FontFamily>Verdana</FontFamily></Style>'),
          // `FontStyle` solo lo declara el párrafo: el run ya lo hereda de él.
          '<Style><FontStyle>Italic</FontStyle><FontFamily>Courier New</FontFamily></Style>',
        ),
        '<Style><FontFamily>Arial</FontFamily><FontSize>9pt</FontSize></Style>',
      ),
    );

    const outcome = style(ctx, { fontWeight: 'Bold' });

    const [plain, own] = runsOf(ctx);
    expect(tagsOf(plain)).toEqual({
      FontFamily: 'Courier New',
      FontSize: '9pt',
      FontWeight: 'Bold',
    });
    // El formato mixto del run se respeta.
    expect(tagsOf(own)).toEqual({ FontFamily: 'Verdana', FontSize: '9pt', FontWeight: 'Bold' });
    expectValid(adapter.serialize(doc));

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('repetir el mismo estilo no cambia el XML ni pide snapshot', () => {
    const { doc, ctx } = open(textbox(paragraph(run('a'), '<Style><Color>Black</Color></Style>')));
    style(ctx, { color: 'Red' });
    const once = adapter.serialize(doc);

    const again = style(ctx, { color: 'Red' });

    expect(adapter.serialize(doc)).toBe(once);
    expect(again.snapshotOut).toBeUndefined();
    expect(undoAll(ctx, again).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(once);
  });

  it('un cambio que solo afecta al item no pide snapshot: `applied` basta', () => {
    const { ctx } = open(textbox(paragraph(run('a'))));

    const outcome = style(ctx, { backgroundColor: 'Yellow' });

    expect(outcome.applied).toEqual([
      { id: 'T', values: { style: { backgroundColor: 'Yellow' } } },
    ]);
    expect(outcome.snapshotOut).toBeUndefined();
  });
});

describe('setStyle · ListStyle', () => {
  const FONT = '<Style><FontFamily>Arial</FontFamily></Style>';

  /** `ListStyle` directos de cada párrafo (para detectar duplicados). */
  const listStyles = (ctx: ReturnType<typeof open>['ctx']): string[][] =>
    paragraphsOf(ctx).map((p) => p.children('ListStyle').map((node) => node.text() ?? ''));

  it('activar viñetas no reescribe las fuentes y `applied` lleva el estilo del item', () => {
    const { source, doc, ctx } = open(textbox(paragraph(run('a')), FONT));

    const outcome = style(ctx, { listStyle: 'Bulleted' });

    expect(adapter.serialize(doc)).toBe(
      source.replace('</TextRuns>', '</TextRuns><ListStyle>Bulleted</ListStyle>'),
    );
    expect(appliedOf(outcome, 'T')).toEqual({ style: { fontFamily: 'Arial' } });
    expect(outcome.snapshotOut).toBe(true);
  });

  it.each([
    ['cambia el valor existente y completa los demás párrafos', 'Numbered', ['Numbered']],
    ['deja igual el párrafo que ya tenía ese valor', 'Bulleted', ['Bulleted']],
    ['con null lo quita de todos los párrafos', null, []],
  ] as const)('%s (%s), sin duplicar y con undo exacto', (_title, value, expected) => {
    const { source, doc, ctx } = open(
      textbox(paragraph(run('a'), '<ListStyle>Bulleted</ListStyle>') + paragraph(run('b'))),
    );

    const outcome = style(ctx, { listStyle: value });

    expect(listStyles(ctx)).toEqual([expected, expected]);
    expectValid(adapter.serialize(doc));
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('limpia el <ListStyle> legado del <Style> del item (no válido en el XSD)', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(run('a')),
        '<Style><FontFamily>Arial</FontFamily><ListStyle>Bulleted</ListStyle></Style>',
      ),
    );

    const outcome = style(ctx, { listStyle: 'Numbered' });

    expect(tagsOf(ctx.index.get('T'))).toEqual({ FontFamily: 'Arial' });
    expect(listStyles(ctx)).toEqual([['Numbered']]);
    expectValid(adapter.serialize(doc));
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('sobre un item sin párrafos no escribe nada', () => {
    const { source, doc, ctx } = open('<Rectangle Name="R" />');

    const outcome = style(ctx, { listStyle: 'Bulleted' }, 'R');

    expect(adapter.serialize(doc)).toBe(source);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setStyle · quitar format sin niveles intermedios', () => {
  it('en un item sin párrafos quita el <Format> de su <Style>', () => {
    const { source, doc, ctx } = open(
      '<Rectangle Name="R"><Style><Format>N2</Format><Color>Red</Color></Style></Rectangle>',
    );

    const outcome = style(ctx, { format: null }, 'R');

    expect(tagsOf(ctx.index.get('R'))).toEqual({ Color: 'Red' });
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('con el item sin <Style> limpia los runs y no le crea uno', () => {
    const { source, doc, ctx } = open(
      textbox(paragraph(run('a', '<Style><Format>N2</Format></Style>'))),
    );

    const outcome = style(ctx, { format: null });

    expect(adapter.serialize(doc)).not.toContain('<Format>');
    expect(ctx.index.get('T')?.child('Style')).toBeUndefined();
    expect(appliedOf(outcome, 'T')).toEqual({});
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setStyle · estilo que viaja en `applied`', () => {
  it('lee todas las propiedades del <Style> con la forma del contrato', () => {
    const { ctx } = open(
      textbox(
        paragraph(run('a')),
        `<Style><FontFamily>Arial</FontFamily><FontSize>9pt</FontSize><FontWeight>Bold</FontWeight><FontStyle>Italic</FontStyle><TextDecoration>Underline</TextDecoration><Color>Red</Color><Format>N2</Format><VerticalAlign>Middle</VerticalAlign><WritingMode>Vertical</WritingMode><TextAlign>Left</TextAlign><PaddingLeft>1pt</PaddingLeft><PaddingBottom>3pt</PaddingBottom></Style>`,
      ),
    );

    const outcome = style(ctx, { backgroundColor: 'Yellow' });

    expect(appliedOf(outcome, 'T')?.style).toStrictEqual({
      fontFamily: 'Arial',
      fontSize: { value: 9, unit: 'pt' },
      fontWeight: 'Bold',
      fontStyle: 'Italic',
      textDecoration: 'Underline',
      color: 'Red',
      backgroundColor: 'Yellow',
      textAlign: 'Left',
      verticalAlign: 'Middle',
      writingMode: 'Vertical',
      format: 'N2',
      padding: { left: { value: 1, unit: 'pt' }, bottom: { value: 3, unit: 'pt' } },
    });
  });

  it('no incluye claves de lo que el <Style> no declara', () => {
    const { ctx } = open(textbox(paragraph(run('a'))));

    const outcome = style(ctx, { color: 'Red' });

    expect(appliedOf(outcome, 'T')?.style).toStrictEqual({ color: 'Red' });
  });

  const generic = '<Border><Color>Black</Color><Style>Solid</Style><Width>1pt</Width></Border>';
  const base = { style: 'Solid', color: 'Black', width: { value: 1, unit: 'pt' } };
  const all = { top: base, left: base, bottom: base, right: base };

  it.each([
    ['el genérico vale para los cuatro lados', generic, all],
    [
      'un lado hereda propiedad a propiedad (solo Width propio)',
      `${generic}<TopBorder><Width>2pt</Width></TopBorder>`,
      { ...all, top: { ...base, width: { value: 2, unit: 'pt' } } },
    ],
    [
      'un lado hereda propiedad a propiedad (solo Color propio)',
      `${generic}<LeftBorder><Color>Red</Color></LeftBorder>`,
      { ...all, left: { ...base, color: 'Red' } },
    ],
    [
      'un lado hereda propiedad a propiedad (solo Style propio)',
      `${generic}<RightBorder><Style>Dashed</Style></RightBorder>`,
      { ...all, right: { ...base, style: 'Dashed' } },
    ],
    [
      'sin genérico solo aparece el lado declarado',
      '<BottomBorder><Style>Dotted</Style></BottomBorder>',
      { bottom: { style: 'Dotted' } },
    ],
    [
      'un lado con solo Color se lee con Style None',
      '<TopBorder><Color>Red</Color></TopBorder>',
      { top: { style: 'None', color: 'Red' } },
    ],
    [
      'un lado con solo Width se lee con Style None',
      '<TopBorder><Width>2pt</Width></TopBorder>',
      { top: { style: 'None', width: { value: 2, unit: 'pt' } } },
    ],
    [
      'un Style fuera del contrato (expresión) se lee como None',
      '<TopBorder><Color>Red</Color><Style>=Fields!B.Value</Style></TopBorder>',
      { top: { style: 'None', color: 'Red' } },
    ],
    [
      'un lado sin nada representable no aparece',
      '<TopBorder><Style>=Fields!B.Value</Style></TopBorder><LeftBorder></LeftBorder>',
      undefined,
    ],
  ])('bordes: %s', (_title, xml, expected) => {
    const { ctx } = open(textbox(paragraph(run('a')), `<Style>${xml}</Style>`));

    const outcome = style(ctx, { backgroundColor: 'Yellow' });

    expect(appliedOf(outcome, 'T')?.style).toStrictEqual({
      backgroundColor: 'Yellow',
      ...(expected ? { border: expected } : {}),
    });
  });
});

/*
 * Regresión, antes del arreglo: los índices «prístinos» de los nodos quitados se calculan en
 * el primer borrado, cuando el mismo comando quizá ya ha INSERTADO un hijo en
 * ese contenedor. El inverso quita lo insertado antes de reinsertar, así que el
 * índice queda desplazado y el nodo vuelve en otra posición
 * (`createOriginalIndexes` en setStyle.ts).
 */
describe('setStyle · regresión: undo al insertar y quitar en el mismo contenedor', () => {
  it.each<[string, string, StylePatch]>([
    [
      'propiedad nueva + otra a null',
      '<FontWeight>Bold</FontWeight><VerticalAlign>Top</VerticalAlign>',
      { fontFamily: 'Arial', fontWeight: null },
    ],
    [
      'lado de borde nuevo + otro a null',
      '<BottomBorder><Style>Solid</Style></BottomBorder><VerticalAlign>Top</VerticalAlign>',
      { border: { top: { style: 'Solid' }, bottom: null } },
    ],
  ])('%s: el undo es byte-exacto', (_title, xml, patch) => {
    const { source, doc, ctx } = open(textbox(paragraph(run('a')), `<Style>${xml}</Style>`));

    const outcome = style(ctx, patch);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(source);
  });
});

/*
 * Regresión, antes del arreglo: un parche que solo QUITA deja un `<Style>` vacío donde
 * no lo había (setStyle.ts: `applyStyleToNode` crea el del item para cualquier
 * clave y `writeTextAlign` el de cada párrafo también con `null`), contra la
 * intención declarada de no ensuciar el fichero con `<Style />` vacíos.
 */
describe('setStyle · regresión: quitar lo que no existe crea un <Style> vacío', () => {
  it.each<[string, StylePatch]>([
    ['color', { color: null }],
    ['textAlign', { textAlign: null }],
  ])('%s: null sobre un textbox sin <Style> no cambia el XML', (_key, patch) => {
    const { source, doc, ctx } = open(textbox(paragraph(run('a'))));

    style(ctx, patch);

    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setStyle · parches que no tienen nada que escribir', () => {
  it.each<[string, string, StylePatch, string]>([
    [
      'claves presentes con valor undefined',
      textbox(paragraph(run('a'))),
      { color: undefined, padding: { left: undefined } },
      'T',
    ],
    [
      'quitar un lado de padding sin <Style>',
      textbox(paragraph(run('a'))),
      { padding: { left: null } },
      'T',
    ],
    [
      'textAlign null en un item sin párrafos ni <Style>',
      '<Rectangle Name="R" />',
      { textAlign: null },
      'R',
    ],
  ])('%s: el XML no cambia', (_title, items, patch, id) => {
    const { source, doc, ctx } = open(items);

    const outcome = style(ctx, patch, id);

    expect(adapter.serialize(doc)).toBe(source);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('quitar un lado de padding no toca el padding propio del párrafo', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(run('a'), '<Style><PaddingLeft>9pt</PaddingLeft></Style>'),
        '<Style><PaddingLeft>2pt</PaddingLeft></Style>',
      ),
    );

    const outcome = style(ctx, { padding: { left: null } });

    expect(tagsOf(ctx.index.get('T'))).toEqual({});
    expect(tagsOf(paragraphsOf(ctx)[0])).toEqual({ PaddingLeft: '9pt' });
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  // La app marca la sesión como modificada según `isDirty()` del documento.
  it.each<[string, string, StylePatch]>([
    [
      'ListStyle',
      textbox(paragraph(run('a'), '<ListStyle>Bulleted</ListStyle>')),
      { listStyle: 'Bulleted' },
    ],
    [
      'borde',
      textbox(paragraph(run('a')), '<Style><TopBorder><Style>Solid</Style></TopBorder></Style>'),
      { border: { top: { style: 'Solid' } } },
    ],
  ])('repetir el %s actual no marca el documento como modificado', (_title, items, patch) => {
    const { source, doc, ctx } = open(items);

    style(ctx, patch);

    expect(doc.isDirty()).toBe(false);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('repetir un color de borde escrito con &quot; conserva sus bytes', () => {
    const color = '=IIf(True, "Red", "Black")';
    const { source, doc, ctx } = open(
      textbox(
        paragraph(run('a')),
        `<Style><TopBorder><Color>${color.replaceAll('"', '&quot;')}</Color><Style>Solid</Style></TopBorder></Style>`,
      ),
    );

    style(ctx, { border: { top: { style: 'Solid', color } } });

    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setStyle · ficheros poco habituales', () => {
  it('con un tag repetido en <Style> (el XSD lo admite) el undo devuelve el quitado a su sitio', () => {
    const { source, doc, ctx } = open(
      textbox(
        paragraph(run('a')),
        '<Style><Color>Red</Color><FontWeight>Bold</FontWeight><Color>Blue</Color></Style>',
      ),
    );
    expectValid(source);

    const outcome = style(ctx, { color: null });

    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('insertar y quitar en el <Style> de un run en el mismo comando se deshace byte a byte', () => {
    // `FontFamily` entra delante de `VerticalAlign` y `Format` sale de detrás.
    const { source, doc, ctx } = open(
      textbox(
        paragraph(
          run(
            'a',
            '<Style><VerticalAlign>Top</VerticalAlign><Format>N2</Format><Color>Red</Color></Style>',
          ),
        ),
        '<Style><FontFamily>Arial</FontFamily></Style>',
      ),
    );

    const outcome = style(ctx, { fontFamily: 'Segoe UI', format: null });

    expect(tagsOf(runsOf(ctx)[0])).toEqual({
      FontFamily: 'Segoe UI',
      VerticalAlign: 'Top',
      Color: 'Red',
    });
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('un párrafo sin <TextRuns> no impide aplicar el estilo a los demás', () => {
    const { source, doc, ctx } = open(textbox(`<Paragraph />${paragraph(run('a'))}`));

    const outcome = style(ctx, { color: 'Red', format: null });

    expect(runsOf(ctx).map((node) => tagsOf(node))).toEqual([{ Color: 'Red' }]);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it("vaciar con '' un color escrito sobre un <Color /> se aplica sin fallar", () => {
    const { ctx } = open(textbox(paragraph(run('a')), '<Style><Color /></Style>'));
    style(ctx, { color: 'Red' });

    const result = applyCommand(ctx, { cmd: 'setStyle', id: 'T', style: { color: '' } });

    expect(result.isRight()).toBe(true);
    expect(ctx.index.get('T')?.child('Style')?.child('Color')?.text()).toBeUndefined();
  });
});

/*
 * Bug sin corregir: el undo de `setStyle` es un `setStyle(anterior)` que vuelve a
 * sincronizar los overrides. Un run o párrafo que YA tenía el valor nuevo no
 * generó inverso en la ida, así que al deshacer se queda con el valor anterior
 * del item: el undo cambia formato que el comando no tocó.
 * Quitar `.fails` al corregirlo; el test debe pasar entonces.
 */
describe('setStyle · bug: el undo pisa overrides que ya tenían el valor nuevo', () => {
  it.fails.each<[string, string, StylePatch]>([
    [
      'run',
      textbox(
        paragraph(run('a', '<Style><Color>Red</Color></Style>')),
        '<Style><Color>Black</Color></Style>',
      ),
      { color: 'Red' },
    ],
    [
      'párrafo',
      textbox(
        paragraph(run('a'), '<Style><VerticalAlign>Top</VerticalAlign></Style>'),
        '<Style><VerticalAlign>Middle</VerticalAlign></Style>',
      ),
      { verticalAlign: 'Top' },
    ],
  ])('override en el %s', (_title, items, patch) => {
    const { source, doc, ctx } = open(items);

    const outcome = style(ctx, patch);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(source);
  });
});

/*
 * Bug sin corregir: el valor anterior se lee interpretado (`readLength` o
 * `text() ?? null`) en vez de guardar el nodo. Al deshacer, una longitud que es
 * una expresión o un `<Color />` vacío se BORRAN, y `12.0pt` vuelve como `12pt`
 * (`writeStylePatch` en setStyle.ts).
 * Quitar `.fails` al corregirlo; el test debe pasar entonces.
 */
describe('setStyle · bug: el undo no restaura el texto anterior tal cual', () => {
  const size = { value: 9, unit: 'pt' } as const;

  it.fails.each<[string, string, StylePatch]>([
    ['FontSize con expresión', '<FontSize>=Fields!S.Value</FontSize>', { fontSize: size }],
    ['FontSize escrito 12.0pt', '<FontSize>12.0pt</FontSize>', { fontSize: size }],
    [
      'padding con expresión',
      '<PaddingLeft>=Fields!S.Value</PaddingLeft>',
      { padding: { left: size } },
    ],
    ['<Color /> vacío', '<Color />', { color: 'Red' }],
  ])('%s', (_title, xml, patch) => {
    const { source, doc, ctx } = open(textbox(paragraph(run('a')), `<Style>${xml}</Style>`));

    const outcome = style(ctx, patch);
    expect(undoAll(ctx, outcome).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(source);
  });
});

/*
 * Bug menor sin corregir: `shadowedTags` promete «solo las claves con valor»,
 * pero `padding: { left: null }` cuenta como valor. Un parche que solo quita
 * padding escribe además las fuentes del item en los runs.
 * Quitar `.fails` al corregirlo; el test debe pasar entonces.
 */
describe('setStyle · bug: quitar un lado de padding escribe fuentes en los runs', () => {
  it.fails('el run se queda como estaba', () => {
    const { ctx } = open(
      textbox(
        paragraph(run('a')),
        '<Style><FontFamily>Arial</FontFamily><PaddingLeft>1pt</PaddingLeft></Style>',
      ),
    );

    style(ctx, { padding: { left: null } });

    expect(tagsOf(runsOf(ctx)[0])).toBeUndefined();
  });
});
