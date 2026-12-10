import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createDeferredCommit } from '@/lib/deferredColor';
import { toHexColor } from '@/lib/style';

export interface DeferredColor {
  color: string;
  change: (value: string) => void;
}

export function useDeferredColor(
  value: string | undefined,
  fallback: string,
  commit: (color: string) => void,
  delay = 250,
): DeferredColor {
  const [draft, setDraft] = useState<string | null>(null);
  const commitRef = useRef(commit);
  const scheduledCommitRef = useRef<((color: string) => void) | null>(null);

  useEffect(() => {
    commitRef.current = commit;
  });

  const scheduler = useMemo(
    () =>
      createDeferredCommit(delay, (next) => {
        setDraft(null);
        const target = scheduledCommitRef.current ?? commitRef.current;
        scheduledCommitRef.current = null;
        target(next);
      }),
    [delay],
  );

  useEffect(() => () => scheduler.flush(), [scheduler]);

  const change = useCallback(
    (next: string): void => {
      scheduledCommitRef.current = commitRef.current;
      setDraft(next);
      scheduler.schedule(next.toUpperCase());
    },
    [scheduler],
  );

  return { color: draft ?? toHexColor(value, fallback), change };
}
