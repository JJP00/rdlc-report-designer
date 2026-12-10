import type { CommandResult, ItemDto, ProjectionDto, RdlcCommand } from '@rdlc-designer/contracts';
import { useT, useTranslator } from '@rdlc-designer/i18n/react';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { setCompletionMeta } from '@/lib/completionMeta';
import { apiErrorMessage, hasErrorDetails, isPersistentErrorCode } from '@/lib/errors';
import { createSerialQueue, createSessionOps, visibleBusyLabel } from '@/lib/fileOps';
import { patchItem } from '@/lib/projection';
import { createTabUiPersister } from '@/lib/tabUiPersister';
import { loadTabUi } from '@/lib/tabUiStorage';
import { formatWindowTitle } from '@/lib/windowTitle';
import {
  activateTab,
  adoptSessions,
  applyConflictDetected,
  applyDirtyChanged,
  expireStatus,
  applyDocumentChanged,
  applyExternalReloadFailed,
  applyFileMissingChanged,
  applySavedEvent,
  applySessionClosed,
  createTab,
  createWorkspace,
  createdStatus,
  closeTargets,
  cycleTab as cycleWorkspaceTab,
  EMPTY_TAB_UI,
  findTabByPath,
  markClipboard,
  moveTab as moveWorkspaceTab,
  normalizePath,
  openTab,
  openedStatus,
  patchTabProjection,
  removeTab,
  updateTab,
  updateTabUi as patchTabUi,
  resolveTabUiPatch,
  type CloseScope,
  type TabState,
  type TabUiPatch,
  type TabUiState,
  type WorkspaceState,
} from '@/lib/workspace';
import {
  planWindowClose,
  saveAfterInFlight,
  saveTabsInOrder,
  type PendingIntent,
  type PendingResolution,
} from '@/lib/windowClose';

export interface OpenDocument {
  sessionId: string;
  path: string;
  projection: ProjectionDto;
}

export type { PendingIntent, PendingResolution } from '@/lib/windowClose';

export interface WorkspaceCore {
  doc: OpenDocument | null;
  tabs: TabState[];
  activeSessionId: string | null;
  ui: TabUiState;
  hasBackend: boolean;
  status: string;
  error: string | null;
  dirty: boolean;
  hasClipboard: boolean;
  conflict: string | null;
  fileMissing: string | null;
  busy: boolean;
  reloads: number;
  recents: string[];
  pendingIntent: PendingIntent | null;

  setStatus: (message: string) => void;
  setError: (message: string | null, options?: { persistent?: boolean }) => void;
  sendCommand: (command: RdlcCommand, sessionId?: string) => Promise<CommandResult | undefined>;
  updateProjection: (
    patch: (projection: ProjectionDto) => ProjectionDto,
    sessionId?: string,
  ) => void;
  updateUi: (patch: Partial<TabUiState>) => void;
  updateTabUi: (sessionId: string, patch: TabUiPatch) => void;
  markClipboard: (sessionId: string) => void;

  open: () => void;
  openPath: (path: string) => void;
  openPaths: (paths: string[]) => void;
  createNew: () => void;
  save: () => Promise<boolean>;
  overwriteConflict: () => Promise<boolean>;
  saveAs: () => Promise<boolean>;
  close: () => void;
  closeTab: (sessionId: string) => void;
  closeTabs: (scope: CloseScope, sessionId: string) => void;
  activateTab: (sessionId: string) => void;
  cycleTab: (direction: 1 | -1) => void;
  moveTab: (sessionId: string, toIndex: number) => void;
  moveActiveTab: (direction: 1 | -1) => void;
  reloadFromDisk: () => Promise<void>;
  refreshRecents: () => void;
  resolvePending: (resolution: PendingResolution) => void;

  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

const ERROR_BANNER_MS = 6000;
const STATUS_MESSAGE_MS = 8000;
const BUSY_STATUS_MS = 300;
const UI_PERSIST_MS = 300;
const WORKSPACE_ERROR_KEY = '__workspace__';

export function useWorkspace(): WorkspaceCore {
  const t = useT();
  const translator = useTranslator();
  const [state, setState] = useState<WorkspaceState>(createWorkspace);
  const stateRef = useRef(state);

  const setWorkspace = useCallback((updater: (current: WorkspaceState) => WorkspaceState): void => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  const [workspaceStatus, setWorkspaceStatus] = useState(() => t('app.status.idle'));
  const [workspaceError, setWorkspaceErrorState] = useState<string | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const [pendingIntent, setPendingIntent] = useState<PendingIntent | null>(null);

  const errorTimers = useRef(new Map<string, number>());

  const clearErrorTimer = useCallback((key: string): void => {
    const timer = errorTimers.current.get(key);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      errorTimers.current.delete(key);
    }
  }, []);

  const setTabError = useCallback(
    (sessionId: string, message: string | null, options?: { persistent?: boolean }): void => {
      clearErrorTimer(sessionId);
      setWorkspace((current) =>
        current.tabs.has(sessionId) ? updateTab(current, sessionId, { error: message }) : current,
      );
      if (message && !options?.persistent && !hasErrorDetails(message)) {
        const timer = window.setTimeout(() => {
          errorTimers.current.delete(sessionId);
          setWorkspace((current) => {
            const tab = current.tabs.get(sessionId);
            return tab?.error === message
              ? updateTab(current, sessionId, { error: null })
              : current;
          });
        }, ERROR_BANNER_MS);
        errorTimers.current.set(sessionId, timer);
      }
    },
    [clearErrorTimer, setWorkspace],
  );

  const setWorkspaceError = useCallback(
    (message: string | null, options?: { persistent?: boolean }): void => {
      clearErrorTimer(WORKSPACE_ERROR_KEY);
      setWorkspaceErrorState(message);
      if (message && !options?.persistent && !hasErrorDetails(message)) {
        const timer = window.setTimeout(() => {
          errorTimers.current.delete(WORKSPACE_ERROR_KEY);
          setWorkspaceErrorState((current) => (current === message ? null : current));
        }, ERROR_BANNER_MS);
        errorTimers.current.set(WORKSPACE_ERROR_KEY, timer);
      }
    },
    [clearErrorTimer],
  );

  const setError = useCallback(
    (message: string | null, options?: { persistent?: boolean }): void => {
      const sessionId = stateRef.current.activeSessionId;
      if (message === null) {
        setWorkspaceError(null);
        if (sessionId !== null) setTabError(sessionId, null);
        return;
      }
      if (sessionId !== null && stateRef.current.tabs.has(sessionId)) {
        setTabError(sessionId, message, options);
      } else {
        setWorkspaceError(message, options);
      }
    },
    [setTabError, setWorkspaceError],
  );

  const statusTimers = useRef(new Map<string, number>());

  const setStatus = useCallback(
    (message: string): void => {
      const sessionId = stateRef.current.activeSessionId;
      const key = sessionId ?? WORKSPACE_ERROR_KEY;
      const previous = statusTimers.current.get(key);
      if (previous !== undefined) window.clearTimeout(previous);
      statusTimers.current.delete(key);
      if (sessionId !== null && stateRef.current.tabs.has(sessionId)) {
        setWorkspace((current) => updateTab(current, sessionId, { status: message }));
        if (message) {
          statusTimers.current.set(
            key,
            window.setTimeout(() => {
              statusTimers.current.delete(key);
              setWorkspace((current) => expireStatus(current, sessionId, message));
            }, STATUS_MESSAGE_MS),
          );
        }
      } else {
        setWorkspaceStatus(message);
      }
    },
    [setWorkspace],
  );

  useEffect(
    () => () => {
      for (const timer of statusTimers.current.values()) window.clearTimeout(timer);
      statusTimers.current.clear();
    },
    [],
  );

  useEffect(
    () => () => {
      for (const timer of errorTimers.current.values()) window.clearTimeout(timer);
      errorTimers.current.clear();
    },
    [],
  );

  interface ActiveOperation {
    id: number;
    sessionId: string | null;
    label: string;
    shown: boolean;
  }
  const [operations, setOperations] = useState<ActiveOperation[]>([]);
  const operationTimers = useRef(new Map<number, number>());
  const operationSeq = useRef(0);
  const [sessionOps] = useState(createSessionOps);
  const [openQueue] = useState(createSerialQueue);

  const beginOperation = useCallback((sessionId: string | null, label: string): (() => void) => {
    operationSeq.current += 1;
    const id = operationSeq.current;
    setOperations((current) => [...current, { id, sessionId, label, shown: false }]);
    operationTimers.current.set(
      id,
      window.setTimeout(() => {
        operationTimers.current.delete(id);
        setOperations((current) =>
          current.map((op) => (op.id === id ? { ...op, shown: true } : op)),
        );
      }, BUSY_STATUS_MS),
    );
    return () => {
      const timer = operationTimers.current.get(id);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        operationTimers.current.delete(id);
      }
      setOperations((current) => current.filter((op) => op.id !== id));
    };
  }, []);

  const busy = operations.length > 0;
  const busyLabel = visibleBusyLabel(
    operations.filter((op) => op.shown),
    state.activeSessionId,
  );

  useEffect(
    () => () => {
      for (const timer of operationTimers.current.values()) window.clearTimeout(timer);
      operationTimers.current.clear();
    },
    [],
  );

  const hasBackend = typeof window !== 'undefined' && window.api !== undefined;

  const refreshRecents = useCallback((): void => {
    if (!hasBackend || typeof window.api.recentFiles !== 'function') return;
    void window.api
      .recentFiles()
      .then((result) => setRecents(result.files))
      .catch(() => setRecents([]));
  }, [hasBackend]);

  const refreshRecentsRef = useRef(refreshRecents);
  useEffect(() => {
    refreshRecentsRef.current = refreshRecents;
  }, [refreshRecents]);

  useEffect(() => {
    refreshRecents();
  }, [refreshRecents]);

  const openOne = useCallback(
    async (path: string): Promise<boolean> => {
      const existing = findTabByPath(stateRef.current, path);
      if (existing !== undefined) {
        setWorkspace((current) => activateTab(current, existing));
        return false;
      }
      const result = await window.api.openFile(path);
      if (!result.ok) {
        setWorkspaceError(apiErrorMessage(result, translator, t('app.error.open')), {
          persistent: isPersistentErrorCode(result.code),
        });
        return false;
      }
      setWorkspace((current) =>
        openTab(
          current,
          createTab({
            sessionId: result.sessionId,
            path,
            projection: result.projection,
            status: openedStatus(path, t),
          }),
        ),
      );
      return true;
    },
    [setWorkspace, setWorkspaceError, t, translator],
  );

  const openOneRef = useRef(openOne);
  useEffect(() => {
    openOneRef.current = openOne;
  }, [openOne]);

  const openPaths = useCallback(
    (paths: string[]): void => {
      if (paths.length === 0) return;
      const started = openQueue.enqueue(async () => {
        const endOperation = beginOperation(null, t('app.status.opening'));
        try {
          setWorkspaceError(null);
          const activeId = stateRef.current.activeSessionId;
          if (activeId !== null) setTabError(activeId, null);

          const seen = new Set<string>();
          let opened = false;
          for (const path of paths) {
            const key = normalizePath(path);
            if (seen.has(key)) continue;
            seen.add(key);
            // react-doctor-disable-next-line react-doctor/async-await-in-loop
            if (await openOne(path)) opened = true;
          }
          if (opened) refreshRecentsRef.current();
        } finally {
          endOperation();
        }
      });
      if (!started) setStatus(t('app.status.queued'));
    },
    [beginOperation, openOne, openQueue, setStatus, setTabError, setWorkspaceError, t],
  );

  const openPath = useCallback(
    (path: string): void => {
      openPaths([path]);
    },
    [openPaths],
  );

  const open = useCallback((): void => {
    void window.api.pickFile().then((picked) => {
      if (!picked.ok || !picked.path) return;
      openPaths([picked.path]);
    });
  }, [openPaths]);

  const createNew = useCallback((): void => {
    const job = async (): Promise<void> => {
      const endOperation = beginOperation(null, t('app.status.creating'));
      try {
        setWorkspaceError(null);
        const picked = await window.api.pickSavePath(t('app.file.newReportName'));
        if (!picked.ok || !picked.path) return;
        const path = picked.path;

        const existing = findTabByPath(stateRef.current, path);
        if (existing !== undefined) {
          setWorkspace((current) => activateTab(current, existing));
          return;
        }
        const result = await window.api.createNew(path);
        if (!result.ok) {
          setWorkspaceError(apiErrorMessage(result, translator, t('app.error.create')), {
            persistent: isPersistentErrorCode(result.code),
          });
          return;
        }
        setWorkspace((current) =>
          openTab(
            current,
            createTab({
              sessionId: result.sessionId,
              path,
              projection: result.projection,
              status: createdStatus(path, t),
            }),
          ),
        );
        refreshRecentsRef.current();
      } finally {
        endOperation();
      }
    };
    if (!openQueue.enqueue(job)) setStatus(t('app.status.queued'));
  }, [beginOperation, openQueue, setStatus, setWorkspace, setWorkspaceError, t, translator]);

  const runSave = useCallback(
    async (sessionId: string, overwrite: boolean): Promise<boolean> => {
      const tab = stateRef.current.tabs.get(sessionId);
      if (!tab) return false;
      const endOperation = beginOperation(sessionId, t('app.status.saving'));
      try {
        setWorkspaceError(null);
        setTabError(sessionId, null);
        const result = await window.api.save(sessionId, { overwrite });
        if (!stateRef.current.tabs.has(sessionId)) return false;
        if (!result.ok) {
          if (result.code === 'E_CONFLICT') {
            setWorkspace((current) => updateTab(current, sessionId, { conflict: tab.path }));
          }
          setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.save')), {
            persistent: isPersistentErrorCode(result.code),
          });
          return false;
        }
        const status = result.warning
          ? t(
              result.bytesIdentical
                ? 'app.status.savedIdenticalWithWarning'
                : 'app.status.savedWithWarning',
              { path: result.path, warning: result.warning },
            )
          : t(result.bytesIdentical ? 'app.status.savedIdentical' : 'app.status.saved', {
              path: result.path,
            });
        setWorkspace((current) =>
          updateTab(current, sessionId, {
            conflict: null,
            fileMissing: null,
            status,
          }),
        );
        return true;
      } finally {
        endOperation();
      }
    },
    [beginOperation, setTabError, setWorkspace, setWorkspaceError, t, translator],
  );

  const saveTab = useCallback(
    async (sessionId: string, overwrite = false): Promise<boolean> => {
      if (!stateRef.current.tabs.has(sessionId)) return false;
      return sessionOps.run(sessionId, 'save', () => runSave(sessionId, overwrite));
    },
    [runSave, sessionOps],
  );

  const save = useCallback((): Promise<boolean> => {
    const sessionId = stateRef.current.activeSessionId;
    return sessionId === null ? Promise.resolve(false) : saveTab(sessionId);
  }, [saveTab]);

  const overwriteConflict = useCallback((): Promise<boolean> => {
    const sessionId = stateRef.current.activeSessionId;
    return sessionId === null ? Promise.resolve(false) : saveTab(sessionId, true);
  }, [saveTab]);

  const runSaveAs = useCallback(
    async (sessionId: string): Promise<boolean> => {
      const tab = stateRef.current.tabs.get(sessionId);
      if (!tab) return false;
      const endOperation = beginOperation(sessionId, t('app.status.saving'));
      try {
        setWorkspaceError(null);
        setTabError(sessionId, null);
        const picked = await window.api.pickSavePath(tab.path);
        if (!picked.ok || !picked.path) return false;
        const otherSessionId = findTabByPath(stateRef.current, picked.path);
        if (otherSessionId !== undefined && otherSessionId !== sessionId) {
          const otherPath = stateRef.current.tabs.get(otherSessionId)?.path ?? picked.path;
          setTabError(sessionId, t('app.error.pathAlreadyOpen', { path: otherPath }), {
            persistent: true,
          });
          return false;
        }
        const result = await window.api.saveAs(sessionId, picked.path);
        if (!stateRef.current.tabs.has(sessionId)) return false;
        if (!result.ok) {
          setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.save')), {
            persistent: isPersistentErrorCode(result.code),
          });
          return false;
        }
        const status = result.warning
          ? t('app.status.savedAsWithWarning', { path: result.path, warning: result.warning })
          : t('app.status.savedAs', { path: result.path });
        setWorkspace((current) =>
          updateTab(current, sessionId, {
            path: result.path,
            conflict: null,
            fileMissing: null,
            status,
          }),
        );
        refreshRecentsRef.current();
        return true;
      } finally {
        endOperation();
      }
    },
    [beginOperation, setTabError, setWorkspace, setWorkspaceError, t, translator],
  );

  const saveAsTab = useCallback(
    async (sessionId: string): Promise<boolean> => {
      if (!stateRef.current.tabs.has(sessionId)) return false;
      return sessionOps.run(sessionId, 'saveAs', () => runSaveAs(sessionId));
    },
    [runSaveAs, sessionOps],
  );

  const saveAs = useCallback((): Promise<boolean> => {
    const sessionId = stateRef.current.activeSessionId;
    return sessionId === null ? Promise.resolve(false) : saveAsTab(sessionId);
  }, [saveAsTab]);

  const reloadTab = useCallback(
    async (sessionId: string): Promise<void> => {
      const tab = stateRef.current.tabs.get(sessionId);
      if (!tab) return;
      setTabError(sessionId, null);
      const result = await window.api.reloadFile(sessionId);
      if (!stateRef.current.tabs.has(sessionId)) return;
      if (!result.ok) {
        setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.reload')), {
          persistent: isPersistentErrorCode(result.code),
        });
        return;
      }
      setWorkspace((current) =>
        updateTab(current, sessionId, {
          projection: result.projection,
          dirty: false,
          conflict: null,
          fileMissing: null,
          status: t('app.status.reloaded'),
          hasClipboard: false,
        }),
      );
    },
    [setTabError, setWorkspace, t, translator],
  );

  const reloadFromDisk = useCallback(async (): Promise<void> => {
    const sessionId = stateRef.current.activeSessionId;
    if (sessionId !== null) await reloadTab(sessionId);
  }, [reloadTab]);

  const closeTabNow = useCallback(
    async (sessionId: string): Promise<void> => {
      const result = await window.api.close(sessionId, true);
      if (!stateRef.current.tabs.has(sessionId)) return;
      if (!result.ok) {
        if ('code' in result) {
          setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.close')), {
            persistent: isPersistentErrorCode(result.code),
          });
        }
        return;
      }
      const remaining = stateRef.current.order.filter((id) => id !== sessionId).length;
      setWorkspace((current) => removeTab(current, sessionId));
      if (remaining === 0) setWorkspaceStatus(t('app.status.closed'));
    },
    [setTabError, setWorkspace, t, translator],
  );

  const closeTabsInOrder = useCallback(
    async (sessionIds: readonly string[]): Promise<void> => {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      for (const id of sessionIds) await closeTabNow(id);
    },
    [closeTabNow],
  );

  const requestCloseTab = useCallback(
    (sessionId: string): void => {
      const tab = stateRef.current.tabs.get(sessionId);
      if (!tab) return;
      if (tab.dirty) {
        setWorkspace((current) => activateTab(current, sessionId));
        setPendingIntent({ kind: 'close', sessionId, path: tab.path });
        return;
      }
      void closeTabNow(sessionId);
    },
    [closeTabNow, setWorkspace],
  );

  const requestCloseTabs = useCallback(
    (scope: CloseScope, anchorId: string): void => {
      const current = stateRef.current;
      const targets = closeTargets(current, scope, anchorId);
      if (targets.length === 0) return;
      if (targets.length === 1) {
        requestCloseTab(targets[0]!);
        return;
      }
      const dirty = targets.flatMap((id) => {
        const tab = current.tabs.get(id);
        return tab?.dirty ? [{ sessionId: id, path: tab.path }] : [];
      });
      if (dirty.length === 0) {
        void closeTabsInOrder(targets);
        return;
      }
      setWorkspace((state) => activateTab(state, dirty[0]!.sessionId));
      setPendingIntent({ kind: 'closeMany', tabs: dirty, targets });
    },
    [closeTabsInOrder, requestCloseTab, setWorkspace],
  );

  const close = useCallback((): void => {
    const sessionId = stateRef.current.activeSessionId;
    if (sessionId !== null) requestCloseTab(sessionId);
  }, [requestCloseTab]);

  const activate = useCallback(
    (sessionId: string): void => {
      setWorkspace((current) => activateTab(current, sessionId));
    },
    [setWorkspace],
  );

  const cycle = useCallback(
    (direction: 1 | -1): void => {
      setWorkspace((current) => cycleWorkspaceTab(current, direction));
    },
    [setWorkspace],
  );

  const move = useCallback(
    (sessionId: string, toIndex: number): void => {
      setWorkspace((current) => moveWorkspaceTab(current, sessionId, toIndex));
    },
    [setWorkspace],
  );

  const moveActive = useCallback(
    (direction: 1 | -1): void => {
      setWorkspace((current) => {
        const id = current.activeSessionId;
        if (id === null) return current;
        return moveWorkspaceTab(current, id, current.order.indexOf(id) + direction);
      });
    },
    [setWorkspace],
  );

  const saveTabForClose = useCallback(
    (sessionId: string): Promise<boolean> =>
      saveAfterInFlight(
        sessionOps.pending(sessionId),
        () => stateRef.current.tabs.get(sessionId)?.dirty ?? false,
        () => saveTab(sessionId),
      ),
    [saveTab, sessionOps],
  );

  const resolvePending = useCallback(
    (resolution: PendingResolution): void => {
      if (!pendingIntent) return;

      if (pendingIntent.kind === 'close') {
        if (resolution === 'cancel') {
          setPendingIntent(null);
          return;
        }
        if (resolution === 'save') {
          void saveTabForClose(pendingIntent.sessionId).then((ok) => {
            if (!ok) return;
            setPendingIntent(null);
            void closeTabNow(pendingIntent.sessionId);
          });
          return;
        }
        setPendingIntent(null);
        void closeTabNow(pendingIntent.sessionId);
        return;
      }

      if (pendingIntent.kind === 'windowClose') {
        const { sessionId } = pendingIntent;
        setPendingIntent(null);
        if (resolution === 'cancel') return;
        if (resolution === 'discard') {
          void window.api.confirmWindowClose(true);
          return;
        }
        void saveTabForClose(sessionId).then((ok) => {
          if (ok) void window.api.confirmWindowClose(true);
        });
        return;
      }

      if (pendingIntent.kind === 'closeMany') {
        const { tabs, targets } = pendingIntent;
        if (resolution === 'cancel') {
          setPendingIntent(null);
          return;
        }
        if (resolution === 'discard') {
          setPendingIntent(null);
          void closeTabsInOrder(targets);
          return;
        }
        setPendingIntent(null);
        void (async () => {
          const outcome = await saveTabsInOrder(
            tabs,
            (sessionId) => stateRef.current.tabs.has(sessionId),
            saveTabForClose,
          );
          if (outcome.ok) await closeTabsInOrder(targets);
          else setWorkspace((state) => activateTab(state, outcome.failed.sessionId));
        })();
        return;
      }

      const { tabs } = pendingIntent;
      setPendingIntent(null);
      if (resolution === 'cancel') return;
      if (resolution === 'discard') {
        void window.api.confirmWindowClose(true);
        return;
      }
      void (async () => {
        const outcome = await saveTabsInOrder(
          tabs,
          (sessionId) => stateRef.current.tabs.has(sessionId),
          saveTabForClose,
        );
        if (outcome.ok) {
          void window.api.confirmWindowClose(true);
          return;
        }
        setWorkspace((current) => activateTab(current, outcome.failed.sessionId));
      })();
    },
    [closeTabNow, closeTabsInOrder, pendingIntent, saveTabForClose, setWorkspace],
  );

  const onWindowCloseRequested = useEffectEvent((): void => {
    const current = stateRef.current;
    const tabs = current.order.flatMap((sessionId) => {
      const tab = current.tabs.get(sessionId);
      return tab ? [tab] : [];
    });
    const plan = planWindowClose(tabs);
    if (plan.kind === 'confirm') {
      void window.api.confirmWindowClose(true);
      return;
    }
    if (plan.intent.kind === 'windowClose') {
      const { sessionId } = plan.intent;
      setWorkspace((state) => activateTab(state, sessionId));
    }
    setPendingIntent(plan.intent);
  });

  useEffect(() => {
    if (!hasBackend) return;
    if (typeof window.api.consumePendingOpen !== 'function') return;

    let cancelled = false;
    void (async () => {
      try {
        const pending = await window.api.consumePendingOpen();
        if (cancelled) return;
        const paths = [pending.path, ...(pending.paths ?? [])].filter(
          (path): path is string => path !== null,
        );
        if (paths.length === 0) {
          if (typeof window.api.listSessions !== 'function') return;
          const listed = await window.api.listSessions();
          if (cancelled || !listed.ok || listed.sessions.length === 0) return;
          setWorkspace((current) => adoptSessions(current, listed.sessions, loadTabUi, t));
          return;
        }
        for (const path of paths) {
          if (cancelled) return;
          await openOneRef.current(path);
        }
        if (!cancelled) refreshRecentsRef.current();
      } catch (error) {
        if (!cancelled) setWorkspaceError(error instanceof Error ? error.message : String(error));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasBackend, setWorkspace, setWorkspaceError, t]);

  useEffect(() => {
    if (!hasBackend) return;

    const offDocument = window.api.onDocumentChanged((event) =>
      setWorkspace((current) => applyDocumentChanged(current, event, t)),
    );
    const offDirty = window.api.onDirtyChanged((event) =>
      setWorkspace((current) => applyDirtyChanged(current, event, t)),
    );
    const offConflict =
      typeof window.api.onConflictDetected === 'function'
        ? window.api.onConflictDetected((event) =>
            setWorkspace((current) => applyConflictDetected(current, event, t)),
          )
        : () => {};
    const offFileMissing =
      typeof window.api.onFileMissingChanged === 'function'
        ? window.api.onFileMissingChanged((event) =>
            setWorkspace((current) => applyFileMissingChanged(current, event)),
          )
        : () => {};
    const offReloadFailed =
      typeof window.api.onExternalReloadFailed === 'function'
        ? window.api.onExternalReloadFailed((event) =>
            setWorkspace((current) => applyExternalReloadFailed(current, event, t)),
          )
        : () => {};
    const offSaved =
      typeof window.api.onSaved === 'function'
        ? window.api.onSaved((event) => setWorkspace((current) => applySavedEvent(current, event)))
        : () => {};
    const offOpenRequested =
      typeof window.api.onOpenRequested === 'function'
        ? window.api.onOpenRequested((event) => {
            void openOneRef.current(event.path).then((opened) => {
              if (opened) refreshRecentsRef.current();
            });
          })
        : () => {};
    const offClosed =
      typeof window.api.onSessionClosed === 'function'
        ? window.api.onSessionClosed((event) => {
            const order = stateRef.current.order;
            const wasLast = order.length === 1 && order[0] === event.sessionId;
            setWorkspace((current) => applySessionClosed(current, event));
            if (wasLast) setWorkspaceStatus(t('app.status.closed'));
          })
        : () => {};

    return () => {
      offDocument();
      offDirty();
      offConflict();
      offFileMissing();
      offReloadFailed();
      offSaved();
      offOpenRequested();
      offClosed();
    };
  }, [hasBackend, setWorkspace, t]);

  useEffect(() => {
    if (!hasBackend || typeof window.api.onCloseRequested !== 'function') return;
    return window.api.onCloseRequested(() => {
      if (typeof window.api.acknowledgeCloseRequest === 'function') {
        void window.api.acknowledgeCloseRequest();
      }
      onWindowCloseRequested();
    });
  }, [hasBackend]);

  const resyncProjection = useCallback(
    async (sessionId: string): Promise<void> => {
      if (typeof window.api.readProjection !== 'function') return;
      const result = await window.api.readProjection(sessionId);
      if (!result.ok) return;
      setWorkspace((current) => patchTabProjection(current, sessionId, () => result.projection));
    },
    [setWorkspace],
  );

  const sendCommand = useCallback(
    async (command: RdlcCommand, sessionId?: string): Promise<CommandResult | undefined> => {
      const targetSessionId = sessionId ?? stateRef.current.activeSessionId;
      if (targetSessionId === null || !stateRef.current.tabs.has(targetSessionId)) {
        return undefined;
      }
      const result = await window.api.executeCommand(targetSessionId, command);
      if (!stateRef.current.tabs.has(targetSessionId)) return undefined;
      if (import.meta.env.DEV) {
        console.log(
          `[debug] cmd ${command.cmd} → ok=${result.ok}` +
            (result.ok
              ? ` v=${result.version} applied=${JSON.stringify(result.applied ?? null)}`
              : ` code=${result.code} ${result.message ?? ''}`),
        );
      }
      if (!result.ok) {
        setTabError(targetSessionId, apiErrorMessage(result, translator, t('app.error.command')));
        void resyncProjection(targetSessionId);
        return result;
      }
      if (result.applied && result.applied.length > 0) {
        const applied = result.applied;
        setWorkspace((current) =>
          patchTabProjection(current, targetSessionId, (projection) =>
            applied.reduce(
              (next, entry) => patchItem(next, entry.id, entry.values as Partial<ItemDto>),
              projection,
            ),
          ),
        );
      }
      return result;
    },
    [resyncProjection, setTabError, setWorkspace, t, translator],
  );

  const updateProjection = useCallback(
    (patch: (projection: ProjectionDto) => ProjectionDto, sessionId?: string): void => {
      const targetSessionId = sessionId ?? stateRef.current.activeSessionId;
      if (targetSessionId === null) return;
      setWorkspace((current) => patchTabProjection(current, targetSessionId, patch));
    },
    [setWorkspace],
  );

  const updateTabUiFor = useCallback(
    (sessionId: string, patch: TabUiPatch): void => {
      setWorkspace((current) => {
        const tab = current.tabs.get(sessionId);
        if (!tab) return current;
        return patchTabUi(current, sessionId, resolveTabUiPatch(tab.ui, patch));
      });
    },
    [setWorkspace],
  );

  const updateUi = useCallback(
    (patch: Partial<TabUiState>): void => {
      const sessionId = stateRef.current.activeSessionId;
      if (sessionId === null) return;
      updateTabUiFor(sessionId, patch);
    },
    [updateTabUiFor],
  );

  const [uiPersister] = useState(() =>
    createTabUiPersister({ tabs: () => stateRef.current.tabs, delayMs: UI_PERSIST_MS }),
  );

  useEffect(() => {
    uiPersister.schedule();
  }, [state.tabs, uiPersister]);

  useEffect(() => {
    window.addEventListener('pagehide', uiPersister.flush);
    return () => {
      window.removeEventListener('pagehide', uiPersister.flush);
      uiPersister.flush();
    };
  }, [uiPersister]);

  const markSessionClipboard = useCallback(
    (sessionId: string): void => {
      setWorkspace((current) => markClipboard(current, sessionId));
    },
    [setWorkspace],
  );

  const undo = useCallback(async (): Promise<void> => {
    const sessionId = stateRef.current.activeSessionId;
    if (sessionId === null) return;
    const result = await window.api.undo(sessionId);
    if (!stateRef.current.tabs.has(sessionId)) return;
    if (!result.ok)
      setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.undo')));
    else
      setWorkspace((current) => updateTab(current, sessionId, { status: t('app.status.undone') }));
  }, [setTabError, setWorkspace, t, translator]);

  const redo = useCallback(async (): Promise<void> => {
    const sessionId = stateRef.current.activeSessionId;
    if (sessionId === null) return;
    const result = await window.api.redo(sessionId);
    if (!stateRef.current.tabs.has(sessionId)) return;
    if (!result.ok)
      setTabError(sessionId, apiErrorMessage(result, translator, t('app.error.redo')));
    else
      setWorkspace((current) => updateTab(current, sessionId, { status: t('app.status.redone') }));
  }, [setTabError, setWorkspace, t, translator]);

  const activeTab = state.activeSessionId ? (state.tabs.get(state.activeSessionId) ?? null) : null;

  const ui = activeTab?.ui ?? EMPTY_TAB_UI;

  const doc = useMemo<OpenDocument | null>(() => {
    if (!activeTab) return null;
    return {
      sessionId: activeTab.sessionId,
      path: activeTab.path,
      projection: activeTab.projection,
    };
  }, [activeTab]);

  const tabs = useMemo(
    () =>
      state.order.flatMap((sessionId) => {
        const tab = state.tabs.get(sessionId);
        return tab ? [tab] : [];
      }),
    [state],
  );

  useEffect(() => {
    setCompletionMeta(activeTab?.projection.meta ?? null);
  }, [activeTab?.projection]);

  useEffect(() => {
    document.title = formatWindowTitle(activeTab?.path ?? null, activeTab?.dirty ?? false);
  }, [activeTab?.path, activeTab?.dirty]);

  return {
    doc,
    tabs,
    activeSessionId: state.activeSessionId,
    ui,
    hasBackend,
    status: busyLabel ?? activeTab?.status ?? workspaceStatus,
    error: workspaceError ?? activeTab?.error ?? null,
    dirty: activeTab?.dirty ?? false,
    hasClipboard: activeTab?.hasClipboard ?? false,
    conflict: activeTab?.conflict ?? null,
    fileMissing: activeTab?.fileMissing ?? null,
    busy,
    reloads: activeTab?.reloads ?? 0,
    recents,
    pendingIntent,
    setStatus,
    setError,
    sendCommand,
    updateProjection,
    updateUi,
    updateTabUi: updateTabUiFor,
    markClipboard: markSessionClipboard,
    open,
    openPath,
    openPaths,
    createNew,
    save,
    overwriteConflict,
    saveAs,
    close,
    closeTab: requestCloseTab,
    closeTabs: requestCloseTabs,
    activateTab: activate,
    cycleTab: cycle,
    moveTab: move,
    moveActiveTab: moveActive,
    reloadFromDisk,
    refreshRecents,
    resolvePending,
    undo,
    redo,
  };
}
