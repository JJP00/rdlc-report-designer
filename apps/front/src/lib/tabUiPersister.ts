import { removeTabUi, saveTabUi } from './tabUiStorage';
import type { TabUiState } from './workspace';

export interface TabUiPersisterOptions {
  tabs: () => ReadonlyMap<string, { ui: TabUiState }>;
  delayMs: number;
  save?: (sessionId: string, ui: TabUiState) => void;
  remove?: (sessionId: string) => void;
}

export interface TabUiPersister {
  schedule(): void;
  flush(): void;
}

export function createTabUiPersister({
  tabs,
  delayMs,
  save = saveTabUi,
  remove = removeTabUi,
}: TabUiPersisterOptions): TabUiPersister {
  const written = new Map<string, TabUiState>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const isStale = (): boolean => {
    const live = tabs();
    if (written.size !== live.size) return true;
    for (const [sessionId, tab] of live) {
      if (written.get(sessionId) !== tab.ui) return true;
    }
    return false;
  };

  const flush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const live = tabs();
    for (const [sessionId, tab] of live) {
      if (written.get(sessionId) === tab.ui) continue;
      save(sessionId, tab.ui);
      written.set(sessionId, tab.ui);
    }
    for (const sessionId of [...written.keys()]) {
      if (live.has(sessionId)) continue;
      remove(sessionId);
      written.delete(sessionId);
    }
  };

  return {
    schedule() {
      if (timer !== null || !isStale()) return;
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
