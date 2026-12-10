export type LintSeverity = 'error' | 'warning' | 'hint';

export interface LintFinding {
  rule: string;
  severity: LintSeverity;
  itemId?: string;
  location?: string;
  params?: Record<string, string | number>;
}
