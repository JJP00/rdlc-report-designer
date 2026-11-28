import type { ItemDto, ScopeRef } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { describe, expect, it, vi } from 'vitest';
import { makeProjection } from '@/lib/bench';
import { paperLayout } from './bands';
import { hitAtEvent, round4, sameScope, scrollToItem } from './canvasHit';
import { PX_PER_CM, RULER_PX } from './geometry';

const cm = (value: number) => ({ value, unit: 'cm' as const });

const textbox = (id: string, left: number, top: number): ItemDto => ({
  kind: 'textbox',
  id,
  left: cm(left),
  top: cm(top),
  width: cm(2),
  height: cm(1),
  paragraphs: [],
});

/** Márgenes de 2 cm; encabezado de 3, cuerpo de 10 y pie de 1, de 17 de ancho. */
function layoutFixture() {
  const base = makeProjection(0);
  const region = (height: number, items: ItemDto[]) => ({
    width: cm(17),
    height: cm(height),
    items,
  });
  return paperLayout({
    ...base,
    page: {
      ...base.page,
      margins: { top: cm(2), bottom: cm(2), left: cm(2), right: cm(2) },
      header: region(3, [textbox('inHeader', 1, 1)]),
      body: region(10, [textbox('inBody', 4, 2)]),
      footer: region(1, [textbox('inFooter', 0, 0)]),
    },
  });
}

/** Stage con el contenedor en (100, 50) y desplazado `offset` px. */
function stage(offset = { x: 0, y: 0 }): Konva.Stage {
  return {
    container: () => ({ getBoundingClientRect: () => ({ left: 100, top: 50 }) }),
    x: () => offset.x,
    y: () => offset.y,
  } as unknown as Konva.Stage;
}

/** Evento sobre el punto (cm) del papel con el zoom y el desplazamiento dados. */
const eventAt = (x: number, y: number, zoom = 1, offset = { x: 0, y: 0 }) => ({
  clientX: 100 + offset.x + x * PX_PER_CM * zoom,
  clientY: 50 + offset.y + y * PX_PER_CM * zoom,
});

describe('hitAtEvent', () => {
  const layout = layoutFixture();

  it.each<[string, number, number, ScopeRef['kind'], string]>([
    ['encabezado', 3.5, 3.5, 'pageHeader', 'inHeader'],
    ['cuerpo', 6.5, 7.5, 'body', 'inBody'],
    ['pie', 2.5, 27.2, 'pageFooter', 'inFooter'],
  ])('en el %s devuelve su scope y su item', (_, x, y, scope, id) => {
    const hit = hitAtEvent(stage(), 1, layout, eventAt(x, y));
    expect(hit?.scope).toEqual({ kind: scope });
    expect(hit?.item?.id).toBe(id);
  });

  it('descuenta zoom y desplazamiento del stage', () => {
    const offset = { x: -40, y: 25 };
    const hit = hitAtEvent(stage(offset), 2, layout, eventAt(6.5, 7.5, 2, offset));
    expect(hit?.item?.id).toBe('inBody');
    expect(hit?.point.x).toBeCloseTo(4.5);
    expect(hit?.point.y).toBeCloseTo(2.5);
  });

  it.each([
    ['por la izquierda', -0.1, 5],
    ['por arriba', 5, -0.1],
    ['por la derecha', 21.1, 5],
    ['por abajo', 5, 29.8],
  ])('fuera del papel (%s) no hay hit', (_, x, y) => {
    expect(hitAtEvent(stage(), 1, layout, eventAt(x, y))).toBeUndefined();
  });

  it('en el borde del papel sí hay hit', () => {
    expect(hitAtEvent(stage(), 1, layout, eventAt(0, 0))).toBeDefined();
    expect(hitAtEvent(stage(), 1, layout, eventAt(20.99, 29.69))).toBeDefined();
  });

  it('acota el punto a la caja de la banda', () => {
    // En el margen: cae en el cuerpo, pegado a su borde.
    const before = hitAtEvent(stage(), 1, layout, eventAt(0.5, 20));
    expect(before?.point).toEqual({ x: 0, y: 10 });
    const after = hitAtEvent(stage(), 1, layout, eventAt(20.5, 20));
    expect(after?.point.x).toBe(17);
  });

  it('sin banda de cuerpo no hay hit', () => {
    expect(hitAtEvent(stage(), 1, { ...layout, bands: [] }, eventAt(3, 3))).toBeUndefined();
  });
});

describe('scrollToItem', () => {
  const { bands } = layoutFixture();
  const run = (id: string, zoom: number) => {
    const scrollTo = vi.fn();
    scrollToItem({ scrollTo } as unknown as HTMLDivElement, bands, id, zoom);
    return scrollTo;
  };

  it('deja el item a 120 px del borde del hueco', () => {
    const scrollTo = run('inBody', 2);
    expect(scrollTo).toHaveBeenCalledOnce();
    const [{ left, top, behavior }] = scrollTo.mock.calls[0]! as [ScrollToOptions];
    // Banda del cuerpo en (2, 5) cm; el item, en (4, 2) dentro de ella.
    expect(left).toBeCloseTo(RULER_PX + 6 * PX_PER_CM * 2 - 120);
    expect(top).toBeCloseTo(RULER_PX + 7 * PX_PER_CM * 2 - 120);
    expect(behavior).toBe('smooth');
  });

  it('no pide scroll negativo', () => {
    expect(run('inHeader', 0.1)).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'smooth' });
  });

  it('con un item que no existe no hace nada', () => {
    expect(run('missing', 1)).not.toHaveBeenCalled();
  });
});

describe('round4', () => {
  it('redondea a cuatro decimales', () => {
    expect(round4(1.234549)).toBe(1.2345);
    expect(round4(1.23456)).toBe(1.2346);
  });
});

describe('sameScope', () => {
  const cell: ScopeRef = { kind: 'tablixCell', id: 't', row: 1, col: 2 };

  it.each<[ScopeRef, ScopeRef, boolean]>([
    [{ kind: 'body' }, { kind: 'body' }, true],
    [{ kind: 'body' }, { kind: 'pageHeader' }, false],
    [{ kind: 'rectangle', id: 'a' }, { kind: 'rectangle', id: 'a' }, true],
    [{ kind: 'rectangle', id: 'a' }, { kind: 'rectangle', id: 'b' }, false],
    [{ kind: 'rectangle', id: 't' }, cell, false],
    [cell, { ...cell }, true],
    [cell, { ...cell, id: 'u' }, false],
    [cell, { ...cell, row: 0 }, false],
    [cell, { ...cell, col: 0 }, false],
  ])('%o y %o → %s', (a, b, expected) => {
    expect(sameScope(a, b)).toBe(expected);
  });
});
