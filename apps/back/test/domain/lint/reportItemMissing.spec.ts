import { describe, expect, it } from 'vitest';
import { lintReportItemMissing } from '../../../src/domain/lint/rules/reportItemMissing.js';
import { reportRoot, textbox } from './support.js';

/**
 * Regla `reportItemMissing`: `ReportItems!X` sin ningún item de informe `X`.
 */

describe('lintReportItemMissing', () => {
  it('no reporta una referencia a un textbox existente (sin distinguir mayúsculas)', () => {
    const root = reportRoot({
      items: textbox('Label1', 'Hola') + textbox('T1', '=ReportItems!label1.Value'),
    });
    expect(lintReportItemMissing(root)).toEqual([]);
  });

  it('reporta un item inexistente como error con params {name}', () => {
    const root = reportRoot({
      items: textbox('T1', '=ReportItems!Nope.Value'),
    });
    expect(lintReportItemMissing(root)).toEqual([
      {
        rule: 'reportItemMissing',
        severity: 'error',
        itemId: 'T1',
        location: 'Value',
        params: { name: 'Nope' },
      },
    ]);
  });

  it('busca también en las cabeceras', () => {
    const root = reportRoot({
      items: textbox('Body1', 'x'),
      header: textbox('H1', '=ReportItems!Body1.Value &amp; ReportItems!Gone.Value'),
    });
    expect(lintReportItemMissing(root).map((f) => f.params)).toEqual([{ name: 'Gone' }]);
  });

  it('reporta cada nombre una sola vez por expresión, sin distinguir mayúsculas', () => {
    const root = reportRoot({
      items: textbox(
        'T1',
        '=ReportItems!Nope.Value &amp; ReportItems!NOPE.Value &amp; ReportItems!Other.Value',
      ),
    });
    expect(lintReportItemMissing(root).map((f) => f.params)).toEqual([
      { name: 'Nope' },
      { name: 'Other' },
    ]);
  });

  it('no confunde Fields! con un item de informe', () => {
    const root = reportRoot({ items: textbox('T1', '=Fields!NoExisteComoItem.Value') });
    expect(lintReportItemMissing(root)).toEqual([]);
  });

  it('un campo del DataSet no cuenta como item de informe', () => {
    const root = reportRoot({
      dataSets:
        '<DataSet Name="D"><Fields><Field Name="Total"><Value>=ReportItems!Total.Value</Value></Field></Fields></DataSet>',
    });
    // Fuera de un item de informe el hallazgo no lleva `itemId`.
    expect(lintReportItemMissing(root)).toStrictEqual([
      {
        rule: 'reportItemMissing',
        severity: 'error',
        location: 'Value',
        params: { name: 'Total' },
      },
    ]);
  });

  // El índice del documento compara en minúsculas: `ß` y `SS` son nombres distintos.
  it('no funde dos nombres que el índice del documento distingue', () => {
    const root = reportRoot({
      items: textbox('T1', '=ReportItems!"Maß".Value &amp; ReportItems!"MASS".Value'),
    });
    expect(lintReportItemMissing(root).map((f) => f.params)).toEqual([
      { name: 'Maß' },
      { name: 'MASS' },
    ]);
  });
});
