import type { ParagraphDto, StyleDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import {
  addParagraph,
  addRun,
  duplicateParagraph,
  duplicateRun,
  insertionPointAt,
  isExpressionRun,
  isSimpleText,
  markerRunAt,
  markerSpanAt,
  markerSpans,
  moveParagraph,
  moveRun,
  paragraphIndexAt,
  paragraphsToText,
  protectMarkers,
  removeRun,
  setParagraphStyle,
  setRunStyle,
  splitMarkers,
  textToParagraphs,
  toggleRunKind,
  updateRun,
} from './textEditor';

/** Dos párrafos de dos runs, todos con estilo: lo que cambie se nota. */
const document_ = (): ParagraphDto[] => [
  {
    runs: [
      { value: 'a', style: { color: '#000001' } },
      { value: 'b', style: { color: '#000002' } },
    ],
    style: { textAlign: 'Left' },
  },
  {
    runs: [
      { value: 'c', style: { color: '#000003' } },
      { value: 'd', style: { color: '#000004' } },
    ],
    style: { textAlign: 'Right' },
  },
];
const values = (paragraphs: ParagraphDto[]) =>
  paragraphs.map((paragraph) => paragraph.runs.map((run) => run.value).join(''));

describe('clasificación', () => {
  it.each<[ParagraphDto[], boolean]>([
    [[], true],
    [[{ runs: [] }], true],
    [[{ runs: [{ value: 'a' }] }], true],
    [[{ runs: [{ value: 'a' }, { value: 'b' }] }], false],
    [[{ runs: [{ value: 'a' }] }, { runs: [{ value: 'b' }] }], false],
  ])('%j es simple: %s', (paragraphs, simple) => {
    expect(isSimpleText(paragraphs)).toBe(simple);
  });

  it.each([
    ['=1', true],
    ['  =1', true],
    ['a =', false],
    ['a=  ', false],
  ])('«%s» es expresión: %s', (value, expected) => {
    expect(isExpressionRun({ value })).toBe(expected);
  });
});

describe('cada operación toca solo lo suyo', () => {
  it.each<[string, (paragraphs: ParagraphDto[]) => ParagraphDto[], string[]]>([
    ['updateRun', (p) => updateRun(p, 1, 0, { value: 'X' }), ['ab', 'Xd']],
    ['toggleRunKind', (p) => toggleRunKind(p, 1, 1), ['ab', 'c=d']],
    ['addRun', (p) => addRun(p, 1, 'expression'), ['ab', 'cd=']],
    ['duplicateRun', (p) => duplicateRun(p, 1, 0), ['ab', 'ccd']],
    ['removeRun', (p) => removeRun(p, 1, 0), ['ab', 'd']],
    ['moveRun', (p) => moveRun(p, 1, 0, 1), ['ab', 'dc']],
    ['moveParagraph', (p) => moveParagraph(p, 1, -1), ['cd', 'ab']],
    ['duplicateParagraph', (p) => duplicateParagraph(p, 0), ['ab', 'ab', 'cd']],
  ])('%s', (_, operation, expected) => {
    const original = document_();
    expect(values(operation(original))).toEqual(expected);
    expect(original).toEqual(document_());
  });

  it('setRunStyle fusiona en un solo run', () => {
    const next = setRunStyle(document_(), 1, 0, { fontWeight: 'Bold' });
    expect(next[0]).toEqual(document_()[0]);
    expect(next[1]!.runs[0]!.style).toEqual({ color: '#000003', fontWeight: 'Bold' });
    expect(next[1]!.runs[1]).toEqual(document_()[1]!.runs[1]);
  });

  it('setParagraphStyle fusiona en un solo párrafo', () => {
    const next = setParagraphStyle(document_(), 1, { textAlign: 'Center' });
    expect(next.map((paragraph) => paragraph.style)).toEqual([
      { textAlign: 'Left' },
      { textAlign: 'Center' },
    ]);
  });

  it.each<[Record<string, unknown>, StyleDto | undefined]>([
    [{ color: null }, undefined],
    [{ color: '' }, undefined],
    [{ color: undefined }, { color: '#000001' }],
  ])('parche %j sobre el estilo', (patch, expected) => {
    const next = setRunStyle(document_(), 0, 0, patch);
    expect(next[0]!.runs[0]!.style).toStrictEqual(expected);
  });

  it('las copias no comparten estilos', () => {
    const original = document_();
    const run = duplicateRun(original, 0, 0)[0]!.runs[1]!;
    expect(run.style).toEqual(original[0]!.runs[0]!.style);
    expect(run.style).not.toBe(original[0]!.runs[0]!.style);

    const paragraph = duplicateParagraph(original, 0)[1]!;
    expect(paragraph).toEqual(original[0]);
    expect(paragraph.style).not.toBe(original[0]!.style);
    expect(paragraph.runs[0]!.style).not.toBe(original[0]!.runs[0]!.style);
  });

  it('el párrafo nuevo hereda del último run del último párrafo', () => {
    expect(addParagraph(document_())[2]).toStrictEqual({
      runs: [{ value: '', style: { color: '#000004' } }],
    });
    expect(addParagraph([])).toStrictEqual([{ runs: [{ value: '' }] }]);
    expect(addParagraph([{ runs: [] }])[1]).toStrictEqual({ runs: [{ value: '' }] });
  });
});

describe('fuera de rango devuelve la misma lista', () => {
  it.each<[string, (paragraphs: ParagraphDto[]) => ParagraphDto[]]>([
    ['setRunStyle sin párrafo', (p) => setRunStyle(p, 9, 0, { color: '#fff' })],
    ['setRunStyle sin run', (p) => setRunStyle(p, 0, 9, { color: '#fff' })],
    ['addRun', (p) => addRun(p, 9, 'text')],
    ['duplicateRun sin párrafo', (p) => duplicateRun(p, 9, 0)],
    ['duplicateRun sin run', (p) => duplicateRun(p, 0, 9)],
    ['removeRun', (p) => removeRun(p, 9, 0)],
    ['moveRun sin párrafo', (p) => moveRun(p, 9, 0, 1)],
    ['moveRun antes del primero', (p) => moveRun(p, 0, 0, -1)],
    ['moveRun tras el último', (p) => moveRun(p, 0, 1, 1)],
    ['toggleRunKind sin párrafo', (p) => toggleRunKind(p, 9, 0)],
    ['toggleRunKind sin run', (p) => toggleRunKind(p, 0, 9)],
    ['duplicateParagraph', (p) => duplicateParagraph(p, 9)],
    ['moveParagraph antes del primero', (p) => moveParagraph(p, 0, -1)],
    ['moveParagraph tras el último', (p) => moveParagraph(p, 1, 1)],
  ])('%s', (_, operation) => {
    const original = document_();
    expect(operation(original)).toBe(original);
  });

  it('mover a la primera posición sí se puede', () => {
    expect(values(moveParagraph(document_(), 1, -1))[0]).toBe('cd');
  });
});

describe('texto ↔ párrafos', () => {
  it('una etiqueta vacía no sustituye a la expresión', () => {
    expect(paragraphsToText([{ runs: [{ value: '=1', label: '' }] }])).toBe('⟨=1⟩');
  });

  it('el texto intacto conserva su run aunque no sea el primero', () => {
    const previous: ParagraphDto[] = [
      {
        runs: [
          { value: 'x', style: { color: '#000001' } },
          { value: '=1', style: { color: '#000002' } },
          { value: 'y', style: { color: '#000003' } },
        ],
      },
    ];
    const [{ runs }] = textToParagraphs('y⟨=1⟩x', previous) as [ParagraphDto];
    expect(runs.map((run) => run.style?.color)).toEqual(['#000003', '#000002', '#000001']);
    expect(runs[0]!.style).not.toBe(previous[0]!.runs[2]!.style);
    expect(runs[1]!.style).not.toBe(previous[0]!.runs[1]!.style);
  });

  it('el texto igual a una expresión no la consume', () => {
    const previous: ParagraphDto[] = [{ runs: [{ value: '=1', label: 'L' }] }];
    expect(textToParagraphs('=1', previous)[0]!.runs[0]).toStrictEqual({ value: '=1' });
  });

  it('un marcador no toma el formato de un texto con el mismo valor', () => {
    const previous: ParagraphDto[] = [{ runs: [{ value: 'abc', style: { color: '#000001' } }] }];
    expect(textToParagraphs('⟨abc⟩', previous)[0]!.runs[0]).toStrictEqual({ value: 'abc' });
  });

  it('un marcador distinto no consume otra expresión', () => {
    const previous: ParagraphDto[] = [{ runs: [{ value: '=1', style: { color: '#000001' } }] }];
    expect(textToParagraphs('⟨=2⟩', previous)[0]!.runs[0]).toStrictEqual({ value: '=2' });
  });

  it.each(['⟨ ⟩', 'a⟨⟩'])('un marcador vacío («%s») no crea run', (text) => {
    const runs = textToParagraphs(text, [])[0]!.runs;
    expect(runs).toEqual([{ value: text.startsWith('a') ? 'a' : '' }]);
  });

  it('un cierre sin apertura es texto', () => {
    expect(textToParagraphs('a⟩b⟨c', [])[0]!.runs).toEqual([{ value: 'a⟩b⟨c' }]);
  });
});

describe('marcadores', () => {
  it.each([
    ['', []],
    ['ab', [['ab', false]]],
    ['⟨X⟩', [['⟨X⟩', true]]],
    [
      'a⟨X⟩b',
      [
        ['a', false],
        ['⟨X⟩', true],
        ['b', false],
      ],
    ],
    ['⟨ ⟩', [['⟨ ⟩', false]]],
    ['a⟨X', [['a⟨X', false]]],
    [
      '⟩⟨X⟩',
      [
        ['⟩', false],
        ['⟨X⟩', true],
      ],
    ],
  ])('parte «%s»', (line, expected) => {
    expect(splitMarkers(line).map((segment) => [segment.text, segment.marker])).toEqual(expected);
  });

  it('da posiciones absolutas en varias líneas', () => {
    expect(markerSpans('a⟨X⟩\n⟨Y⟩b⟨ ⟩')).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 8 },
    ]);
    expect(markerSpans('')).toEqual([]);
  });

  it('solo cuenta el caret estrictamente dentro', () => {
    expect([0, 1, 2, 3, 4].map((caret) => markerSpanAt('a⟨X⟩', caret) !== null)).toEqual([
      false,
      false,
      true,
      true,
      false,
    ]);
  });

  it.each([
    // texto, caret, punto de inserción
    ['⟨X⟩', 0, 0],
    ['⟨X⟩', 1, 3],
    ['⟨X⟩', 2, 3],
    ['⟨X⟩', 3, 3],
    ['⟨⟩', 1, 2],
    ['abcd', 2, 2],
    ['uno\n⟨X⟩\ndos', 5, 7],
    ['⟨X⟩\ndos', 2, 3],
    ['uno\n⟨X⟩', 5, 7],
    ['uno\n⟨X⟩', 4, 4],
    ['⟨X⟩\n⟨Y⟩', 3, 3],
    ['a\n\nb', 2, 2],
  ])('en «%j» desde %i inserta en %i', (text, caret, point) => {
    expect(insertionPointAt(text, caret)).toBe(point);
  });

  it.each([
    ['abc\ndef', 0, 0],
    ['abc\ndef', 3, 0],
    ['abc\ndef', 4, 1],
    ['abc\ndef', 99, 1],
    ['\nx', -5, 0],
  ])('en %j el caret %i está en el párrafo %i', (text, caret, index) => {
    expect(paragraphIndexAt(text, caret)).toBe(index);
  });
});

describe('markerRunAt', () => {
  const paragraphs: ParagraphDto[] = [
    { runs: [{ value: 'título' }] },
    {
      runs: [
        { value: 'a ' },
        { value: 'b ' },
        { value: '=1' },
        { value: ' y ' },
        { value: '=2', label: 'Dos' },
      ],
    },
    { runs: [{ value: 'fin' }] },
  ];
  const text = paragraphsToText(paragraphs);
  const inside = (marker: string, from = text) => from.indexOf(marker) + 1;

  it.each([
    ['⟨=1⟩', 2],
    ['⟨Dos⟩', 4],
  ])('en %s encuentra el run %i del párrafo', (marker, run) => {
    const start = text.indexOf(marker);
    expect(markerRunAt(text, inside(marker), paragraphs)).toEqual({
      paragraph: 1,
      run,
      span: { start, end: start + marker.length },
    });
  });

  it('fuera de un marcador no hay run', () => {
    expect(markerRunAt(text, 1, paragraphs)).toBeNull();
  });

  describe('con el texto recién cambiado', () => {
    const edited: ParagraphDto[] = [{ runs: [{ value: '=1' }, { value: ' z ' }, { value: '=2' }] }];
    const at = (line: string, marker: string, runs = edited) =>
      markerRunAt(line, line.indexOf(marker) + 1, runs)?.run ?? null;

    it('cuenta los tramos como los parte textToParagraphs', () => {
      expect(at('⟨=1⟩ nuevo ⟨=2⟩', '⟨=2⟩')).toBe(2);
    });

    it('un `⟨ ⟩` vacío no cuenta como run', () => {
      expect(at('⟨=1⟩⟨ ⟩ otro ⟨=2⟩', '⟨=2⟩')).toBe(2);
    });

    it('sin run de expresión en esa posición no hay resultado', () => {
      expect(at('xx⟨=2⟩', '⟨=2⟩')).toBeNull();
    });

    it('más tramos que runs no encuentra nada', () => {
      expect(at('a⟨=1⟩b⟨=2⟩c⟨=3⟩', '⟨=3⟩')).toBeNull();
    });

    it('sin párrafo no encuentra nada', () => {
      expect(markerRunAt('⟨=1⟩', 1, [])).toBeNull();
    });

    it('mira solo la línea del cursor', () => {
      const two: ParagraphDto[] = [{ runs: [{ value: '=0' }] }, { runs: [{ value: '=1' }] }];
      expect(markerRunAt('⟨=0⟩\n⟨=1⟩\nresto', 6, two)).toMatchObject({ paragraph: 1, run: 0 });
    });
  });
});

describe('protectMarkers: casos límite', () => {
  /** `[a|b]`: aplica el cambio y devuelve texto, caret y si se corrigió. */
  const run = (prev: string, next: string, caret: number) => {
    const result = protectMarkers(prev, next, caret);
    return [result.text, result.caret, result.changed];
  };

  it.each<[string, string, string, number, [string, number, boolean]]>([
    ['sin cambios', 'a⟨X⟩', 'a⟨X⟩', 2, ['a⟨X⟩', 2, false]],
    ['escribir justo antes', 'a⟨X⟩', 'ab⟨X⟩', 2, ['ab⟨X⟩', 2, false]],
    ['escribir justo después', '⟨X⟩a', '⟨X⟩ba', 4, ['⟨X⟩ba', 4, false]],
    ['escribir dentro va detrás', '⟨XY⟩z', '⟨XqY⟩z', 3, ['⟨XY⟩qz', 5, true]],
    ['borrar la apertura lo quita', 'a⟨XY⟩b', 'aXY⟩b', 1, ['ab', 1, true]],
    ['borrar el cierre lo quita', 'a⟨XY⟩b', 'a⟨XYb', 4, ['ab', 1, true]],
    ['borrar de fuera hacia dentro', 'ab⟨XY⟩cd', 'aY⟩cd', 1, ['acd', 1, true]],
    ['borrar de dentro hacia fuera', 'ab⟨XY⟩cd', 'ab⟨Xd', 4, ['abd', 2, true]],
    ['borrarlo con sus vecinos', 'ab⟨X⟩cd', 'ad', 1, ['ad', 1, false]],
    ['borrar justo hasta su cierre', 'a⟨X⟩b', 'ab', 1, ['ab', 1, false]],
    ['reemplazar desde su inicio', '⟨X⟩b', 'z', 1, ['z', 1, false]],
    ['caret que no cuadra: sufijo común', 'ab⟨X⟩', 'zab⟨X⟩', 0, ['zab⟨X⟩', 0, false]],
    ['caret más allá del final', 'ab', 'abc', 99, ['abc', 99, false]],
    ['caret con sufijo mayor que el original', 'a', 'xya', 0, ['xya', 0, false]],
    ['repetidos: manda el caret', '⟨X⟩⟨X⟩', '⟨X⟩a⟨X⟩', 4, ['⟨X⟩a⟨X⟩', 4, false]],
    ['pegar al final de un repetido', 'aaaa', 'aaaaa', 2, ['aaaaa', 2, false]],
    ['soltar con caret ajeno dentro', '⟨XY⟩', '⟨XqY⟩', 0, ['⟨XY⟩q', 5, true]],
    ['borrar dos marcadores a medias', '⟨AB⟩-⟨CD⟩', '⟨AD⟩', 2, ['', 0, true]],
  ])('%s', (_, prev, next, caret, expected) => {
    expect(run(prev, next, caret)).toEqual(expected);
  });
});
