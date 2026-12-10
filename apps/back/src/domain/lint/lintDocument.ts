import type { RdlcNode } from '../document/tree/RdlcNode.js';
import { allElements, REPORT_ITEM_TAGS } from './expressions.js';
import { lintReportItemMissing } from './rules/reportItemMissing.js';
import { lintUnbalancedBrackets } from './rules/unbalancedBrackets.js';
import { lintUnknownFields } from './rules/unknownField.js';
import type { LintFinding, LintSeverity } from './types.js';

const RULES: readonly ((root: RdlcNode) => LintFinding[])[] = [
  lintUnbalancedBrackets,
  lintUnknownFields,
  lintReportItemMissing,
];

const SEVERITY_RANK: Record<LintSeverity, number> = { error: 0, warning: 1, hint: 2 };

export function lintDocument(root: RdlcNode): LintFinding[] {
  const positions = documentPositions(root);
  const findings = RULES.flatMap((rule) => rule(root));

  return findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      positionOf(a, positions) - positionOf(b, positions),
  );
}

interface DocumentPositions {
  items: Map<string, number>;
  code: number | undefined;
}

function documentPositions(root: RdlcNode): DocumentPositions {
  const items = new Map<string, number>();
  let code: number | undefined;
  allElements(root).forEach((node, index) => {
    if (node.tagName === 'Code') code ??= index;
    if (!REPORT_ITEM_TAGS.has(node.tagName)) return;
    const name = node.attribute('Name');
    if (name && !items.has(name)) items.set(name, index);
  });
  return { items, code };
}

function positionOf(finding: LintFinding, positions: DocumentPositions): number {
  let found: number | undefined;
  if (finding.itemId !== undefined) found = positions.items.get(finding.itemId);
  else if (finding.location === 'Code') found = positions.code;
  return found ?? Number.MAX_SAFE_INTEGER;
}
