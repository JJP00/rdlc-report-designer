import type { RdlcNode } from '../../document/tree/RdlcNode.js';
import { collectExpressions } from '../expressions.js';
import type { LintFinding } from '../types.js';

export interface UnbalancedBracket {
  kind: 'unclosed' | 'unexpected';
  char: string;
  index: number;
}

const PAIR = new Map<string, string>([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);
const OPENERS = new Set(['(', '[', '{']);

function scanVb(source: string): UnbalancedBracket[] {
  const findings: UnbalancedBracket[] = [];
  const stack: { char: string; index: number }[] = [];

  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);

    if (ch === '"') {
      let j = i + 1;
      let closed = false;
      while (j < source.length && source.charAt(j) !== '\n' && source.charAt(j) !== '\r') {
        if (source.charAt(j) === '"') {
          if (source.charAt(j + 1) === '"') {
            j += 2;
            continue;
          }
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) findings.push({ kind: 'unclosed', char: '"', index: i });
      i = closed ? j + 1 : j;
      continue;
    }

    if (ch === "'") {
      const eol = source.slice(i).search(/[\r\n]/);
      if (eol === -1) break;
      i += eol;
      continue;
    }

    if (OPENERS.has(ch)) {
      stack.push({ char: ch, index: i });
    } else if (PAIR.has(ch)) {
      const top = stack.at(-1);
      if (top !== undefined && top.char === PAIR.get(ch)) {
        stack.pop();
      } else {
        findings.push({ kind: 'unexpected', char: ch, index: i });
      }
    }

    i++;
  }

  for (const open of stack) {
    findings.push({ kind: 'unclosed', char: open.char, index: open.index });
  }

  return findings.sort((a, b) => a.index - b.index);
}

export function findUnbalancedBrackets(source: string): UnbalancedBracket[] {
  return scanVb(source);
}

export function findUnbalancedBracketsInCode(source: string): UnbalancedBracket[] {
  return scanVb(source);
}

export function lintBracketsInExpression(
  source: string,
  ctx: { itemId?: string; location: string },
): LintFinding[] {
  if (!source.trimStart().startsWith('=')) return [];

  return findUnbalancedBrackets(source).map((b) => ({
    rule: 'unbalancedBracket',
    severity: 'error',
    ...(ctx.itemId !== undefined ? { itemId: ctx.itemId } : {}),
    location: ctx.location,
    params: { char: b.char, index: b.index },
  }));
}

export function lintUnbalancedBrackets(root: RdlcNode): LintFinding[] {
  const findings: LintFinding[] = [];

  for (const site of collectExpressions(root)) {
    findings.push(
      ...lintBracketsInExpression(site.source, {
        ...(site.itemId !== undefined ? { itemId: site.itemId } : {}),
        location: site.location,
      }),
    );
  }

  const code = root.child('Code')?.text() ?? '';
  for (const bracket of findUnbalancedBracketsInCode(code)) {
    findings.push({
      rule: 'unbalancedBracket',
      severity: 'error',
      location: 'Code',
      params: { char: bracket.char, index: bracket.index },
    });
  }

  return findings;
}
