import { afterEach, describe, expect, it } from 'vitest';
import { getCompletionMeta, setCompletionMeta } from './completionMeta';

describe('metadatos del autocompletado', () => {
  afterEach(() => setCompletionMeta(null));

  it('guarda los últimos y los suelta con `null`', () => {
    expect(getCompletionMeta()).toBeNull();
    const meta = { code: { text: '', functions: [] }, fields: [], parameters: [] };
    setCompletionMeta(meta);
    expect(getCompletionMeta()).toBe(meta);
    setCompletionMeta(null);
    expect(getCompletionMeta()).toBeNull();
  });
});
