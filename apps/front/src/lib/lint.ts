import type { LintFindingDto } from '@rdlc-designer/contracts';
import type { MessageParams } from '@rdlc-designer/i18n';

export type LintSeverity = LintFindingDto['severity'];

const SEVERITY_RANK: Record<LintSeverity, number> = { error: 0, warning: 1, hint: 2 };

export const LINT_SEVERITY_KEYS = {
  error: 'lint.severity.error',
  warning: 'lint.severity.warning',
  hint: 'lint.severity.hint',
} as const satisfies Record<LintSeverity, string>;

export function sortLintFindings(findings: readonly LintFindingDto[]): LintFindingDto[] {
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.finding.severity] - SEVERITY_RANK[b.finding.severity] || a.index - b.index,
    )
    .map(({ finding }) => finding);
}

export function withLintKeys(
  findings: readonly LintFindingDto[],
): { key: string; finding: LintFindingDto }[] {
  const seen = new Map<string, number>();
  return findings.map((finding) => {
    const base = JSON.stringify([
      finding.rule,
      finding.itemId ?? null,
      finding.location ?? null,
      finding.params ?? null,
    ]);
    const repeat = seen.get(base) ?? 0;
    seen.set(base, repeat + 1);
    return { key: `${base}#${repeat}`, finding };
  });
}

export interface LintCounts {
  error: number;
  warning: number;
  hint: number;
}

export function countLintSeverities(findings: readonly LintFindingDto[]): LintCounts {
  const counts: LintCounts = { error: 0, warning: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function lintMessage(
  finding: LintFindingDto,
  translate: (key: string, params?: MessageParams) => string | undefined,
): string {
  try {
    return translate(`lint.rule.${finding.rule}`, finding.params) ?? finding.rule;
  } catch {
    return finding.rule;
  }
}
