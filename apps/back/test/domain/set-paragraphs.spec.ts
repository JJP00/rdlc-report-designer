import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import type { ParagraphDto } from '@rdlc-designer/contracts';

/**
 * `setParagraphs` (editor de texto): reemplaza los párrafos de un Textbox con
 * formato por run/párrafo. Un paso de undo, byte-exacto, y el XML resultante
 * valida el XSD (el guardado se bloquea si no).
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

/** Informe de laboratorio con los items indicados en el cuerpo. */
function openLab(items: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems></Body></ReportSection></ReportSections>
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

/** Textbox `T` de laboratorio con `<Style>` de item opcional. */
function lab(paragraphStyle: string, itemStyle: string): string {
  return `<Textbox Name="T"><Paragraphs><Paragraph><TextRuns><TextRun><Value>x</Value></TextRun></TextRuns>${paragraphStyle}</Paragraph></Paragraphs>${itemStyle}</Textbox>`;
}

describe('setParagraphs · texto mixto', () => {
  it('reemplaza los párrafos con runs, etiquetas y formato (y el undo es exacto)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setParagraphs',
        id: 'TextboxVATClauseDesc',
        paragraphs: [
          {
            style: { textAlign: 'Center' },
            runs: [
              { value: 'IVA: ' },
              {
                value: '=Fields!BTCVATClause_Code.Value',
                label: 'BTCVATClause_Code',
                style: { fontWeight: 'Bold', fontSize: { value: 9, unit: 'pt' } },
              },
            ],
          },
          { runs: [{ value: 'Segunda línea' }] },
        ],
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const paragraphs = index
      .get('TextboxVATClauseDesc')
      ?.child('Paragraphs')
      ?.children('Paragraph');
    expect(paragraphs).toHaveLength(2);

    const runs = paragraphs![0]!.child('TextRuns')?.children('TextRun');
    expect(runs).toHaveLength(2);
    expect(runs![0]?.child('Value')?.text()).toBe('IVA: ');
    // La etiqueta de diseñador se conserva (BC la muestra en lugar del valor).
    expect(runs![1]?.child('Label')?.text()).toBe('BTCVATClause_Code');
    expect(runs![1]?.child('Value')?.text()).toBe('=Fields!BTCVATClause_Code.Value');
    expect(runs![1]?.child('Style')?.child('FontWeight')?.text()).toBe('Bold');
    expect(runs![1]?.child('Style')?.child('FontSize')?.text()).toBe('9pt');
    // El estilo del párrafo (alineación) va en su propio `<Style>`.
    expect(paragraphs![0]!.child('Style')?.child('TextAlign')?.text()).toBe('Center');
    expect(paragraphs![1]!.child('TextRuns')?.children('TextRun')).toHaveLength(1);

    const problems = validator.validate(adapter.serialize(doc)).problems;
    expect(problems, problems.join(' | ')).toEqual([]);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('escribe ListStyle como hijo del Paragraph (no en su Style)', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');
    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setParagraphs',
        id: 'TextboxVATClauseDesc',
        paragraphs: [{ style: { listStyle: 'Bulleted' }, runs: [{ value: 'Primera' }] }],
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const paragraph = index
      .get('TextboxVATClauseDesc')
      ?.child('Paragraphs')
      ?.children('Paragraph')[0];
    expect(paragraph?.child('ListStyle')?.text()).toBe('Bulleted');
    expect(paragraph?.child('Style')?.child('ListStyle')).toBeUndefined();

    const problems = validator.validate(adapter.serialize(doc)).problems;
    expect(problems, problems.join(' | ')).toEqual([]);
  });

  it('hereda las fuentes del item en los runs nuevos (RB las resuelve ahí)', () => {
    const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Textbox Name="T">
            <Paragraphs>
              <Paragraph><TextRuns><TextRun><Value>x</Value></TextRun></TextRuns></Paragraph>
            </Paragraphs>
            <Style><FontSize>9pt</FontSize><FontWeight>Bold</FontWeight></Style>
          </Textbox>
        </ReportItems>
      </Body>
    </ReportSection>
  </ReportSections>
</Report>`;
    const doc = adapter.parse(source);
    const index = DocumentIndex.build(doc.root);

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setParagraphs', id: 'T', paragraphs: [{ runs: [{ value: 'nuevo' }] }] },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const output = adapter.serialize(doc);
    // El run nuevo hereda la fuente del item (BC la escribe en el run).
    expect(output).toMatch(
      /<TextRun><Value>nuevo<\/Value><Style><FontSize>9pt<\/FontSize><FontWeight>Bold<\/FontWeight><\/Style><\/TextRun>/,
    );
    const problems = validator.validate(output).problems;
    expect(problems, problems.join(' | ')).toEqual([]);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('rechaza elementos que no son Textbox y párrafos sin runs', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');

    const notTextbox = applyCommand(
      { root: doc.root, index },
      { cmd: 'setParagraphs', id: 'LinesTable', paragraphs: [{ runs: [{ value: 'x' }] }] },
    );
    expect(notTextbox.isLeft()).toBe(true);
    if (notTextbox.isLeft()) expect(notTextbox.value.reason).toBe('notATextbox');

    const noRuns = applyCommand(
      { root: doc.root, index },
      { cmd: 'setParagraphs', id: 'TextboxVATClauseDesc', paragraphs: [{ runs: [] }] },
    );
    expect(noRuns.isLeft()).toBe(true);
    if (noRuns.isLeft()) {
      expect(noRuns.value.reason).toBe('paragraphWithoutRuns');
      expect(noRuns.value.params).toEqual({ index: 1 });
    }

    const noParagraphs = applyCommand(
      { root: doc.root, index },
      { cmd: 'setParagraphs', id: 'TextboxVATClauseDesc', paragraphs: [] },
    );
    expect(noParagraphs.isLeft()).toBe(true);
    if (noParagraphs.isLeft()) expect(noParagraphs.value.reason).toBe('paragraphsEmpty');
  });

  it.each([
    ['un item inexistente', 'Nope', 'itemMissing'],
    ['un item que no es Textbox', 'R', 'notATextbox'],
    ['un Textbox sin <Paragraphs>', 'Hueco', 'paragraphsMissing'],
  ])('rechaza %s con su id y no toca el documento', (_title, id, reason) => {
    const { source, doc, ctx } = openLab('<Rectangle Name="R" /><Textbox Name="Hueco" />');

    const result = applyCommand(ctx, {
      cmd: 'setParagraphs',
      id,
      paragraphs: [{ runs: [{ value: 'x' }] }],
    });

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ code: 'E_COMMAND_REJECTED', reason, params: { id } });
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('indica qué párrafo se quedó sin runs (contando desde 1)', () => {
    const { source, doc, ctx } = openLab(lab('', ''));

    const result = applyCommand(ctx, {
      cmd: 'setParagraphs',
      id: 'T',
      paragraphs: [{ runs: [{ value: 'a' }] }, { runs: [] }],
    });

    expect(result.value).toMatchObject({ reason: 'paragraphWithoutRuns', params: { index: 2 } });
    expect(adapter.serialize(doc)).toBe(source);
  });

  it.each<[string, ParagraphDto, string]>([
    [
      'etiqueta y estilos vacíos no escriben nada',
      { style: {}, runs: [{ value: 'a', label: '', style: {} }] },
      '<Paragraph><TextRuns><TextRun><Value>a</Value></TextRun></TextRuns></Paragraph>',
    ],
    [
      'un estilo de párrafo solo con listStyle no crea <Style>',
      { style: { listStyle: 'Numbered' }, runs: [{ value: 'a' }] },
      '<Paragraph><TextRuns><TextRun><Value>a</Value></TextRun></TextRuns><ListStyle>Numbered</ListStyle></Paragraph>',
    ],
  ])('%s', (_title, dto, expected) => {
    const { doc, ctx } = openLab(lab('', ''));

    const applied = applyCommand(ctx, { cmd: 'setParagraphs', id: 'T', paragraphs: [dto] });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(adapter.serialize(doc)).toContain(`<Paragraphs>${expected}</Paragraphs>`);
    expect(applied.value.snapshotOut).toBe(true);
  });

  it('el formato propio del run gana al del item y solo se completa lo que falta', () => {
    const { source, doc, ctx } = openLab(
      lab('', '<Style><FontWeight>Normal</FontWeight><FontSize>9pt</FontSize></Style>'),
    );

    const applied = applyCommand(ctx, {
      cmd: 'setParagraphs',
      id: 'T',
      paragraphs: [{ runs: [{ value: 'a', style: { fontWeight: 'Bold' } }] }],
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(adapter.serialize(doc)).toContain(
      '<TextRun><Value>a</Value><Style><FontWeight>Bold</FontWeight><FontSize>9pt</FontSize></Style></TextRun>',
    );
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  /*
   * Regresión, antes del arreglo: `inheritItemTextStyle` copia al run las fuentes del ITEM
   * aunque el PÁRRAFO declare otra. Por la precedencia RDL (run > párrafo >
   * item) el estilo de párrafo pedido queda anulado. `setStyle` sí usa el valor
   * efectivo (`párrafo ?? item`).
   */
  it('regresión: la herencia del item no anula el estilo pedido para el párrafo', () => {
    const { ctx } = openLab(lab('', '<Style><FontWeight>Normal</FontWeight></Style>'));

    const applied = applyCommand(ctx, {
      cmd: 'setParagraphs',
      id: 'T',
      paragraphs: [{ style: { fontWeight: 'Bold' }, runs: [{ value: 'a' }] }],
    });
    expect(applied.isRight()).toBe(true);

    const paragraph = ctx.index.get('T')?.child('Paragraphs')?.child('Paragraph');
    const effective =
      paragraph?.child('TextRuns')?.child('TextRun')?.child('Style')?.child('FontWeight')?.text() ??
      paragraph?.child('Style')?.child('FontWeight')?.text();
    expect(effective).toBe('Bold');
  });
});

describe('setParagraphs · herencia con estilo de párrafo parcial', () => {
  it('lo que el <Style> del párrafo no declara se hereda del item', () => {
    const { ctx } = openLab(lab('', '<Style><FontWeight>Bold</FontWeight></Style>'));

    const applied = applyCommand(ctx, {
      cmd: 'setParagraphs',
      id: 'T',
      paragraphs: [{ style: { textAlign: 'Center' }, runs: [{ value: 'a' }] }],
    });
    expect(applied.isRight()).toBe(true);

    const paragraph = ctx.index.get('T')?.child('Paragraphs')?.child('Paragraph');
    const runStyle = paragraph?.child('TextRuns')?.child('TextRun')?.child('Style');
    expect(runStyle?.children().map((node) => [node.tagName, node.text()])).toEqual([
      ['FontWeight', 'Bold'],
    ]);
  });
});
