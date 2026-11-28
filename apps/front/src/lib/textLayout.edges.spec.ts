import type { StyleDto, TextboxDto } from '@rdlc-designer/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { layoutTextbox, type TextLayoutContext } from './textLayout';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = { width: 200, height: 100 };

const textbox = (paragraphs: TextboxDto['paragraphs']): TextboxDto => ({
  kind: 'textbox',
  id: 't',
  top: cm(0),
  left: cm(0),
  width: cm(1),
  height: cm(1),
  paragraphs,
});

/** Cada carácter mide 10 px y el tamaño en px es el valor declarado. */
function context() {
  const measure = vi.fn((text: string, _font: string) => text.length * 10);
  const ctx: TextLayoutContext = { toPx: (length) => length.value, measure };
  return { ctx, measure };
}

const layout = (style?: StyleDto, itemStyle?: StyleDto) => {
  const { ctx, measure } = context();
  const result = layoutTextbox(
    textbox([{ runs: [{ value: 'ab', ...(style ? { style } : {}) }] }]),
    box,
    itemStyle,
    ctx,
  );
  return { run: result.runs[0]!, font: measure.mock.calls[0]![1], result };
};

describe('fuente de cada run', () => {
  it('sin estilo usa los valores por defecto', () => {
    const { run, font } = layout();
    expect(run).toStrictEqual({
      paragraph: 0,
      text: 'ab',
      x: 0,
      y: 0,
      fontSize: 12,
      fontFamily: 'Segoe UI',
      fontStyle: '',
      fill: '#111827',
    });
    expect(font).toBe('12px Segoe UI');
  });

  it.each<[StyleDto, string, string]>([
    [{ fontWeight: 'Bold' }, 'bold', 'bold 12px Segoe UI'],
    [{ fontStyle: 'Italic' }, 'italic', 'italic 12px Segoe UI'],
    [{ fontWeight: 'Bold', fontStyle: 'Italic' }, 'bold italic', 'italic bold 12px Segoe UI'],
    [{ fontWeight: 'Normal', fontStyle: 'Normal' }, '', '12px Segoe UI'],
    [{ fontFamily: 'Arial', fontSize: { value: 20, unit: 'pt' } }, '', '20px Arial'],
  ])('%o se pinta «%s» y se mide como «%s»', (style, fontStyle, font) => {
    const result = layout(style);
    expect(result.run.fontStyle).toBe(fontStyle);
    expect(result.font).toBe(font);
  });

  it.each([
    ['#ff0000', '#ff0000'],
    ['=Fields!C.Value', '#111827'],
    ['x=', 'x='],
  ])('el color «%s» se pinta «%s»', (color, fill) => {
    expect(layout({ color }).run.fill).toBe(fill);
  });

  it('el subrayado va en minúsculas', () => {
    expect(layout({ textDecoration: 'Underline' }).run.textDecoration).toBe('underline');
    expect(layout().run).not.toHaveProperty('textDecoration');
  });

  it('un valor `undefined` del nivel inferior no pisa al superior', () => {
    expect(layout({ color: undefined }, { color: '#00ff00' }).run.fill).toBe('#00ff00');
  });
});

describe('alineación vertical', () => {
  it.each<[StyleDto['verticalAlign'] | undefined, number]>([
    [undefined, 0],
    ['Top', 0],
    ['Middle', (100 - 14.4) / 2],
    ['Bottom', 100 - 14.4],
  ])('%s desplaza %d', (verticalAlign, y) => {
    expect(layout(undefined, verticalAlign ? { verticalAlign } : {}).run.y).toBeCloseTo(y);
  });

  it('varias líneas se apilan con su alto', () => {
    const { ctx } = context();
    const result = layoutTextbox(
      textbox([{ runs: [{ value: 'a' }] }, { runs: [{ value: 'b' }] }]),
      box,
      { verticalAlign: 'Bottom' },
      ctx,
    );
    expect(result.height).toBeCloseTo(28.8);
    expect(result.runs.map((run) => Math.round(run.y * 10) / 10)).toEqual([71.2, 85.6]);
  });
});

describe('medidor del navegador', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** El canvas compartido se cachea en el módulo: cada caso lo recarga. */
  const measurer = async () => {
    vi.resetModules();
    return (await import('./textLayout')).browserTextMeasurer();
  };

  it('mide con un único canvas compartido', async () => {
    const context2d = { font: '', measureText: vi.fn((text: string) => ({ width: text.length })) };
    const getContext = vi.fn(() => context2d);
    const createElement = vi.fn(() => ({ getContext }));
    vi.stubGlobal('document', { createElement });
    const measure = await measurer();

    expect(measure('abc', '12px Arial')).toBe(3);
    expect(measure('ab', '20px Arial')).toBe(2);
    expect(context2d.font).toBe('20px Arial');
    expect(createElement).toHaveBeenCalledExactlyOnceWith('canvas');
    expect(getContext).toHaveBeenCalledWith('2d');
  });

  it.each([
    ['sin documento', undefined],
    ['sin contexto 2D', { createElement: () => ({ getContext: () => null }) }],
  ])('%s estima 6 px por carácter', async (_, document) => {
    vi.stubGlobal('document', document);
    expect((await measurer())('abc', '12px Arial')).toBe(18);
  });
});
