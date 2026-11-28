import type { HierarchyNode } from './hierarchy';

export interface FlatNode {
  node: HierarchyNode;
  depth: number;
}

export interface SiblingSet {
  posInSet: number;
  setSize: number;
}

export function flattenVisible(
  nodes: HierarchyNode[],
  collapsed: ReadonlySet<string>,
  depth = 0,
  out: FlatNode[] = [],
): FlatNode[] {
  for (const node of nodes) {
    out.push({ node, depth });
    if (node.children.length > 0 && !collapsed.has(node.key)) {
      flattenVisible(node.children, collapsed, depth + 1, out);
    }
  }
  return out;
}

export function countNodes(nodes: HierarchyNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countNodes(node.children), 0);
}

export function siblingSets(nodes: HierarchyNode[]): Map<string, SiblingSet> {
  const sets = new Map<string, SiblingSet>();
  const walk = (level: HierarchyNode[]): void => {
    level.forEach((node, position) => {
      sets.set(node.key, { posInSet: position + 1, setSize: level.length });
      walk(node.children);
    });
  };
  walk(nodes);
  return sets;
}

export function indexOfKey(rows: readonly FlatNode[], key: string | null | undefined): number {
  if (!key) return -1;
  return rows.findIndex((row) => row.node.key === key);
}

export function nextVisibleIndex(
  rows: readonly FlatNode[],
  index: number,
  direction: 1 | -1,
): number {
  if (rows.length === 0) return -1;
  return Math.min(Math.max(index + direction, 0), rows.length - 1);
}

export function isExpandedAt(rows: readonly FlatNode[], index: number): boolean {
  const row = rows[index];
  const next = rows[index + 1];
  return Boolean(row && next && next.depth === row.depth + 1);
}

export function parentIndexOf(rows: readonly FlatNode[], index: number): number {
  const row = rows[index];
  if (!row) return -1;
  for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
    if (rows[candidate]!.depth < row.depth) return candidate;
  }
  return -1;
}

export type TreeKeyboardTarget =
  | { type: 'focus'; index: number }
  | { type: 'select'; index: number }
  | { type: 'expand'; key: string }
  | { type: 'collapse'; key: string };

export const TREE_KEYS: readonly string[] = [
  'ArrowDown',
  'ArrowUp',
  'ArrowRight',
  'ArrowLeft',
  'Home',
  'End',
  'Enter',
  ' ',
];

export function treeKeyboardTarget(
  rows: readonly FlatNode[],
  index: number,
  key: string,
): TreeKeyboardTarget | null {
  const row = rows[index];
  if (!row) return null;
  switch (key) {
    case 'ArrowDown':
      return { type: 'focus', index: nextVisibleIndex(rows, index, 1) };
    case 'ArrowUp':
      return { type: 'focus', index: nextVisibleIndex(rows, index, -1) };
    case 'Home':
      return { type: 'focus', index: 0 };
    case 'End':
      return { type: 'focus', index: rows.length - 1 };
    case 'ArrowRight':
      if (row.node.children.length === 0) return null;
      return isExpandedAt(rows, index)
        ? { type: 'focus', index: index + 1 }
        : { type: 'expand', key: row.node.key };
    case 'ArrowLeft': {
      if (isExpandedAt(rows, index)) return { type: 'collapse', key: row.node.key };
      const parent = parentIndexOf(rows, index);
      return parent >= 0 ? { type: 'focus', index: parent } : null;
    }
    case 'Enter':
    case ' ':
      return { type: 'select', index };
    default:
      return null;
  }
}
