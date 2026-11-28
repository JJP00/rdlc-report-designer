import type { TablixDto } from '@rdlc-designer/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeProjection } from './bench';
import { createDeferredCommit } from './deferredColor';
import { insertSpecAt, NEW_ITEM_SIZES } from './insert';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const point = { x: 1.234567, y: 2.345678 };

describe('tamaño por defecto de cada item', () => {
  it.each([
    ['textbox', 5, 1],
    ['rectangle', 5, 1],
    ['line', 4, 0],
    ['image', 3, 2],
    ['tablix', 7.5, 1.2],
  ] as const)('%s: %d × %d cm', (kind, width, height) => {
    expect(NEW_ITEM_SIZES[kind]).toEqual({ width: cm(width), height: cm(height) });
    expect(
      insertSpecAt(kind, { scope: { kind: 'body' }, index: 0, point }, makeProjection(0)),
    ).toStrictEqual({
      kind,
      top: cm(2.3457),
      left: cm(1.2346),
      width: cm(width),
      height: cm(height),
      ...(kind === 'textbox' ? { text: '' } : {}),
    });
  });
});

describe('inserción en un hueco', () => {
  const table: TablixDto = {
    id: 'T',
    kind: 'tablix',
    top: cm(0),
    left: cm(0),
    width: cm(5),
    height: cm(1),
    body: { columns: [cm(5)], rows: [{ height: cm(1), cells: [{ content: null }] }] },
    rowHierarchy: [],
    columnHierarchy: [],
  };
  const base = makeProjection(1);
  const projection = {
    ...base,
    page: { ...base.page, body: { ...base.page.body, items: [...base.page.body.items, table] } },
  };

  it.each([
    ['una tabla que no existe', 'ghost', 0],
    ['un item que no es tabla', 'Textbox1', 0],
    ['una celda que no existe', 'T', 9],
  ])('en %s nace en el cursor', (_, id, col) => {
    const spec = insertSpecAt(
      'line',
      { scope: { kind: 'tablixCell', id, row: 0, col }, index: 0, point },
      projection,
    );
    expect(spec).toMatchObject({ top: cm(2.3457), width: cm(4) });
  });
});

describe('createDeferredCommit: temporizador', () => {
  const setup = () => {
    vi.useFakeTimers();
    const commit = vi.fn();
    return { commit, deferred: createDeferredCommit(100, commit) };
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('cada valor nuevo reinicia la espera', () => {
    const { commit, deferred } = setup();
    deferred.schedule('a');
    vi.advanceTimersByTime(99);
    deferred.schedule('b');
    vi.advanceTimersByTime(99);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(commit).toHaveBeenCalledExactlyOnceWith('b');
  });

  it.each(['flush', 'cancel'] as const)('`%s` no deja el temporizador suelto', (method) => {
    const { deferred } = setup();
    deferred.schedule('a');
    deferred[method]();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sin temporizador no intenta anularlo', () => {
    const { deferred } = setup();
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    deferred.cancel();
    deferred.schedule('a');
    expect(clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    deferred.flush();
    expect(clear).not.toHaveBeenCalled();
    clear.mockRestore();
  });
});
