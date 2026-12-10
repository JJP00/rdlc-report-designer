import type { LintFindingDto, ProjectionDto } from '@rdlc-designer/contracts';
import { useEffect, useRef, useState } from 'react';

export const LINT_DEBOUNCE_MS = 600;

export interface UseLintFindingsOptions {
  sessionId: string | null;
  projection: ProjectionDto | null;
  enabled: boolean;
}

export function useLintFindings({
  sessionId,
  projection,
  enabled,
}: UseLintFindingsOptions): LintFindingDto[] {
  const [result, setResult] = useState<{ sessionId: string; findings: LintFindingDto[] } | null>(
    null,
  );
  const lastSession = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || sessionId === null || projection === null) return;

    const delay = lastSession.current === sessionId ? LINT_DEBOUNCE_MS : 0;
    lastSession.current = sessionId;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      void requestLint(sessionId).then((findings) => {
        if (!cancelled) setResult({ sessionId, findings });
      });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, sessionId, projection]);

  return result !== null && result.sessionId === sessionId ? result.findings : [];
}

async function requestLint(sessionId: string): Promise<LintFindingDto[]> {
  try {
    const response = await window.api.lint(sessionId);
    return response?.ok === true && Array.isArray(response.findings) ? response.findings : [];
  } catch {
    return [];
  }
}
