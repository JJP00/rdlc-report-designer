import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTabUiPersister } from './tabUiPersister';
import { createTabUiState, type TabUiState } from './workspace';

const DELAY = 300;

function setup() {
  const tabs = new Map<string, { ui: TabUiState }>();
  const save = vi.fn<(id: string, ui: TabUiState) => void>();
  const remove = vi.fn<(id: string) => void>();
  const persister = createTabUiPersister({ tabs: () => tabs, delayMs: DELAY, save, remove });
  return { tabs, save, remove, persister };
}

describe('createTabUiPersister', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('escribe pasada la espera, no antes', () => {
    const { tabs, save, persister } = setup();
    const ui = createTabUiState();
    tabs.set('a', { ui });
    persister.schedule();

    vi.advanceTimersByTime(DELAY - 1);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith('a', ui);
  });

  it('los cambios seguidos no posponen el volcado pendiente y sale el último', () => {
    const { tabs, save, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    persister.schedule();
    vi.advanceTimersByTime(DELAY - 100);

    const latest = { ...createTabUiState(), zoom: 2 };
    tabs.set('a', { ui: latest });
    persister.schedule();
    vi.advanceTimersByTime(100);

    expect(save).toHaveBeenCalledExactlyOnceWith('a', latest);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sin nada nuevo no programa ningún volcado', () => {
    const { tabs, persister } = setup();
    persister.schedule();
    expect(vi.getTimerCount()).toBe(0);

    tabs.set('a', { ui: createTabUiState() });
    persister.flush();
    persister.schedule();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('solo reescribe las pestañas cuyo `ui` cambió de referencia', () => {
    const { tabs, save, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    tabs.set('b', { ui: createTabUiState() });
    persister.flush();
    save.mockClear();

    const changed = { ...createTabUiState(), showHierarchy: true };
    tabs.set('b', { ui: changed });
    persister.schedule();
    vi.advanceTimersByTime(DELAY);

    expect(save).toHaveBeenCalledExactlyOnceWith('b', changed);
  });

  it('borra una sola vez las sesiones cerradas', () => {
    const { tabs, remove, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    tabs.set('b', { ui: createTabUiState() });
    persister.flush();

    tabs.delete('a');
    persister.schedule();
    vi.advanceTimersByTime(DELAY);
    persister.flush();

    expect(remove).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('detecta una sesión sustituida por otra aunque haya las mismas', () => {
    const { tabs, save, remove, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    persister.flush();

    tabs.delete('a');
    tabs.set('b', { ui: createTabUiState() });
    persister.schedule();
    vi.advanceTimersByTime(DELAY);

    expect(remove).toHaveBeenCalledWith('a');
    expect(save).toHaveBeenLastCalledWith('b', expect.anything());
  });

  it('`flush` escribe ya y anula el pendiente', () => {
    const { tabs, save, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    persister.schedule();
    persister.flush();

    expect(save).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tras un volcado se puede programar el siguiente', () => {
    const { tabs, save, persister } = setup();
    tabs.set('a', { ui: createTabUiState() });
    persister.schedule();
    vi.advanceTimersByTime(DELAY);

    tabs.set('a', { ui: { ...createTabUiState(), zoom: 3 } });
    persister.schedule();
    vi.advanceTimersByTime(DELAY);

    expect(save).toHaveBeenCalledTimes(2);
  });

  it('por defecto usa `sessionStorage`', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    const tabs = new Map([['a', { ui: createTabUiState() }]]);
    const persister = createTabUiPersister({ tabs: () => tabs, delayMs: DELAY });

    persister.flush();
    expect([...store.keys()]).toEqual(['rdlc.tabUi.a']);
    tabs.clear();
    persister.flush();
    expect(store.size).toBe(0);
  });
});
