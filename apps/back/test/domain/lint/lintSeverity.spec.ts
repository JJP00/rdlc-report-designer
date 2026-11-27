import { describe, expect, it, vi } from 'vitest';
import type { LintFinding, LintSeverity } from '../../../src/domain/lint/types.js';
import { lintDocument } from '../../../src/domain/lint/lintDocument.js';
import { reportRoot, textbox } from './support.js';

/**
 * Orden por gravedad de `lintDocument`. Las reglas actuales solo emiten `error`,
 * así que aquí se sustituyen por dobles que devuelven hallazgos de las tres
 * gravedades.
 */

const found = vi.hoisted(() => {
  const finding = (severity: string, itemId: string) => ({
    rule: 'unknownField',
    severity: severity as 'error',
    itemId,
    location: 'Value',
    params: {},
  });
  return {
    first: [finding('hint', 'A'), finding('error', 'D')],
    second: [finding('warning', 'C'), finding('hint', 'D')],
    third: [finding('error', 'B'), finding('warning', 'A')],
  };
});

vi.mock('../../../src/domain/lint/rules/unbalancedBrackets.js', () => ({
  lintUnbalancedBrackets: (): LintFinding[] => [...found.first],
}));
vi.mock('../../../src/domain/lint/rules/unknownField.js', () => ({
  lintUnknownFields: (): LintFinding[] => [...found.second],
}));
vi.mock('../../../src/domain/lint/rules/reportItemMissing.js', () => ({
  lintReportItemMissing: (): LintFinding[] => [...found.third],
}));

describe('lintDocument · gravedad', () => {
  it('ordena error, warning y hint; dentro de cada gravedad, en orden de documento', () => {
    const root = reportRoot({
      items: ['A', 'B', 'C', 'D'].map((name) => textbox(name, 'x')).join(''),
    });

    const result: [LintSeverity, string | undefined][] = lintDocument(root).map((f) => [
      f.severity,
      f.itemId,
    ]);

    expect(result).toEqual([
      ['error', 'B'],
      ['error', 'D'],
      ['warning', 'A'],
      ['warning', 'C'],
      ['hint', 'A'],
      ['hint', 'D'],
    ]);
  });
});
