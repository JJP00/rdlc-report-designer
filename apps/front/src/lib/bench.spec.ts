import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeProjection, summarize } from './bench';

describe('makeProjection', () => {
  it('genera N textboxes con nombres consecutivos', () => {
    const { items } = makeProjection(5).page.body;
    expect(items.map((item) => item.id)).toEqual([
      'Textbox1',
      'Textbox2',
      'Textbox3',
      'Textbox4',
      'Textbox5',
    ]);
  });

  it('los coloca en una rejilla casi cuadrada', () => {
    // 5 elementos → 3 columnas: el cuarto abre la segunda fila.
    const { items } = makeProjection(5).page.body;
    const positions = items.map((item) => [item.left.value, item.top.value]);

    expect(positions[0]).toEqual([1, 1]);
    expect(positions[1]![0]).toBeCloseTo(3.9);
    expect(positions[2]![0]).toBeCloseTo(6.8);
    expect(positions[3]![0]).toBe(1);
    expect(positions[3]![1]).toBeCloseTo(1.55);
  });

  it('cada celda deja un hueco con la siguiente', () => {
    const item = makeProjection(1).page.body.items[0]!;
    expect(item.width.value).toBeCloseTo(2.8);
    expect(item.height.value).toBeCloseTo(0.5);
  });

  it('cada textbox lleva su expresión y su fuente', () => {
    expect(makeProjection(2).page.body.items[1]).toMatchObject({
      kind: 'textbox',
      paragraphs: [{ runs: [{ value: '=Fields!Item_No_1.Value' }] }],
      style: { fontSize: { value: 9, unit: 'pt' }, fontFamily: 'Segoe UI' },
    });
  });

  it('es un A4 sin encabezado ni pie', () => {
    const { page } = makeProjection(0);
    expect(page.body.items).toEqual([]);
    expect([page.width.value, page.height.value]).toEqual([21, 29.7]);
    expect(page.header).toMatchObject({ height: { value: 0 }, items: [] });
    expect(page.footer).toMatchObject({ height: { value: 0 }, items: [] });
  });
});

describe('summarize', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 100 frames: 94 de 10 ms, 5 de 20 ms y uno de 50 ms, desordenados. */
  const frames = [50, ...Array<number>(94).fill(10), ...Array<number>(5).fill(20)];

  it('calcula FPS mediano, del percentil 95 y mínimo', () => {
    vi.stubGlobal('performance', {});
    expect(summarize(frames, 200, 123.456)).toEqual({
      items: 200,
      frames: 100,
      fpsP50: 100,
      fpsP95: 50,
      minFps: 20,
      heapMB: null,
      mountMs: 123.5,
    });
  });

  it('no ordena la lista recibida', () => {
    const input = [30, 10, 20];
    summarize(input, 1, 0);
    expect(input).toEqual([30, 10, 20]);
  });

  it('el percentil no se sale de la lista', () => {
    expect(summarize([25], 1, 0)).toMatchObject({ fpsP50: 40, fpsP95: 40 });
  });

  it('sin frames supone 60 Hz', () => {
    expect(summarize([], 0, 0)).toMatchObject({ frames: 0, fpsP50: 59.9, fpsP95: 59.9 });
  });

  it('informa la memoria en MB con un decimal cuando el motor la da', () => {
    vi.stubGlobal('performance', { memory: { usedJSHeapSize: 5.25 * 1024 * 1024 } });
    expect(summarize([10], 1, 0).heapMB).toBe(5.3);
  });
});
