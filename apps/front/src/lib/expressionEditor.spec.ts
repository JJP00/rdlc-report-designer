import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasExpressionInserter,
  insertIntoExpressionEditor,
  setExpressionInserter,
} from './expressionEditor';

describe('registro del editor de expresiones', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    setExpressionInserter(null);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sin editor no inserta y quien pregunta puede caer al portapapeles', () => {
    expect(hasExpressionInserter()).toBe(false);
    expect(insertIntoExpressionEditor('=1')).toBe(false);
  });

  it('con editor le entrega la expresión tal cual', () => {
    const handler = vi.fn();
    setExpressionInserter(handler);

    expect(hasExpressionInserter()).toBe(true);
    expect(insertIntoExpressionEditor('=Fields!No.Value')).toBe(true);
    expect(handler).toHaveBeenCalledExactlyOnceWith('=Fields!No.Value');
  });

  it('manda el último registrado', () => {
    const first = vi.fn();
    const second = vi.fn();
    setExpressionInserter(first);
    setExpressionInserter(second);
    insertIntoExpressionEditor('=2');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('al liberarlo deja de insertar', () => {
    const handler = vi.fn();
    setExpressionInserter(handler);
    setExpressionInserter(null);

    expect(insertIntoExpressionEditor('=3')).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('en desarrollo deja traza de registro e inserción', () => {
    vi.stubEnv('DEV', true);
    insertIntoExpressionEditor('=0');
    setExpressionInserter(() => {});
    insertIntoExpressionEditor('=1');
    setExpressionInserter(null);

    expect(vi.mocked(console.log).mock.calls.map(([message]) => message)).toEqual([
      '[debug] insertar en editor: sin destino',
      '[debug] editor de expresiones registrado',
      '[debug] insertar en editor: con destino',
      '[debug] editor de expresiones liberado',
    ]);
  });

  it('fuera de desarrollo no escribe en la consola', () => {
    vi.stubEnv('DEV', false);
    setExpressionInserter(() => {});
    insertIntoExpressionEditor('=1');

    expect(console.log).not.toHaveBeenCalled();
  });
});
