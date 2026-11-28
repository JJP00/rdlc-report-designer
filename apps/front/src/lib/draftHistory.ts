import type { ParagraphDto } from '@rdlc-designer/contracts';

export interface DraftSnapshot {
  paragraphs: ParagraphDto[];
  text: string;
}

export interface DraftHistory {
  past: readonly DraftSnapshot[];
  present: DraftSnapshot;
  future: readonly DraftSnapshot[];
  burstKey: string | null;
  burstAt: number;
}

export const MAX_UNDO_STEPS = 200;
export const COALESCE_MS = 1000;

export function createHistory(initial: DraftSnapshot): DraftHistory {
  return { past: [], present: initial, future: [], burstKey: null, burstAt: 0 };
}

function sameSnapshot(a: DraftSnapshot, b: DraftSnapshot): boolean {
  if (a.text !== b.text) return false;
  return (
    a.paragraphs === b.paragraphs || JSON.stringify(a.paragraphs) === JSON.stringify(b.paragraphs)
  );
}

export function commit(
  history: DraftHistory,
  next: DraftSnapshot,
  options: { key?: string; now: number },
): DraftHistory {
  if (sameSnapshot(history.present, next)) return history;

  const key = options.key ?? null;
  const merges =
    key !== null &&
    key === history.burstKey &&
    options.now - history.burstAt <= COALESCE_MS &&
    history.past.length > 0;

  return {
    past: merges ? history.past : [...history.past, history.present].slice(-MAX_UNDO_STEPS),
    present: next,
    future: [],
    burstKey: key,
    burstAt: options.now,
  };
}

export function undo(history: DraftHistory): DraftHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    burstKey: null,
    burstAt: 0,
  };
}

export function redo(history: DraftHistory): DraftHistory {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: rest,
    burstKey: null,
    burstAt: 0,
  };
}

export function mapCaret(oldValue: string, newValue: string, caret: number): number {
  const at = Math.max(0, Math.min(caret, oldValue.length));
  const shortest = Math.min(oldValue.length, newValue.length);

  let prefix = 0;
  while (prefix < shortest && oldValue[prefix] === newValue[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    oldValue[oldValue.length - 1 - suffix] === newValue[newValue.length - 1 - suffix]
  ) {
    suffix++;
  }

  if (at < prefix) return at;
  if (at >= oldValue.length - suffix) return newValue.length - (oldValue.length - at);
  return newValue.length - suffix;
}
