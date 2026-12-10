import type { ItemDto, StyleDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { mergeStylePatch, optimisticStylePatch } from './stylePatch';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = { id: 'a', top: cm(0), left: cm(0), width: cm(1), height: cm(1) };
const red = { style: 'Solid' as const, color: '#ff0000' };
const blue = { style: 'Solid' as const, color: '#0000ff' };

describe('mergeStylePatch', () => {
  it('parte de un estilo vacío cuando no hay estilo', () => {
    expect(mergeStylePatch(undefined, { color: '#111111' })).toEqual({ color: '#111111' });
  });

  it('no muta el estilo original', () => {
    const style: StyleDto = { color: '#111111', fontWeight: 'Bold' };
    const merged = mergeStylePatch(style, { color: '#222222', fontWeight: null });
    expect(style).toEqual({ color: '#111111', fontWeight: 'Bold' });
    expect(merged).toEqual({ color: '#222222' });
  });

  it('`null` quita la propiedad y `undefined` la deja como estaba', () => {
    const merged = mergeStylePatch(
      { color: '#111111', fontFamily: 'Arial' },
      { color: null, fontFamily: undefined },
    );
    expect(merged).toStrictEqual({ fontFamily: 'Arial' });
  });

  it('fusiona el padding lado a lado', () => {
    const merged = mergeStylePatch(
      { padding: { left: cm(1), top: cm(2) } },
      { padding: { left: cm(3) } },
    );
    expect(merged.padding).toEqual({ left: cm(3), top: cm(2) });
  });

  it('crea el padding si no existía', () => {
    expect(mergeStylePatch({}, { padding: { right: cm(1) } }).padding).toEqual({ right: cm(1) });
  });

  it('fusiona el borde por lados y un lado `null` quita su override', () => {
    const merged = mergeStylePatch(
      { border: { right: red, left: blue } },
      { border: { left: null, top: blue } },
    );
    expect(merged.border).toStrictEqual({ right: red, top: blue });
  });

  it('un lado `undefined` no cambia el que había', () => {
    const merged = mergeStylePatch({ border: { left: blue } }, { border: { left: undefined } });
    expect(merged.border).toStrictEqual({ left: blue });
  });

  it('crea el borde si no existía', () => {
    expect(mergeStylePatch(undefined, { border: { right: red } }).border).toEqual({
      right: red,
    });
  });

  it('un borde sin ningún lado desaparece entero', () => {
    const merged = mergeStylePatch(
      { color: '#111111', border: { left: blue } },
      { border: { left: null } },
    );
    expect(merged).toStrictEqual({ color: '#111111' });
  });

  it('el resto de propiedades se sustituyen enteras', () => {
    expect(mergeStylePatch({ fontSize: cm(1) }, { fontSize: cm(2) }).fontSize).toEqual(cm(2));
  });
});

describe('optimisticStylePatch', () => {
  const textbox = (paragraphs: { runs: { value: string }[]; style?: StyleDto }[]): ItemDto => ({
    ...box,
    kind: 'textbox',
    paragraphs,
    style: { color: '#111111' },
  });

  it('`textAlign` va al estilo de cada párrafo, no al del textbox', () => {
    const item = textbox([
      { runs: [{ value: 'a' }] },
      { runs: [{ value: 'b' }], style: { textAlign: 'Left', color: '#333333' } },
    ]);
    const patch = optimisticStylePatch(item, { textAlign: 'Center', fontWeight: 'Bold' });

    expect(patch.style).toStrictEqual({ color: '#111111', fontWeight: 'Bold' });
    expect((patch as { paragraphs: unknown[] }).paragraphs).toEqual([
      { runs: [{ value: 'a' }], style: { textAlign: 'Center' } },
      { runs: [{ value: 'b' }], style: { textAlign: 'Center', color: '#333333' } },
    ]);
  });

  it('sin `textAlign` no toca los párrafos', () => {
    const patch = optimisticStylePatch(textbox([{ runs: [{ value: 'a' }] }]), {
      fontWeight: 'Bold',
    });
    expect(patch).not.toHaveProperty('paragraphs');
  });

  it('un textbox sin párrafos alinea en su propio estilo', () => {
    const patch = optimisticStylePatch(textbox([]), { textAlign: 'Right' });
    expect(patch).toStrictEqual({ style: { color: '#111111', textAlign: 'Right' } });
  });

  it('un item que no es textbox alinea en su propio estilo', () => {
    const item: ItemDto = { ...box, kind: 'rectangle', children: [] };
    const patch = optimisticStylePatch(item, { textAlign: 'Right' });
    expect(patch).toStrictEqual({ style: { textAlign: 'Right' } });
  });

  it('un estilo que se queda vacío se quita (`undefined`)', () => {
    const patch = optimisticStylePatch(textbox([]), { color: null });
    expect(patch).toStrictEqual({ style: undefined });
  });
});
