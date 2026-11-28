import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeProjection, summarize } from './bench';
import {
  defaultTabUiStorage,
  loadTabUi,
  removeTabUi,
  sanitizeTabUi,
  saveTabUi,
} from './tabUiStorage';
import { createTabUiState } from './workspace';

describe('sanitizeTabUi: no se fía de lo guardado', () => {
  const cell = (value: unknown) => sanitizeTabUi({ selectedCell: value }).selectedCell;

  it.each([null, [], 'x', 3, undefined])('«%o» entero es el estado por defecto', (raw) => {
    expect(sanitizeTabUi(raw)).toStrictEqual(createTabUiState());
  });

  it.each<[string, unknown]>([
    ['no es un objeto', 'x'],
    ['es una lista', []],
    ['es null', null],
    ['id no textual', { id: 1, row: 0, col: 0 }],
    ['fila no numérica', { id: 't', row: '0', col: 0 }],
    ['fila infinita', { id: 't', row: Infinity, col: 0 }],
    ['sin columna', { id: 't', row: 0 }],
  ])('una celda que %s se descarta', (_, value) => {
    expect(cell(value)).toBeNull();
  });

  it('una celda mínima no estrena claves', () => {
    expect(cell({ id: 't', row: 1, col: 2, endRow: 'x', endCol: null })).toStrictEqual({
      id: 't',
      row: 1,
      col: 2,
    });
  });

  it('conserva el final del rango y filtra las sueltas', () => {
    expect(
      cell({
        id: 't',
        row: 1,
        col: 2,
        endRow: 3,
        endCol: 4,
        extra: [{ row: 5, col: 6 }, null, 'x', { row: 1 }, { col: 1 }, { row: '1', col: 1 }],
      }),
    ).toStrictEqual({ id: 't', row: 1, col: 2, endRow: 3, endCol: 4, extra: [{ row: 5, col: 6 }] });
  });

  it('listas que no lo son quedan vacías', () => {
    expect(sanitizeTabUi({ selectedIds: 'a' }).selectedIds).toEqual([]);
    expect(cell({ id: 't', row: 0, col: 0, extra: 'x' })).not.toHaveProperty('extra');
  });

  it.each([
    [true, true],
    [false, false],
    ['true', false],
    [1, false],
  ])('un panel guardado como %o queda en %s', (stored, expected) => {
    const ui = sanitizeTabUi({ showVariables: stored, showHierarchy: stored });
    expect([ui.showVariables, ui.showHierarchy]).toEqual([expected, expected]);
  });

  it.each([NaN, Infinity, '2'])('un zoom «%o» no vale', (zoom) => {
    expect(sanitizeTabUi({ zoom }).zoom).toBe(createTabUiState().zoom);
  });
});

describe('almacenamiento no disponible', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sin `sessionStorage` no hay almacén', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(defaultTabUiStorage()).toBeUndefined();
  });

  it('con él, es el almacén', () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('sessionStorage', storage);
    expect(defaultTabUiStorage()).toBe(storage);
  });

  it('si leerlo lanza, no hay almacén', () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new Error('bloqueado');
      },
    });
    expect(defaultTabUiStorage()).toBeUndefined();
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it('sin almacén, guardar, leer y borrar no hacen nada', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(loadTabUi('a')).toBeUndefined();
    expect(() => saveTabUi('a', createTabUiState())).not.toThrow();
    expect(() => removeTabUi('a')).not.toThrow();
  });

  it('un almacén que lanza no rompe nada', () => {
    const boom = () => {
      throw new Error('cuota');
    };
    const storage = { getItem: boom, setItem: boom, removeItem: boom };
    expect(loadTabUi('a', storage)).toBeUndefined();
    expect(() => saveTabUi('a', createTabUiState(), storage)).not.toThrow();
    expect(() => removeTabUi('a', storage)).not.toThrow();
  });
});

describe('benchmark', () => {
  it('la proyección sintética completa', () => {
    expect(makeProjection(1)).toMatchSnapshot();
  });

  it('los percentiles salen de los frames ordenados', () => {
    // Ordenados: 10, 20, 40, 50.
    expect(summarize([40, 10, 50, 20], 1, 0)).toMatchObject({
      fpsP50: 25,
      fpsP95: 20,
      minFps: 20,
    });
  });
});
