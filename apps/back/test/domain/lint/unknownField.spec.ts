import { describe, expect, it } from 'vitest';
import { lintUnknownFields } from '../../../src/domain/lint/rules/unknownField.js';
import { bodySection, dataSet, rawReport, reportRoot, textbox } from './support.js';

/**
 * Regla `unknownField`: `Fields!X` con `X` que no es campo de ningún DataSet.
 */

const DATASETS = dataSet('DataSet_Result', ['No', 'Amount']);

describe('lintUnknownFields', () => {
  it('no reporta campos que existen en algún DataSet (sin distinguir mayúsculas)', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '=Fields!No.Value') + textbox('T2', '=fields!amount.Value'),
    });
    expect(lintUnknownFields(root)).toEqual([]);
  });

  it('reporta un campo inexistente con su item y la etiqueta del elemento', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '=Fields!Missing.Value'),
    });
    expect(lintUnknownFields(root)).toEqual([
      {
        rule: 'unknownField',
        severity: 'error',
        itemId: 'T1',
        location: 'Value',
        params: { field: 'Missing' },
      },
    ]);
  });

  it('reporta cada campo una sola vez por expresión, sin distinguir mayúsculas', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '=Fields!Missing.Value &amp; Fields!MISSING.Value'),
    });
    expect(lintUnknownFields(root).map((f) => f.params)).toEqual([{ field: 'Missing' }]);
  });

  it('el mismo campo en dos expresiones se reporta en cada una', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '=Fields!Missing.Value') + textbox('T2', '=Fields!Missing.Value'),
    });
    expect(lintUnknownFields(root).map((f) => f.itemId)).toEqual(['T1', 'T2']);
  });

  it('un campo de un segundo DataSet también es conocido', () => {
    const root = reportRoot({
      dataSets: DATASETS + dataSet('Otro', ['Extra']),
      items: textbox('T1', '=Fields!Extra.Value'),
    });
    expect(lintUnknownFields(root)).toEqual([]);
  });

  it('no confunde ReportItems! con un campo', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '=ReportItems!T1.Value'),
    });
    expect(lintUnknownFields(root)).toEqual([]);
  });

  it('fuera de un item de informe el hallazgo no lleva itemId', () => {
    const root = reportRoot({
      dataSets:
        '<DataSet Name="D"><Fields><Field Name="Calc"><Value>=Fields!Gone.Value</Value></Field></Fields></DataSet>',
    });
    expect(lintUnknownFields(root)).toStrictEqual([
      { rule: 'unknownField', severity: 'error', location: 'Value', params: { field: 'Gone' } },
    ]);
  });

  it('ignora las referencias dentro de cadenas', () => {
    const root = reportRoot({
      dataSets: DATASETS,
      items: textbox('T1', '="Fields!Missing" &amp; Fields!No.Value'),
    });
    expect(lintUnknownFields(root)).toEqual([]);
  });

  it.each([
    ['sin bloque DataSets', ''],
    ['con un DataSet sin Fields', '<DataSets><DataSet Name="D" /></DataSets>'],
    [
      'con un Field sin Name',
      '<DataSets><DataSet Name="D"><Fields><Field /></Fields></DataSet></DataSets>',
    ],
  ])('no lanza %s: todo campo referenciado es desconocido', (_title, dataSets) => {
    const root = rawReport(dataSets + bodySection(textbox('T1', '=Fields!No.Value')));
    expect(lintUnknownFields(root).map((f) => f.params)).toEqual([{ field: 'No' }]);
  });
});
