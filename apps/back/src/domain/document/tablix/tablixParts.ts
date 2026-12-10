import type { RdlcNode } from '../tree/RdlcNode.js';

export function tablixColumns(tablix: RdlcNode): RdlcNode[] {
  return tablix.child('TablixBody')?.child('TablixColumns')?.children('TablixColumn') ?? [];
}

export function tablixRows(tablix: RdlcNode): RdlcNode[] {
  return tablix.child('TablixBody')?.child('TablixRows')?.children('TablixRow') ?? [];
}

export function tablixCells(row: RdlcNode): RdlcNode[] {
  return row.child('TablixCells')?.children('TablixCell') ?? [];
}

export function cellSpan(cell: RdlcNode, tag: 'ColSpan' | 'RowSpan'): number {
  const raw = cell.child('CellContents')?.child(tag)?.text();
  const value = raw ? Number.parseInt(raw, 10) : 1;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

const CELL_METADATA = ['ColSpan', 'RowSpan', 'Height'];

export function cellContent(contents: RdlcNode | undefined): RdlcNode | undefined {
  return contents?.children().find((child) => !CELL_METADATA.includes(child.tagName));
}

export interface PositionedCell {
  cell: RdlcNode;
  index: number;
  col: number;
  colSpan: number;
  rowSpan: number;
  placeholder: boolean;
}

export function usesSlotCells(
  row: RdlcNode,
  columnCount: number,
  covered?: readonly boolean[],
): boolean {
  const cells = tablixCells(row);
  if (cells.length !== columnCount) return false;
  let total = 0;
  for (const cell of cells) total += cellSpan(cell, 'ColSpan');
  return total !== columnCount || covered?.some(Boolean) === true;
}

export function rowSpanCoverage(
  rows: RdlcNode[],
  rowIndex: number,
  columnCount: number,
): boolean[] {
  const covered = new Array<boolean>(columnCount).fill(false);
  for (let index = 0; index < rowIndex; index += 1) {
    const row = rows[index];
    if (!row) continue;
    for (const entry of positionedCells(row, columnCount)) {
      if (entry.placeholder || entry.rowSpan <= 1 || index + entry.rowSpan <= rowIndex) continue;
      for (let column = entry.col; column < entry.col + entry.colSpan; column += 1) {
        if (column < columnCount) covered[column] = true;
      }
    }
  }
  return covered;
}

export function positionedCells(
  row: RdlcNode,
  columnCount?: number,
  covered?: readonly boolean[],
): PositionedCell[] {
  const cells = tablixCells(row);
  const spans = cells.map((cell) => cellSpan(cell, 'ColSpan'));
  const total = spans.reduce((acc, span) => acc + span, 0);
  const bySlot =
    columnCount !== undefined &&
    cells.length === columnCount &&
    (total !== columnCount || covered?.some(Boolean) === true);

  const result: PositionedCell[] = [];
  let coveredUntil = 0;
  let col = 0;
  cells.forEach((cell, index) => {
    const colSpan = spans[index]!;
    const rowSpan = cellSpan(cell, 'RowSpan');
    if (bySlot) {
      const placeholder = index < coveredUntil;
      result.push({ cell, index, col: index, colSpan, rowSpan, placeholder });
      if (!placeholder) coveredUntil = index + colSpan;
      return;
    }
    result.push({ cell, index, col, colSpan, rowSpan, placeholder: false });
    col += colSpan;
  });
  return result;
}

export function cellStartColumns(row: RdlcNode): number[] {
  return positionedCells(row).map((entry) => entry.col);
}

export function memberChildren(container: RdlcNode): RdlcNode[] {
  return container.children('TablixMember');
}

export function tablixHierarchy(tablix: RdlcNode, axis: 'row' | 'column'): RdlcNode | undefined {
  const hierarchy = axis === 'row' ? 'TablixRowHierarchy' : 'TablixColumnHierarchy';
  return tablix.child(hierarchy)?.child('TablixMembers');
}

export function memberAt(root: RdlcNode, path: number[]): RdlcNode | undefined {
  let container: RdlcNode | undefined = root;
  let member: RdlcNode | undefined;

  for (const index of path) {
    if (!container) return undefined;
    member = memberChildren(container)[index];
    if (!member) return undefined;
    container = member.child('TablixMembers');
  }

  return member;
}

export function leafCount(member: RdlcNode): number {
  const sub = member.child('TablixMembers');
  if (!sub) return 1;
  return memberChildren(sub).reduce((acc, child) => acc + leafCount(child), 0);
}

export interface LeafRef {
  member: RdlcNode;
  container: RdlcNode;
  index: number;
}

export type MemberRef = LeafRef;

export function memberChainAt(
  hierarchy: RdlcNode | undefined,
  leaf: number,
): MemberRef[] | undefined {
  const root = hierarchy?.child('TablixMembers');
  if (!root || leaf < 0) return undefined;

  let remaining = leaf;
  const chain: MemberRef[] = [];
  const walk = (container: RdlcNode): boolean => {
    const children = memberChildren(container);
    for (let index = 0; index < children.length; index += 1) {
      const member = children[index]!;
      chain.push({ member, container, index });
      const sub = member.child('TablixMembers');
      if (sub) {
        if (walk(sub)) return true;
      } else if (remaining === 0) {
        return true;
      } else {
        remaining -= 1;
      }
      chain.pop();
    }
    return false;
  };

  return walk(root) ? chain : undefined;
}

export function memberLeafRange(
  hierarchy: RdlcNode | undefined,
  target: RdlcNode,
): { start: number; end: number } | undefined {
  const root = hierarchy?.child('TablixMembers');
  if (!root) return undefined;

  let leaf = 0;
  let found: { start: number; end: number } | undefined;
  const walk = (container: RdlcNode): void => {
    for (const member of memberChildren(container)) {
      if (found) return;
      if (member.equals(target)) {
        found = { start: leaf, end: leaf + leafCount(member) - 1 };
        return;
      }
      const nested = member.child('TablixMembers');
      if (nested) walk(nested);
      else leaf += 1;
    }
  };

  walk(root);
  return found;
}

export function leafAt(hierarchy: RdlcNode | undefined, leaf: number): LeafRef | undefined {
  const root = hierarchy?.child('TablixMembers');
  if (!root || leaf < 0) return undefined;

  let remaining = leaf;
  let found: LeafRef | undefined;
  const walk = (container: RdlcNode): void => {
    const children = memberChildren(container);
    for (let index = 0; index < children.length; index += 1) {
      if (found) return;
      const member = children[index]!;
      const sub = member.child('TablixMembers');
      if (sub) walk(sub);
      else if (remaining === 0) found = { member, container, index };
      else remaining -= 1;
    }
  };
  walk(root);
  return found;
}

export function leafInsertionPoint(
  members: RdlcNode,
  leaf: number,
): { container: RdlcNode; index: number } {
  const children = memberChildren(members);
  let offset = 0;
  for (let index = 0; index < children.length; index += 1) {
    const member = children[index]!;
    const count = leafCount(member);
    if (leaf < offset + count) {
      const sub = member.child('TablixMembers');
      if (sub) return leafInsertionPoint(sub, leaf - offset);
      return { container: members, index };
    }
    offset += count;
  }
  return { container: members, index: children.length };
}

export function totalLeaves(members: RdlcNode | undefined): number {
  if (!members) return 0;
  return memberChildren(members).reduce((acc, child) => acc + leafCount(child), 0);
}
