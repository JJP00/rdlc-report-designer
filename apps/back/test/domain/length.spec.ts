import { describe, expect, it } from 'vitest';
import { formatLength, fromCm, parseLength, toCm } from '../../src/domain/document/style/Length.js';

/** Longitudes RDL: lectura del XML, escritura canónica y conversión desde/hacia cm. */

describe('parseLength', () => {
  it.each([
    ['2.1cm', 2.1, 'cm'],
    ['10pt', 10, 'pt'],
    ['5mm', 5, 'mm'],
    ['1.5in', 1.5, 'in'],
    ['-0.5cm', -0.5, 'cm'],
    [' 3cm\n', 3, 'cm'],
    // Sin unidad se asume cm.
    ['3', 3, 'cm'],
  ])('%j', (raw, value, unit) => {
    expect(parseLength(raw)).toEqual({ value, unit });
  });

  it.each([
    undefined,
    '',
    'cm',
    '3px',
    '3 cm',
    '1,5cm',
    '1e3cm',
    '=Fields!W.Value',
    // Fuera del rango numérico: no es una longitud.
    `${'9'.repeat(400)}cm`,
  ])('%j no es una longitud', (raw) => {
    expect(parseLength(raw)).toBeUndefined();
  });
});

describe('formatLength', () => {
  it.each([
    [2.1000000000000001, '2.1cm'],
    [0.1 + 0.2, '0.3cm'],
    [1 / 3, '0.333333cm'],
    [5, '5cm'],
  ])('%d se escribe sin ruido decimal', (value, expected) => {
    expect(formatLength({ value, unit: 'cm' })).toBe(expected);
  });
});

describe('conversión cm', () => {
  it.each([
    ['cm', 2.54, 2.54],
    ['mm', 25.4, 2.54],
    ['in', 1, 2.54],
    ['pt', 72, 2.54],
  ] as const)('%s: toCm y fromCm son inversas', (unit, value, cm) => {
    expect(toCm({ value, unit })).toBeCloseTo(cm, 9);
    expect(fromCm(cm, unit)).toEqual({ value, unit });
  });

  it('fromCm usa cm por defecto y redondea como formatLength', () => {
    expect(fromCm(1 / 3)).toEqual({ value: 0.333333, unit: 'cm' });
  });
});
