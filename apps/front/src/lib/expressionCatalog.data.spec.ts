import type { ReportMetaDto } from '@rdlc-designer/contracts';
import { createTranslator } from '@rdlc-designer/i18n';
import { describe, expect, it } from 'vitest';
import {
  completionSuggestions,
  expressionCompletions,
  RDL_BUILTINS,
  VB_KEYWORDS,
} from './expressionCatalog';

const en = createTranslator('en').t;

const meta: ReportMetaDto = {
  code: {
    text: '',
    functions: [
      { name: 'BlankZero', parameters: ['v', 'w'] },
      { name: 'NoArgs', parameters: [] },
    ],
  },
  fields: [{ name: 'Amount', dataType: 'Decimal' }],
  parameters: [{ name: 'Company' }],
};

const suggestion = (label: string) =>
  completionSuggestions(meta, en).find((entry) => entry.label === label);

describe('catálogo del lenguaje', () => {
  // Listas de datos: la instantánea hace visible en revisión qué se ofrece.
  it('funciones RDL y palabras clave de VB', () => {
    expect(RDL_BUILTINS).toMatchSnapshot();
    expect(VB_KEYWORDS).toMatchSnapshot();
  });

  it('un campo se sugiere con su inserción, tipo, detalle y orden', () => {
    expect(suggestion('Amount')).toStrictEqual({
      label: 'Amount',
      insertText: 'Fields!Amount.Value',
      kind: 'field',
      detail: 'Decimal',
      snippet: false,
      sortText: '0-amount',
    });
  });

  it('una función de Code enseña su firma y deja el cursor dentro', () => {
    const blank = suggestion('BlankZero')!;
    expect(blank).toMatchObject({
      kind: 'code',
      snippet: true,
      insertText: 'Code.BlankZero($0)',
      sortText: '2-blankzero',
    });
    expect(blank.labelDetail).toBe(`(${blank.detail})`);
  });

  it('una función estándar va la última', () => {
    expect(suggestion('IIf')).toStrictEqual({
      label: 'IIf',
      insertText: 'IIf($0)',
      kind: 'builtin',
      detail: en('lib.expression.builtinDetail'),
      snippet: true,
      sortText: '5-iif',
    });
  });

  it('sin detalle no añade las claves', () => {
    const bare = expressionCompletions(meta, en).filter((entry) => !entry.detail);
    expect(bare.length).toBeGreaterThan(0);
    for (const entry of bare) expect(entry).not.toHaveProperty('detail');
    for (const entry of completionSuggestions(meta, en)) {
      if (entry.kind !== 'code') expect(entry).not.toHaveProperty('labelDetail');
      if (!bare.some((candidate) => candidate.label === entry.label)) continue;
      expect(entry).not.toHaveProperty('detail');
    }
  });

  it('solo quita el `=` inicial de la expresión', () => {
    for (const entry of expressionCompletions(meta, en)) {
      expect(entry.insertText.startsWith('=')).toBe(false);
    }
  });

  it('cada grupo tiene su posición', () => {
    const orders = new Map(
      completionSuggestions(meta, en).map((entry) => [entry.kind, entry.sortText.split('-')[0]]),
    );
    expect(Object.fromEntries(orders)).toEqual({
      field: '0',
      parameter: '1',
      code: '2',
      global: '3',
      user: '4',
      builtin: '5',
    });
  });
});
