import type { TabState } from './workspace';

export interface ClosingTab {
  sessionId: string;
  path: string;
}

export type PendingIntent =
  | { kind: 'close'; sessionId: string; path: string }
  | { kind: 'windowClose'; sessionId: string; path: string }
  | { kind: 'windowCloseAll'; tabs: readonly ClosingTab[] }
  | { kind: 'closeMany'; tabs: readonly ClosingTab[]; targets: readonly string[] };

export type PendingResolution = 'save' | 'discard' | 'cancel';

export type WindowClosePlan = { kind: 'confirm' } | { kind: 'intent'; intent: PendingIntent };

export function dirtyClosingTabs(tabs: readonly TabState[]): ClosingTab[] {
  return tabs
    .filter((tab) => tab.dirty)
    .map((tab) => ({ sessionId: tab.sessionId, path: tab.path }));
}

export function planWindowClose(tabs: readonly TabState[]): WindowClosePlan {
  const dirty = dirtyClosingTabs(tabs);
  if (dirty.length === 0) return { kind: 'confirm' };
  if (dirty.length === 1) {
    const only = dirty[0]!;
    return {
      kind: 'intent',
      intent: { kind: 'windowClose', sessionId: only.sessionId, path: only.path },
    };
  }
  return { kind: 'intent', intent: { kind: 'windowCloseAll', tabs: dirty } };
}

export async function saveAfterInFlight(
  pending: Promise<boolean> | undefined,
  isDirty: () => boolean,
  saveOne: () => Promise<boolean>,
): Promise<boolean> {
  if (pending !== undefined) {
    let ok: boolean;
    try {
      ok = await pending;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    if (!isDirty()) return true;
  }
  return saveOne();
}

export type SaveAllOutcome = { ok: true } | { ok: false; failed: ClosingTab };

export async function saveTabsInOrder(
  tabs: readonly ClosingTab[],
  isOpen: (sessionId: string) => boolean,
  saveOne: (sessionId: string) => Promise<boolean>,
): Promise<SaveAllOutcome> {
  for (const tab of tabs) {
    if (!isOpen(tab.sessionId)) continue;
    const saved = await saveOne(tab.sessionId);
    if (!saved) return { ok: false, failed: tab };
  }
  return { ok: true };
}
