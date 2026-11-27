import { describe, expect, it } from 'vitest';
import { lintDocument } from '../../../src/domain/lint/lintDocument.js';
import { loadCorpus } from '../../golden/fixtures.js';
import { TrueFormatXmlAdapter } from '../../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { bodySection, dataSet, rawReport, reportRoot, textbox } from './support.js';

/**
 * `lintDocument`: compone las reglas, ordena por orden de documento (hoy todas
 * emiten `error`) y no lanza sobre ningún fichero del corpus.
 */

const adapter = new TrueFormatXmlAdapter();

describe('lintDocument', () => {
  it('un informe limpio no produce hallazgos', () => {
    const root = reportRoot({
      dataSets: dataSet('DataSet_Result', ['No']),
      items: textbox('T1', '=Fields!No.Value'),
    });
    expect(lintDocument(root)).toEqual([]);
  });

  it('ordena por posición en el documento, no por el orden en que corren las reglas', () => {
    // Una regla distinta por textbox, colocadas al revés de como se ejecutan.
    const root = reportRoot({
      items:
        textbox('T1', '=ReportItems!Nope.Value') +
        textbox('T2', '=Fields!Gone.Value') +
        textbox('T3', '=(1'),
    });

    expect(lintDocument(root).map((f) => [f.itemId, f.rule])).toEqual([
      ['T1', 'reportItemMissing'],
      ['T2', 'unknownField'],
      ['T3', 'unbalancedBracket'],
    ]);
  });

  it('coloca el Code en su sitio y al final lo que no cuelga de ningún item', () => {
    // Orden del documento: item, Code y un campo calculado del DataSet.
    const root = rawReport(
      `${bodySection(textbox('T1', '=Fields!Gone.Value'))}<Code>Sub F(</Code>` +
        '<DataSets><DataSet Name="D"><Fields><Field Name="Calc"><Value>=(1</Value></Field></Fields></DataSet></DataSets>',
    );

    expect(lintDocument(root).map((f) => [f.itemId, f.location])).toEqual([
      ['T1', 'Value'],
      [undefined, 'Code'],
      [undefined, 'Value'],
    ]);
  });

  it('un Code que precede a los items sale antes que ellos', () => {
    const root = rawReport(`<Code>Sub F(</Code>${bodySection(textbox('T1', '=(1'))}`);

    expect(lintDocument(root).map((f) => f.location)).toEqual(['Code', 'Value']);
  });

  // «Code» es un nombre de item válido y a la vez la clave del bloque `<Code>`.
  const bad = (name: string) => textbox(name, '=(1');
  const order = (inner: string) =>
    lintDocument(rawReport(inner)).map((f) => f.itemId ?? 'bloque Code');

  it.each([
    [
      'en un informe sin bloque Code sale en su posición',
      bodySection(bad('T1') + bad('Code')),
      ['T1', 'Code'],
    ],
    [
      'delante del bloque Code conserva su posición de item',
      `${bodySection(bad('Code') + bad('T2'))}<Code></Code>`,
      ['Code', 'T2'],
    ],
    [
      'detrás del bloque Code no desplaza los hallazgos del bloque',
      `<Code>Sub F(</Code>${bodySection(bad('T1') + textbox('Code', 'x'))}`,
      ['bloque Code', 'T1'],
    ],
  ])('un item llamado «Code» %s', (_title, inner, expected) => {
    expect(order(inner)).toEqual(expected);
  });

  /*
   * Bug sin corregir: `documentPositions` (lint/lintDocument.ts) guarda items y
   * bloque `Code` bajo la misma clave. Con un item llamado «Code», los hallazgos
   * del bloque toman la posición del item y dejan de salir en orden de documento.
   * Quitar `.fails` al corregirlo; el test debe pasar entonces.
   */
  it.fails('bug: un item «Code» y el bloque Code salen en orden de documento', () => {
    const root = rawReport(
      `${bodySection(textbox('Code', '=Fields!Gone.Value'))}<Code>Sub F(</Code>`,
    );

    expect(lintDocument(root).map((f) => f.location)).toEqual(['Value', 'Code']);
  });

  it('un campo del DataSet homónimo de un item no adelanta sus hallazgos', () => {
    // En un RDLC los `DataSets` pueden ir antes y repetir nombres de items.
    const root = rawReport(
      '<DataSets><DataSet Name="D"><Fields><Field Name="T2"><DataField>T2</DataField></Field></Fields></DataSet></DataSets>' +
        bodySection(textbox('T1', '=Fields!Gone.Value') + textbox('T2', '=(1')),
    );

    expect(lintDocument(root).map((f) => f.itemId)).toEqual(['T1', 'T2']);
  });

  it('analiza un informe sin DataSets ni Code', () => {
    const root = rawReport(bodySection(textbox('T1', '=Fields!No.Value')));

    expect(lintDocument(root)).toEqual([
      {
        rule: 'unknownField',
        severity: 'error',
        itemId: 'T1',
        location: 'Value',
        params: { field: 'No' },
      },
    ]);
  });

  it('pasa el paréntesis desemparejado del cuerpo y del Code como unbalancedBracket', () => {
    const root = reportRoot({
      items: textbox('T1', '=Round((1 + 2'),
      code: 'Public Function F(',
    });
    const brackets = lintDocument(root).filter((f) => f.rule === 'unbalancedBracket');
    expect(brackets).toEqual([
      {
        rule: 'unbalancedBracket',
        severity: 'error',
        itemId: 'T1',
        location: 'Value',
        params: { char: '(', index: 6 },
      },
      {
        rule: 'unbalancedBracket',
        severity: 'error',
        itemId: 'T1',
        location: 'Value',
        params: { char: '(', index: 7 },
      },
      {
        rule: 'unbalancedBracket',
        severity: 'error',
        location: 'Code',
        params: { char: '(', index: 17 },
      },
    ]);
  });

  it('no lanza sobre ningún fichero del corpus y no muta el documento', () => {
    for (const file of loadCorpus()) {
      const doc = adapter.parse(file.xml);
      const before = adapter.serialize(doc);
      expect(() => lintDocument(doc.root), file.name).not.toThrow();
      expect(adapter.serialize(doc), file.name).toBe(before);
    }
  });
});
