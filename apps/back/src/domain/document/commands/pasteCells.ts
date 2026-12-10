import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { readLength, writeLength } from '../geometry/geometry.js';
import { fromCm, toCm, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { insertCloneAt } from './cloneInsert.js';
import type { InsertCellClonesCommand } from './internal.js';
import {
  positionedCells,
  rowSpanCoverage,
  tablixColumns,
  tablixRows,
  usesSlotCells,
  type PositionedCell,
} from '../tablix/tablixParts.js';

export interface CellClipboardEntry {
  dRow: number;
  dCol: number;
  source: RdlcNode;
}

const NON_ITEM_TAGS = new Set(['ColSpan', 'RowSpan', 'Height']);

interface CellAnchor {
  row: number;
  entry: PositionedCell;
}

function anchorAt(
  rows: RdlcNode[],
  columnCount: number,
  row: number,
  col: number,
): CellAnchor | undefined {
  if (row < 0 || row >= rows.length || col < 0 || col >= columnCount) return undefined;
  for (let source = row; source >= 0; source -= 1) {
    const covered = rowSpanCoverage(rows, source, columnCount);
    const slot = usesSlotCells(rows[source]!, columnCount, covered);
    for (const entry of positionedCells(rows[source]!, columnCount, covered)) {
      if (entry.placeholder || (slot && covered[entry.col])) continue;
      const coversCol = entry.col <= col && col < entry.col + entry.colSpan;
      if (coversCol && source + entry.rowSpan > row) return { row: source, entry };
    }
  }
  return undefined;
}

function contentItems(cell: RdlcNode): RdlcNode[] {
  return (
    cell
      .child('CellContents')
      ?.children()
      .filter((child) => !NON_ITEM_TAGS.has(child.tagName)) ?? []
  );
}

export function copyCellContents(
  ctx: CommandContext,
  id: string,
  cells: readonly { row: number; col: number }[],
): Either<DomainError, CellClipboardEntry[]> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));
  if (tablix.tagName !== 'Tablix') return left(CommandRejectedError.of('notATablix', { id }));

  const rows = tablixRows(tablix);
  const columnCount = tablixColumns(tablix).length;

  const row0 = Math.min(...cells.map((cell) => cell.row));
  const col0 = Math.min(...cells.map((cell) => cell.col));

  const entries: CellClipboardEntry[] = [];
  const seen: CellAnchor[] = [];
  for (const { row, col } of cells) {
    const anchor = anchorAt(rows, columnCount, row, col);
    if (!anchor) return left(CommandRejectedError.of('cellMissing', { id, row, col }));

    if (seen.some((other) => other.entry.cell.equals(anchor.entry.cell))) continue;
    seen.push(anchor);

    const item = contentItems(anchor.entry.cell)[0];
    if (!item) continue;
    entries.push({ dRow: row - row0, dCol: col - col0, source: item.clone() });
  }
  return right(entries);
}

export function applyInsertCellClones(
  ctx: CommandContext,
  command: InsertCellClonesCommand,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(command.id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id: command.id }));
  if (tablix.tagName !== 'Tablix') {
    return left(CommandRejectedError.of('notATablix', { id: command.id }));
  }

  const rows = tablixRows(tablix);
  const columns = tablixColumns(tablix);
  const columnCount = columns.length;

  if (!anchorAt(rows, columnCount, command.row, command.col)) {
    return left(
      CommandRejectedError.of('cellMissing', {
        id: command.id,
        row: command.row,
        col: command.col,
      }),
    );
  }

  const plan: { anchor: CellAnchor; source: RdlcNode }[] = [];
  for (const entry of command.entries) {
    const anchor = anchorAt(rows, columnCount, command.row + entry.dRow, command.col + entry.dCol);
    if (!anchor) continue;
    if (plan.some((planned) => planned.anchor.entry.cell.equals(anchor.entry.cell))) continue;
    plan.push({ anchor, source: entry.source });
  }

  const total = command.entries.length;
  if (plan.length === 0) return left(CommandRejectedError.of('pasteCellsNothingFits'));

  const taken = new Set<string>();

  for (const { anchor, source } of plan) {
    const { entry } = anchor;
    let contents = entry.cell.child('CellContents');
    if (!contents) {
      contents = entry.cell.createElement('CellContents');
      entry.cell.insertChildAt(contents, 0);
    }

    for (const previous of contentItems(entry.cell)) previous.remove();

    const { clone } = insertCloneAt(ctx, contents, source, 0, undefined, taken);
    fitToCell(clone, cellBox(rows, columns, anchor));
  }

  return right({ snapshotOut: true, cells: { done: plan.length, total } });
}

function fitToCell(clone: RdlcNode, box: { width: Length; height: Length } | undefined): void {
  if (clone.tagName === 'Textbox') {
    for (const tag of ['Top', 'Left', 'Width', 'Height']) clone.child(tag)?.remove();
    return;
  }
  const zero: Length = { value: 0, unit: 'cm' };
  writeLength(clone, 'Top', zero);
  writeLength(clone, 'Left', zero);
  if (box) {
    writeLength(clone, 'Width', box.width);
    writeLength(clone, 'Height', box.height);
  }
}

function cellBox(
  rows: RdlcNode[],
  columns: RdlcNode[],
  anchor: CellAnchor,
): { width: Length; height: Length } | undefined {
  const { entry } = anchor;
  const widths = columns
    .slice(entry.col, entry.col + entry.colSpan)
    .map((column) => readLength(column, 'Width'));
  const heights = rows
    .slice(anchor.row, anchor.row + entry.rowSpan)
    .map((row) => readLength(row, 'Height'));
  if (widths.some((value) => !value) || heights.some((value) => !value)) return undefined;
  return { width: sumLengths(widths as Length[]), height: sumLengths(heights as Length[]) };
}

function sumLengths(lengths: Length[]): Length {
  const total = lengths.reduce((acc, length) => acc + toCm(length), 0);
  return fromCm(total, lengths[0]?.unit ?? 'cm');
}
