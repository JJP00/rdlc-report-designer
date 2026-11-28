import { removeTabUi, saveTabUi } from './tabUiStorage';
import type { TabUiState } from './workspace';

export interface TabUiPersisterOptions {
  /** Pestañas vivas en el momento de volcar. */
  tabs: () => ReadonlyMap<string, { ui: TabUiState }>;
  /** Espera entre el primer cambio pendiente y su volcado. */
  delayMs: number;
  save?: (sessionId: string, ui: TabUiState) => void;
  remove?: (sessionId: string) => void;
}

export interface TabUiPersister {
  /**
   * Programa un volcado si hay algo que escribir. Con uno ya pendiente no lo
   * reinicia: los cambios seguidos no lo posponen indefinidamente.
   */
  schedule(): void;
  /** Vuelca ya (recarga, desmontaje) y anula el volcado pendiente. */
  flush(): void;
}

/**
 * Persistencia del `ui` por pestaña con espera: escribe solo los `ui` que
 * cambiaron (comparación por referencia) y borra los de sesiones cerradas. Es
 * dueño de su temporizador, así que `flush` no deja ninguno suelto.
 */
export function createTabUiPersister({
  tabs,
  delayMs,
  save = saveTabUi,
  remove = removeTabUi,
}: TabUiPersisterOptions): TabUiPersister {
  /** Último `ui` escrito por sesión. */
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
