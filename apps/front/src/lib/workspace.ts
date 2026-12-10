import { createTranslator, type Translator } from '@rdlc-designer/i18n';
import type {
  ConflictDetectedEvent,
  DirtyChangedEvent,
  DocumentChangedEvent,
  ExternalReloadFailedEvent,
  FileMissingChangedEvent,
  ListedSession,
  ProjectionDto,
  SavedEvent,
  SessionClosedEvent,
} from '@rdlc-designer/contracts';
import type { SelectedCell } from './tablix';

export interface TabUiState {
  selectedId: string | null;
  selectedIds: string[];
  selectedCell: SelectedCell | null;
  zoom: number;
  showVariables: boolean;
  showHierarchy: boolean;
}

export interface TabState {
  sessionId: string;
  path: string;
  projection: ProjectionDto;
  dirty: boolean;
  conflict: string | null;
  fileMissing: string | null;
  status: string;
  error: string | null;
  reloads: number;
  hasClipboard: boolean;
  ui: TabUiState;
}

export interface WorkspaceState {
  tabs: Map<string, TabState>;
  order: string[];
  activeSessionId: string | null;
}

type T = Translator['t'];

const defaultT: T = createTranslator('es').t;

export const IDLE_STATUS = defaultT('app.status.idle');
export const RELOADED_STATUS = defaultT('app.status.reloaded');

export function createTabUiState(): TabUiState {
  return {
    selectedId: null,
    selectedIds: [],
    selectedCell: null,
    zoom: 0.6,
    showVariables: false,
    showHierarchy: false,
  };
}

export const EMPTY_TAB_UI: TabUiState = Object.freeze(createTabUiState());

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameExtras(
  a: readonly { row: number; col: number }[] | undefined,
  b: readonly { row: number; col: number }[] | undefined,
): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every((cell, index) => cell.row === right[index]?.row && cell.col === right[index]?.col)
  );
}

export function sameTabUi(a: TabUiState, b: TabUiState): boolean {
  if (a === b) return true;
  return (
    a.selectedId === b.selectedId &&
    sameStringList(a.selectedIds, b.selectedIds) &&
    sameSelectedCell(a.selectedCell, b.selectedCell) &&
    a.zoom === b.zoom &&
    a.showVariables === b.showVariables &&
    a.showHierarchy === b.showHierarchy
  );
}

function sameSelectedCell(a: SelectedCell | null, b: SelectedCell | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.row === b.row &&
    a.col === b.col &&
    a.endRow === b.endRow &&
    a.endCol === b.endCol &&
    sameExtras(a.extra, b.extra)
  );
}

export function updateTabUi(
  state: WorkspaceState,
  sessionId: string,
  patch: Partial<TabUiState>,
): WorkspaceState {
  const tab = state.tabs.get(sessionId);
  if (!tab) return state;
  const ui: TabUiState = { ...tab.ui, ...patch };
  if (sameTabUi(tab.ui, ui)) return state;
  return updateTab(state, sessionId, { ui });
}

export type TabUiPatch = Partial<TabUiState> | ((ui: TabUiState) => Partial<TabUiState>);

export function resolveTabUiPatch(ui: TabUiState, patch: TabUiPatch): Partial<TabUiState> {
  return typeof patch === 'function' ? patch(ui) : patch;
}

export function openedStatus(path: string, t: T = defaultT): string {
  return t('app.status.opened', { path });
}

export function createdStatus(path: string, t: T = defaultT): string {
  return t('app.status.created', { path });
}

export function recoveredStatus(path: string, t: T = defaultT): string {
  return t('app.status.recovered', { path });
}

export interface CreateTabInput {
  sessionId: string;
  path: string;
  projection: ProjectionDto;
  dirty?: boolean;
  status?: string;
}

export function createTab(input: CreateTabInput): TabState {
  return {
    sessionId: input.sessionId,
    path: input.path,
    projection: input.projection,
    dirty: input.dirty ?? false,
    conflict: null,
    fileMissing: null,
    status: input.status ?? IDLE_STATUS,
    error: null,
    reloads: 0,
    hasClipboard: false,
    ui: createTabUiState(),
  };
}

export function createWorkspace(): WorkspaceState {
  return { tabs: new Map(), order: [], activeSessionId: null };
}

export function isCaseInsensitivePathPlatform(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.userAgent !== 'string') return true;
  const userAgent = navigator.userAgent;
  if (userAgent === '') return true;
  if (/node\.js/i.test(userAgent)) return true;
  return /windows/i.test(userAgent);
}

export function normalizePath(
  path: string,
  caseInsensitive = isCaseInsensitivePathPlatform(),
): string {
  const collapsed = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const trimmed =
    collapsed.length > 1 && collapsed.endsWith('/') ? collapsed.slice(0, -1) : collapsed;
  return caseInsensitive ? trimmed.toLowerCase() : trimmed;
}

export function findTabByPath(
  state: WorkspaceState,
  path: string,
  caseInsensitive = isCaseInsensitivePathPlatform(),
): string | undefined {
  const wanted = normalizePath(path, caseInsensitive);
  return state.order.find((sessionId) => {
    const tab = state.tabs.get(sessionId);
    return tab !== undefined && normalizePath(tab.path, caseInsensitive) === wanted;
  });
}

export function openTab(state: WorkspaceState, tab: TabState): WorkspaceState {
  const existingSession = state.tabs.get(tab.sessionId);
  if (existingSession) {
    return activateTab(
      updateTab(state, tab.sessionId, {
        path: tab.path,
        projection: tab.projection,
        dirty: tab.dirty,
      }),
      tab.sessionId,
    );
  }
  const existingPath = findTabByPath(state, tab.path);
  if (existingPath !== undefined) return activateTab(state, existingPath);

  const tabs = new Map(state.tabs);
  tabs.set(tab.sessionId, tab);
  return {
    tabs,
    order: [...state.order, tab.sessionId],
    activeSessionId: tab.sessionId,
  };
}

export function activateTab(state: WorkspaceState, sessionId: string): WorkspaceState {
  if (state.activeSessionId === sessionId || !state.tabs.has(sessionId)) return state;
  return { tabs: state.tabs, order: state.order, activeSessionId: sessionId };
}

export function removeTab(state: WorkspaceState, sessionId: string): WorkspaceState {
  const index = state.order.indexOf(sessionId);
  if (index < 0) return state;

  const order = state.order.filter((id) => id !== sessionId);
  const tabs = new Map(state.tabs);
  tabs.delete(sessionId);

  let activeSessionId = state.activeSessionId;
  if (activeSessionId === sessionId) {
    activeSessionId = order[index] ?? order[index - 1] ?? null;
  }
  return { tabs, order, activeSessionId };
}

export function updateTab(
  state: WorkspaceState,
  sessionId: string,
  patch: Partial<TabState>,
): WorkspaceState {
  const tab = state.tabs.get(sessionId);
  if (!tab) return state;
  const tabs = new Map(state.tabs);
  tabs.set(sessionId, { ...tab, ...patch });
  return { tabs, order: state.order, activeSessionId: state.activeSessionId };
}

export function markClipboard(state: WorkspaceState, sessionId: string): WorkspaceState {
  return updateTab(state, sessionId, { hasClipboard: true });
}

export function patchTabProjection(
  state: WorkspaceState,
  sessionId: string,
  patch: (projection: ProjectionDto) => ProjectionDto,
): WorkspaceState {
  const tab = state.tabs.get(sessionId);
  if (!tab) return state;
  return updateTab(state, sessionId, { projection: patch(tab.projection) });
}

export function cycleTab(state: WorkspaceState, direction: 1 | -1): WorkspaceState {
  if (state.activeSessionId === null || state.order.length === 0) return state;
  const index = state.order.indexOf(state.activeSessionId);
  if (index < 0) return state;
  const next = (index + direction + state.order.length) % state.order.length;
  const nextId = state.order[next];
  return nextId === undefined ? state : activateTab(state, nextId);
}

export type CloseScope = 'self' | 'saved' | 'all' | 'others' | 'right';

export function closeTargets(state: WorkspaceState, scope: CloseScope, anchorId: string): string[] {
  const index = state.order.indexOf(anchorId);
  switch (scope) {
    case 'self':
      return index < 0 ? [] : [anchorId];
    case 'saved':
      return state.order.filter((id) => state.tabs.get(id)?.dirty === false);
    case 'all':
      return [...state.order];
    case 'others':
      return index < 0 ? [] : state.order.filter((id) => id !== anchorId);
    case 'right':
      return index < 0 ? [] : state.order.slice(index + 1);
  }
}

export function moveTab(state: WorkspaceState, sessionId: string, toIndex: number): WorkspaceState {
  const from = state.order.indexOf(sessionId);
  if (from < 0) return state;
  const target = Math.max(0, Math.min(state.order.length - 1, toIndex));
  if (target === from) return state;
  const order = [...state.order];
  order.splice(from, 1);
  order.splice(target, 0, sessionId);
  return { ...state, order };
}

export function adoptSessions(
  state: WorkspaceState,
  sessions: readonly ListedSession[],
  restoreUi?: (sessionId: string) => TabUiState | undefined,
  t: T = defaultT,
): WorkspaceState {
  if (sessions.length === 0) return state;
  const tabs = new Map(state.tabs);
  const order = [...state.order];
  for (const session of sessions) {
    if (tabs.has(session.sessionId)) continue;
    const created = createTab({
      sessionId: session.sessionId,
      path: session.filePath,
      projection: session.projection,
      dirty: session.dirty,
      status: recoveredStatus(session.filePath, t),
    });
    tabs.set(session.sessionId, {
      ...created,
      fileMissing: session.missing ? session.filePath : null,
      ui: restoreUi?.(session.sessionId) ?? created.ui,
    });
    order.push(session.sessionId);
  }
  const last = sessions[sessions.length - 1];
  return {
    tabs,
    order,
    activeSessionId: last ? last.sessionId : state.activeSessionId,
  };
}

export function applyDocumentChanged(
  state: WorkspaceState,
  event: DocumentChangedEvent,
  t: T = defaultT,
): WorkspaceState {
  const tab = state.tabs.get(event.sessionId);
  if (!tab) return state;

  let next = state;
  if (event.projection.version >= tab.projection.version) {
    next = updateTab(next, event.sessionId, { projection: event.projection });
  }
  if (event.reason === 'external') {
    next = updateTab(next, event.sessionId, {
      conflict: null,
      reloads: tab.reloads + 1,
      status: t('app.status.reloaded'),
      hasClipboard: false,
    });
  }
  return next;
}

export function isSavedStatus(status: string, t: T = defaultT): boolean {
  return status.startsWith(t('app.status.savedPrefix'));
}

export const EMPTY_STATUS = '';

export function applyDirtyChanged(
  state: WorkspaceState,
  event: DirtyChangedEvent,
  t: T = defaultT,
): WorkspaceState {
  const tab = state.tabs.get(event.sessionId);
  if (tab && event.dirty && isSavedStatus(tab.status, t)) {
    return updateTab(state, event.sessionId, { dirty: true, status: EMPTY_STATUS });
  }
  return updateTab(state, event.sessionId, { dirty: event.dirty });
}

export function expireStatus(
  state: WorkspaceState,
  sessionId: string,
  message: string,
): WorkspaceState {
  const tab = state.tabs.get(sessionId);
  return tab?.status === message ? updateTab(state, sessionId, { status: EMPTY_STATUS }) : state;
}

export function applyConflictDetected(
  state: WorkspaceState,
  event: ConflictDetectedEvent,
  t: T = defaultT,
): WorkspaceState {
  return updateTab(state, event.sessionId, {
    conflict: event.filePath,
    status: t('app.status.conflict'),
  });
}

export function applySavedEvent(state: WorkspaceState, event: SavedEvent): WorkspaceState {
  return updateTab(state, event.sessionId, {
    path: event.path,
    conflict: null,
    fileMissing: null,
  });
}

export function applyFileMissingChanged(
  state: WorkspaceState,
  event: FileMissingChangedEvent,
): WorkspaceState {
  return updateTab(state, event.sessionId, {
    fileMissing: event.missing ? event.filePath : null,
  });
}

export function applyExternalReloadFailed(
  state: WorkspaceState,
  event: ExternalReloadFailedEvent,
  t: T = defaultT,
): WorkspaceState {
  return updateTab(state, event.sessionId, {
    conflict: null,
    status:
      event.reason === 'unsupportedSchema'
        ? t('app.status.reloadUnsupportedSchema')
        : t('app.status.reloadUnreadable'),
  });
}

export function applySessionClosed(
  state: WorkspaceState,
  event: SessionClosedEvent,
): WorkspaceState {
  return removeTab(state, event.sessionId);
}
