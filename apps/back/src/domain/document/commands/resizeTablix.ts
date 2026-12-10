import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { readLength, writeLength } from '../geometry/geometry.js';
import { formatLength, fromCm, toCm, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import {
  positionedCells,
  tablixColumns,
  tablixHierarchy,
  tablixRows,
} from '../tablix/tablixParts.js';

export type ResizeColumnCommand = Extract<RdlcCommand, { cmd: 'resizeColumn' }>;
export type ResizeRowCommand = Extract<RdlcCommand, { cmd: 'resizeRow' }>;
export type ResizeTableCommand = Extract<RdlcCommand, { cmd: 'resizeTable' }>;

const MIN_CM = 0.05;

export function applyResizeColumn(
  ctx: CommandContext,
  command: ResizeColumnCommand,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(command.id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const column = tablixColumns(tablix)[command.column];
  if (!column) {
    return left(
      CommandRejectedError.of('tablixHasNoColumn', { id: command.id, column: command.column }),
    );
  }

  writeLength(column, 'Width', clampWidth(command.width));

  const columns = tablixColumns(tablix);
  syncColumnContents(tablix, command.column, columns);
  syncHeaderContents(tablix, 'column', columns, 'Width');

  return right({
    applied: [{ id: command.id, values: {} }],
    snapshotOut: true,
  });
}

export function applyResizeRow(
  ctx: CommandContext,
  command: ResizeRowCommand,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(command.id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const row = tablixRows(tablix)[command.row];
  if (!row) {
    return left(CommandRejectedError.of('tablixHasNoRow', { id: command.id, row: command.row }));
  }

  writeLength(row, 'Height', clampWidth(command.height));

  const rows = tablixRows(tablix);
  syncRowContents(tablix, command.row, rows);
  syncHeaderContents(tablix, 'row', rows, 'Height');

  return right({
    applied: [{ id: command.id, values: {} }],
    snapshotOut: true,
  });
}

export function applyResizeTable(
  ctx: CommandContext,
  command: ResizeTableCommand,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(command.id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const columns = tablixColumns(tablix);
  const rows = tablixRows(tablix);
  if (columns.length === 0 && rows.length === 0) {
    return left(CommandRejectedError.of('notATablix', { id: command.id }));
  }

  const applyPosition = (tag: 'Top' | 'Left', next: Length): void => {
    const current = tablix.child(tag);
    if (!needsWrite(current ? readLength(tablix, tag) : undefined, next)) return;
    writeLength(tablix, tag, next);
  };
  applyPosition('Top', command.top);
  applyPosition('Left', command.left);

  const previousColumns = columns.map((column) => readLength(column, 'Width') ?? ZERO);
  const previousRows = rows.map((row) => readLength(row, 'Height') ?? ZERO);
  const nextColumns = scaleToSum(previousColumns, command.width);
  const nextRows = scaleToSum(previousRows, command.height);

  columns.forEach((column, index) => writeLength(column, 'Width', nextColumns[index]!));
  rows.forEach((row, index) => writeLength(row, 'Height', nextRows[index]!));

  const declaredWidth = tablix.child('Width');
  const declaredHeight = tablix.child('Height');
  if (declaredWidth) declaredWidth.setText(formatLength(sum(nextColumns)));
  if (declaredHeight) declaredHeight.setText(formatLength(sum(nextRows)));

  syncAllCellContents(tablix, columns, rows);
  syncHeaderContents(tablix, 'column', columns, 'Width');
  syncHeaderContents(tablix, 'row', rows, 'Height');

  return right({
    applied: [{ id: command.id, values: {} }],
    snapshotOut: true,
  });
}

const ZERO: Length = { value: 0, unit: 'cm' };

function contentOf(holder: RdlcNode | undefined): RdlcNode | undefined {
  return holder
    ?.child('CellContents')
    ?.children()
    .find((child) => !['ColSpan', 'RowSpan', 'Height'].includes(child.tagName));
}

function syncContentLength(
  holder: RdlcNode | undefined,
  tag: 'Width' | 'Height',
  next: Length,
): void {
  const tagNode = contentOf(holder)?.child(tag);
  const nextText = formatLength(next);
  if (!tagNode || tagNode.text() === nextText) return;
  tagNode.setText(nextText);
}

function spanSum(nodes: RdlcNode[], start: number, span: number, tag: 'Width' | 'Height'): Length {
  let total = 0;
  for (let index = start; index < Math.min(start + span, nodes.length); index += 1) {
    total += toCm(readLength(nodes[index]!, tag) ?? ZERO);
  }
  return fromCm(total);
}

function syncColumnContents(tablix: RdlcNode, column: number, columns: RdlcNode[]): void {
  for (const row of tablixRows(tablix)) {
    for (const { cell, col, colSpan, placeholder } of positionedCells(row, columns.length)) {
      if (placeholder || column < col || col + colSpan <= column) continue;
      syncContentLength(cell, 'Width', spanSum(columns, col, colSpan, 'Width'));
    }
  }
}

function syncRowContents(tablix: RdlcNode, row: number, rows: RdlcNode[]): void {
  tablixRows(tablix).forEach((rowNode, rowIndex) => {
    for (const { cell, rowSpan } of positionedCells(rowNode)) {
      if (row < rowIndex || rowIndex + rowSpan <= row) continue;
      syncContentLength(cell, 'Height', spanSum(rows, rowIndex, rowSpan, 'Height'));
    }
  });
}

function syncAllCellContents(tablix: RdlcNode, columns: RdlcNode[], rows: RdlcNode[]): void {
  tablixRows(tablix).forEach((rowNode, rowIndex) => {
    for (const { cell, col, colSpan, rowSpan, placeholder } of positionedCells(
      rowNode,
      columns.length,
    )) {
      if (placeholder) continue;
      syncContentLength(cell, 'Width', spanSum(columns, col, colSpan, 'Width'));
      syncContentLength(cell, 'Height', spanSum(rows, rowIndex, rowSpan, 'Height'));
    }
  });
}

function syncHeaderContents(
  tablix: RdlcNode,
  axis: 'row' | 'column',
  gridNodes: RdlcNode[],
  tag: 'Width' | 'Height',
): void {
  const root = tablixHierarchy(tablix, axis);
  if (!root) return;
  let leaf = 0;
  const walk = (container: RdlcNode): void => {
    for (const member of container.children('TablixMember')) {
      const start = leaf;
      const nested = member.child('TablixMembers');
      if (nested) walk(nested);
      else leaf += 1;
      syncContentLength(
        member.child('TablixHeader'),
        tag,
        spanSum(gridNodes, start, leaf - start, tag),
      );
    }
  };
  walk(root);
}

function needsWrite(current: Length | undefined, next: Length): boolean {
  const nextCm = toCm(next);
  if (!current) return Math.abs(nextCm) > 1e-9;
  return Math.abs(toCm(current) - nextCm) > 1e-9;
}

export function scaleToSum(lengths: Length[], target: Length): Length[] {
  if (lengths.length === 0) return [];

  const targetCm = toCm(target);
  const currentCm = lengths.map(toCm);
  const total = currentCm.reduce((acc, value) => acc + value, 0);

  const scaled = lengths.map((_, index) => {
    if (index === lengths.length - 1) return fromCm(0);
    const share = total > 0 ? (currentCm[index]! / total) * targetCm : targetCm / lengths.length;
    return fromCm(Math.max(share, MIN_CM));
  });

  const used = scaled.reduce((acc, length) => acc + toCm(length), 0);
  scaled[scaled.length - 1] = fromCm(Math.max(targetCm - used, MIN_CM));
  return scaled;
}

function clampWidth(length: Length): Length {
  const cm = toCm(length);
  return cm < MIN_CM ? fromCm(MIN_CM) : length;
}

function sum(lengths: Length[]): Length {
  return fromCm(lengths.reduce((acc, length) => acc + toCm(length), 0));
}
