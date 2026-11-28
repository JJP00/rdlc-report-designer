import type { ItemDto, RegionDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { makeProjection } from '@/lib/bench';
import { bandAt, hasContent, paperLayout } from './bands';
import { PX_PER_CM, clamp, toPx } from './geometry';

const cm = (value: number) => ({ value, unit: 'cm' as const });

const region = (height: number, extra: Partial<RegionDto> = {}): RegionDto => ({
  width: cm(17),
  height: cm(height),
  items: [],
  ...extra,
});

/** A4 con márgenes de 2 cm, encabezado de 3, cuerpo de 10 y pie de 1. */
function projection(overrides: { header?: RegionDto; footer?: RegionDto } = {}) {
  const base = makeProjection(0);
  return {
    ...base,
    page: {
      ...base.page,
      margins: { top: cm(2), bottom: cm(2), left: cm(2), right: cm(2) },
      header: overrides.header ?? region(3),
      body: region(10, { width: cm(18) }),
      footer: overrides.footer ?? region(1),
    },
  };
}

const inCm = (px: number) => px / PX_PER_CM;
const band = (layout: ReturnType<typeof paperLayout>, key: string) =>
  layout.bands.find((candidate) => candidate.key === key)!;

describe('geometría', () => {
  it.each([
    [{ value: 2.54, unit: 'cm' as const }, 96],
    [{ value: 25.4, unit: 'mm' as const }, 96],
    [{ value: 1, unit: 'in' as const }, 96],
    [{ value: 72, unit: 'pt' as const }, 96],
  ])('%o son %d px', (length, px) => {
    expect(toPx(length)).toBeCloseTo(px);
  });

  it('`clamp` acota y, con un máximo menor que el mínimo, manda el mínimo', () => {
    expect(clamp(-1, 0, 5)).toBe(0);
    expect(clamp(9, 0, 5)).toBe(5);
    expect(clamp(3, 0, 5)).toBe(3);
    expect(clamp(3, 4, 2)).toBe(4);
  });
});

describe('paperLayout', () => {
  it('mide el papel y los márgenes', () => {
    const layout = paperLayout(projection());
    expect(inCm(layout.sheetWidth)).toBeCloseTo(21);
    expect(inCm(layout.sheetHeight)).toBeCloseTo(29.7);
    for (const margin of ['marginLeft', 'marginTop', 'marginRight', 'marginBottom'] as const) {
      expect(inCm(layout[margin])).toBeCloseTo(2);
    }
  });

  it('el ancho del informe es el de la banda más ancha', () => {
    expect(inCm(paperLayout(projection()).reportWidth)).toBeCloseTo(18);
    const wideHeader = projection({ header: region(3, { width: cm(19) }) });
    expect(inCm(paperLayout(wideHeader).reportWidth)).toBeCloseTo(19);
    const wideFooter = projection({ footer: region(1, { width: cm(20) }) });
    expect(inCm(paperLayout(wideFooter).reportWidth)).toBeCloseTo(20);
  });

  it('apila encabezado y cuerpo y pega el pie al margen inferior', () => {
    const layout = paperLayout(projection());
    expect(layout.bands.map((entry) => entry.key)).toEqual(['header', 'body', 'footer']);
    expect(inCm(band(layout, 'header').y)).toBeCloseTo(2);
    expect(inCm(band(layout, 'body').y)).toBeCloseTo(5);
    expect(inCm(band(layout, 'footer').y)).toBeCloseTo(29.7 - 2 - 1);
    for (const entry of layout.bands) expect(inCm(entry.x)).toBeCloseTo(2);
  });

  it('el pie nunca se monta sobre el inicio del cuerpo', () => {
    const layout = paperLayout(projection({ footer: region(40) }));
    expect(band(layout, 'footer').y).toBe(band(layout, 'body').y);
  });

  it('oculta encabezado y pie ausentes o sin contenido; el cuerpo siempre se ve', () => {
    const absent = paperLayout(
      projection({
        header: region(3, { present: false }),
        footer: region(1, { present: false }),
      }),
    );
    expect(absent.bands.map((entry) => entry.visible)).toEqual([false, true, false]);

    const empty = paperLayout(projection({ header: region(0), footer: region(0) }));
    expect(empty.bands.map((entry) => entry.visible)).toEqual([false, true, false]);

    expect(paperLayout(projection()).bands.every((entry) => entry.visible)).toBe(true);
  });

  it('una banda tiene contenido por altura o por items', () => {
    expect(hasContent(region(0))).toBe(false);
    expect(hasContent(region(0.1))).toBe(true);
    expect(hasContent(region(0, { items: [{ id: 'a' } as ItemDto] }))).toBe(true);
  });
});

describe('bandAt', () => {
  const layout = paperLayout(projection());
  const at = (x: number, y: number) => bandAt(layout, x * PX_PER_CM, y * PX_PER_CM)?.key;

  it('devuelve la banda que cubre el punto', () => {
    expect(at(3, 3)).toBe('header');
    expect(at(3, 8)).toBe('body');
    expect(at(3, 27)).toBe('footer');
  });

  it('incluye sus bordes', () => {
    const footer = band(layout, 'footer');
    const bottom = footer.y + toPx(footer.region.height);
    expect(bandAt(layout, footer.x, footer.y)?.key).toBe('footer');
    expect(bandAt(layout, footer.x + layout.reportWidth, bottom)?.key).toBe('footer');
  });

  it('en la frontera gana la banda de más abajo', () => {
    expect(bandAt(layout, 3 * PX_PER_CM, band(layout, 'body').y)?.key).toBe('body');
  });

  it.each([
    ['a la izquierda', 1, 27],
    ['a la derecha', 20.5, 3],
    ['por encima', 3, 1],
    ['por debajo', 3, 29],
    ['entre bandas', 3, 20],
  ])('fuera de todas (%s) cae en el cuerpo', (_, x, y) => {
    expect(at(x, y)).toBe('body');
  });

  it('una banda oculta no gana aunque cubra el punto', () => {
    const hidden = paperLayout(projection({ header: region(3, { present: false }) }));
    expect(bandAt(hidden, 3 * PX_PER_CM, 3 * PX_PER_CM)?.key).toBe('body');
  });
});
