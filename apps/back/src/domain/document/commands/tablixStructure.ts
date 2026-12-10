import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { formatLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { nextItemName } from './insertItem.js';
import { insertAfterTags } from './nodeChanges.js';
import {
  leafAt,
  leafInsertionPoint,
  memberChainAt,
  memberLeafRange,
  positionedCells,
  rowSpanCoverage,
  tablixCells,
  tablixColumns,
  tablixRows,
  usesSlotCells,
  type MemberRef,
  type PositionedCell,
} from '../tablix/tablixParts.js';

export type AddRowCommand = Extract<RdlcCommand, { cmd: 'addRow' }>;
export type DeleteRowCommand = Extract<RdlcCommand, { cmd: 'deleteRow' }>;
export type AddColumnCommand = Extract<RdlcCommand, { cmd: 'addColumn' }>;
export type DeleteColumnCommand = Extract<RdlcCommand, { cmd: 'deleteColumn' }>;
export type DeleteRowsCommand = Extract<RdlcCommand, { cmd: 'deleteRows' }>;
export type DeleteColumnsCommand = Extract<RdlcCommand, { cmd: 'deleteColumns' }>;
export type MergeCellsCommand = Extract<RdlcCommand, { cmd: 'mergeCells' }>;
export type UnmergeCellsCommand = Extract<RdlcCommand, { cmd: 'unmergeCells' }>;

const DEFAULT_ROW_HEIGHT: Length = { value: 0.5, unit: 'cm' };
const DEFAULT_COLUMN_WIDTH: Length = { value: 2, unit: 'cm' };

export type AddRowOutsideGroupCommand = Extract<RdlcCommand, { cmd: 'addRowOutsideGroup' }>;
export type AddRowInsideGroupCommand = Extract<RdlcCommand, { cmd: 'addRowInsideGroup' }>;

interface RowInsertPlan {
  row: number;
  member: { container: RdlcNode; index: number };
}

export type AddTotalRowCommand = Extract<RdlcCommand, { cmd: 'addTotalRow' }>;

export function applyAddRow(
  ctx: CommandContext,
  command: AddRowCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, members } = parts.value;

  if (command.row > rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  return performAddRow(
    ctx,
    parts.value,
    {
      row: command.row,
      member: leafInsertionPoint(members, command.row),
    },
    command.height,
    command.where === 'below' ? 'previous' : 'next',
  );
}

function groupedRow(
  ctx: CommandContext,
  id: string,
  row: number,
): Either<DomainError, { parts: TablixParts; leaf: MemberRef; group: MemberRef }> {
  const parts = tablixParts(ctx, id);
  if (parts.isLeft()) return left(parts.value);

  if (row >= parts.value.rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id, row }));
  }

  const chain = memberChainAt(parts.value.hierarchy, row);
  if (!chain || chain.length === 0) {
    return left(CommandRejectedError.of('rowHierarchyMemberMissing', { id, row }));
  }

  const group = [...chain].reverse().find((ref) => ref.member.child('Group'));
  if (!group) {
    return left(CommandRejectedError.of('rowNotInAGroup'));
  }

  return right({ parts: parts.value, leaf: chain[chain.length - 1]!, group });
}

export function applyAddRowOutsideGroup(
  ctx: CommandContext,
  command: AddRowOutsideGroupCommand,
): Either<DomainError, CommandOutcome> {
  const found = groupedRow(ctx, command.id, command.row);
  if (found.isLeft()) return left(found.value);
  const { parts, group } = found.value;

  const range = memberLeafRange(parts.hierarchy, group.member);
  if (!range) {
    return left(CommandRejectedError.of('groupLeafRangeMissing'));
  }

  const above = command.where === 'above';
  return performAddRow(
    ctx,
    parts,
    {
      row: above ? range.start : range.end + 1,
      member: { container: group.container, index: above ? group.index : group.index + 1 },
    },
    command.height,
    above ? 'next' : 'previous',
  );
}

export function applyAddRowInsideGroup(
  ctx: CommandContext,
  command: AddRowInsideGroupCommand,
): Either<DomainError, CommandOutcome> {
  const found = groupedRow(ctx, command.id, command.row);
  if (found.isLeft()) return left(found.value);
  const { parts, leaf, group } = found.value;

  const above = command.where === 'above';
  let member: RowInsertPlan['member'];

  if (group.member.equals(leaf.member)) {
    const members = group.member.createElement('TablixMembers');
    members.appendChild(members.createElement('TablixMember'));
    insertAfterTags(group.member, members, ['Group', 'SortExpressions', 'TablixHeader']);
    member = { container: members, index: above ? 0 : 1 };
  } else {
    member = {
      container: leaf.container,
      index: above ? leaf.index : leaf.index + 1,
    };
  }

  return performAddRow(
    ctx,
    parts,
    { row: above ? command.row : command.row + 1, member },
    command.height,
    above ? 'next' : 'previous',
  );
}

export function applyAddTotalRow(
  ctx: CommandContext,
  command: AddTotalRowCommand,
): Either<DomainError, CommandOutcome> {
  const found = groupedRow(ctx, command.id, command.row);
  if (found.isLeft()) return left(found.value);
  const { parts, group } = found.value;
  const { rows, hierarchy, columns } = parts;

  const range = memberLeafRange(hierarchy, group.member);
  if (!range) {
    return left(CommandRejectedError.of('groupLeafRangeMissing'));
  }

  const textFor = totalExpressions(ctx.root, rows, columns.length, range, group.member);

  const above = command.where === 'above';
  return performAddRow(
    ctx,
    parts,
    {
      row: above ? range.start : range.end + 1,
      member: { container: group.container, index: above ? group.index : group.index + 1 },
    },
    command.height,
    above ? 'next' : 'previous',
    textFor,
  );
}

function totalExpressions(
  root: RdlcNode,
  rows: RdlcNode[],
  columnCount: number,
  range: { start: number; end: number },
  groupMember: RdlcNode,
): (column: number) => string | undefined {
  const name = groupMember.child('Group')?.attribute('Name');
  const scope = name ? `, "${name}"` : '';
  const summed = collectSummedFields(root);
  const byColumn: (string | undefined)[] = [];

  for (let column = 0; column < columnCount; column += 1) {
    const field = detailFieldAt(rows, range, column, columnCount);
    if (field === undefined) {
      byColumn.push(undefined);
      continue;
    }
    const aggregate = summed.has(field) ? 'Sum' : 'First';
    byColumn.push(`=${aggregate}(Fields!${field}.Value${scope})`);
  }

  return (column) => byColumn[column];
}

function detailFieldAt(
  rows: RdlcNode[],
  range: { start: number; end: number },
  column: number,
  columnCount: number,
): string | undefined {
  for (let index = range.end; index >= range.start; index -= 1) {
    const row = rows[index];
    if (!row) continue;
    const entry = positionedCells(row, columnCount).find(
      (cell) => !cell.placeholder && column >= cell.col && column < cell.col + cell.colSpan,
    );
    if (!entry) continue;
    const content = entry.cell
      .child('CellContents')
      ?.children()
      .find((child) => child.tagName !== 'ColSpan' && child.tagName !== 'RowSpan');
    const value = content
      ?.child('Paragraphs')
      ?.child('Paragraph')
      ?.child('TextRuns')
      ?.child('TextRun')
      ?.child('Value')
      ?.text();
    const field = value ? uniqueFieldReference(value) : undefined;
    if (field) return field;
  }
  return undefined;
}

function uniqueFieldReference(expression: string): string | undefined {
  if (!expression.startsWith('=')) return undefined;
  const refs = [...expression.matchAll(/Fields!([A-Za-z_]\w*)\.Value/g)].map((match) => match[1]!);
  if (refs.length === 0) return undefined;
  return new Set(refs).size === 1 ? refs[0] : undefined;
}

function collectSummedFields(root: RdlcNode): Set<string> {
  const fields = new Set<string>();
  const walk = (node: RdlcNode): void => {
    if (node.tagName === 'Value') {
      const text = node.text() ?? '';
      if (/\bSum\s*\(/.test(text)) {
        for (const match of text.matchAll(/Fields!([A-Za-z_]\w*)\.Value/g)) {
          fields.add(match[1]!);
        }
      }
    }
    for (const child of node.children()) walk(child);
  };
  walk(root);
  return fields;
}

function performAddRow(
  ctx: CommandContext,
  parts: TablixParts,
  plan: RowInsertPlan,
  height: Length | undefined,
  copyFrom: 'next' | 'previous',
  textFor?: (column: number) => string | undefined,
): Either<DomainError, CommandOutcome> {
  const { body, rowsContainer, columns, rows } = parts;

  if (plan.row > rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: parts.id, row: plan.row }));
  }

  const reference = neighborIndex(rows.length, plan.row, copyFrom);
  const formats = columns.map((_, column) =>
    reference === undefined ? undefined : formatSourceAt(rows, reference, column, columns.length),
  );

  const { covered, spanning } = coverByRowSpan(rows, plan.row, columns.length);
  if (covered.every(Boolean)) {
    return left(CommandRejectedError.of('rowCoveredByMergedCells'));
  }
  for (const entry of spanning) writeSpan(entry.cell, 'RowSpan', entry.rowSpan + 1);

  const row = body.createElement('TablixRow');
  row.appendChild(
    row.createElement(
      'Height',
      height ? formatLength(height) : referenceText(rows, reference, 'Height', DEFAULT_ROW_HEIGHT),
    ),
  );
  const cells = row.createElement('TablixCells');
  const takenNames = new Set<string>();
  for (let column = 0; column < columns.length; column += 1) {
    if (covered[column]) cells.appendChild(row.createElement('TablixCell'));
    else {
      cells.appendChild(
        createCellWithTextbox(ctx, row, takenNames, textFor?.(column), formats[column]),
      );
    }
  }
  row.appendChild(cells);
  rowsContainer.insertChildAt(row, plan.row);

  const member = plan.member.container.createElement('TablixMember');
  plan.member.container.insertChildAt(member, plan.member.index);

  return right({ snapshotOut: true });
}

export function applyDeleteRow(
  ctx: CommandContext,
  command: DeleteRowCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { columns, hierarchy, rows } = parts.value;

  if (rows.length <= 1) {
    return left(CommandRejectedError.of('tablixNeedsRow'));
  }
  if (command.row >= rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const row = rows[command.row]!;
  for (const entry of positionedCells(row, columns.length)) {
    if (entry.rowSpan > 1) {
      return left(CommandRejectedError.of('rowHasVerticalMerge'));
    }
  }

  const leaf = leafAt(hierarchy, command.row);
  if (!leaf) {
    return left(
      CommandRejectedError.of('rowHierarchyMemberMissing', {
        id: command.id,
        row: command.row,
      }),
    );
  }

  for (let index = 0; index < command.row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columns.length)) {
      if (entry.rowSpan <= 1 || index + entry.rowSpan <= command.row) continue;
      writeSpan(entry.cell, 'RowSpan', entry.rowSpan - 1);
    }
  }

  row.remove();
  leaf.member.remove();
  removeEmptyContainers(leaf.container);

  return right({ snapshotOut: true });
}

export function applyAddColumn(
  ctx: CommandContext,
  command: AddColumnCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { body, columns, columnsContainer, rows, columnMembers } = parts.value;

  if (command.column > columns.length) {
    return left(
      CommandRejectedError.of('columnOutOfTablix', { id: command.id, column: command.column }),
    );
  }

  const columnCount = columns.length;

  const takenNames = new Set<string>();
  const reference = neighborIndex(
    columnCount,
    command.column,
    command.where === 'right' ? 'previous' : 'next',
  );
  const formats = rows.map((_, rowIndex) =>
    reference === undefined ? undefined : formatSourceAt(rows, rowIndex, reference, columnCount),
  );
  const decisions = rows.map((row, rowIndex) => {
    const covered = rowSpanCoverage(rows, rowIndex, columnCount);
    return {
      slot: usesSlotCells(row, columnCount, covered),
      containing: positionedCells(row, columnCount, covered).find(
        (entry) =>
          !entry.placeholder &&
          entry.colSpan > 1 &&
          entry.col < command.column &&
          command.column < entry.col + entry.colSpan,
      ),
      underRowSpan: coveredAtColumn(rows, rowIndex, command.column, columnCount),
    };
  });
  rows.forEach((row, rowIndex) => {
    const { slot, containing, underRowSpan } = decisions[rowIndex]!;

    if (containing) {
      writeSpan(containing.cell, 'ColSpan', containing.colSpan + 1);
      if (slot) {
        const cells = row.child('TablixCells');
        if (cells) {
          const placeholder = row.createElement('TablixCell');
          cells.insertChildAt(placeholder, command.column);
        }
      }
      return;
    }

    if (underRowSpan) {
      if (slot) {
        const cells = row.child('TablixCells');
        if (cells) {
          const placeholder = row.createElement('TablixCell');
          cells.insertChildAt(placeholder, command.column);
        }
      }
      return;
    }
    const cells = row.child('TablixCells');
    if (!cells) return;
    const position = insertCellPosition(row, command.column, columnCount, slot);
    const cell = createCellWithTextbox(ctx, cells, takenNames, undefined, formats[rowIndex]);
    cells.insertChildAt(cell, position);
  });

  const column = body.createElement('TablixColumn');
  column.appendChild(
    column.createElement(
      'Width',
      command.width
        ? formatLength(command.width)
        : referenceText(columns, reference, 'Width', DEFAULT_COLUMN_WIDTH),
    ),
  );
  columnsContainer.insertChildAt(column, command.column);

  const point = leafInsertionPoint(columnMembers, command.column);
  const member = point.container.createElement('TablixMember');
  point.container.insertChildAt(member, point.index);

  return right({ snapshotOut: true });
}

export function applyDeleteColumn(
  ctx: CommandContext,
  command: DeleteColumnCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { columns, rows, columnHierarchy } = parts.value;

  if (columns.length <= 1) {
    return left(CommandRejectedError.of('tablixNeedsColumn'));
  }
  if (command.column >= columns.length) {
    return left(
      CommandRejectedError.of('columnOutOfTablix', { id: command.id, column: command.column }),
    );
  }

  const leaf = leafAt(columnHierarchy, command.column);
  if (!leaf) {
    return left(
      CommandRejectedError.of('columnHierarchyMemberMissing', {
        id: command.id,
        column: command.column,
      }),
    );
  }

  const columnCount = columns.length;
  const targets: { row: RdlcNode; entry: PositionedCell }[] = [];
  for (const row of rows) {
    const entry = cellCovering(row, command.column, columnCount);
    if (!entry) {
      return left(
        CommandRejectedError.of('gridDoesNotCoverColumn', {
          id: command.id,
          column: command.column,
        }),
      );
    }
    if (entry.colSpan === 1 && entry.rowSpan > 1) {
      return left(CommandRejectedError.of('columnHasVerticalMerge'));
    }
    targets.push({ row, entry });
  }

  for (const { row, entry } of targets) {
    const slot = usesSlotCells(row, columnCount);

    if (entry.colSpan === 1) {
      entry.cell.remove();
      continue;
    }

    writeSpan(entry.cell, 'ColSpan', entry.colSpan - 1);
    if (slot) {
      const cell =
        tablixCells(row)[
          entry.col === command.column ? entry.col + entry.colSpan - 1 : command.column
        ];
      cell?.remove();
    }
  }

  columns[command.column]!.remove();
  leaf.member.remove();
  removeEmptyContainers(leaf.container);

  return right({ snapshotOut: true });
}

export function applyDeleteRows(
  ctx: CommandContext,
  command: DeleteRowsCommand,
): Either<DomainError, CommandOutcome> {
  return deleteMany(
    ctx,
    [...command.rows].sort((a, b) => b - a),
    (context, row) => applyDeleteRow(context, { cmd: 'deleteRow', id: command.id, row }),
  );
}

export function applyDeleteColumns(
  ctx: CommandContext,
  command: DeleteColumnsCommand,
): Either<DomainError, CommandOutcome> {
  return deleteMany(
    ctx,
    [...command.columns].sort((a, b) => b - a),
    (context, column) =>
      applyDeleteColumn(context, { cmd: 'deleteColumn', id: command.id, column }),
  );
}

function deleteMany(
  ctx: CommandContext,
  indexes: number[],
  apply: (ctx: CommandContext, index: number) => Either<DomainError, CommandOutcome>,
): Either<DomainError, CommandOutcome> {
  for (const index of indexes) {
    const result = apply(ctx, index);
    if (result.isLeft()) return left(result.value);
  }
  return right({ snapshotOut: true });
}

export function applyMergeCells(
  ctx: CommandContext,
  command: MergeCellsCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, columns } = parts.value;
  const columnCount = columns.length;

  const { rowSpan, colSpan } = command;
  if (rowSpan > 1) {
    return left(CommandRejectedError.of('mergeNeedsSingleRow'));
  }
  if (colSpan <= 1) {
    return left(CommandRejectedError.of('mergeSingleCell'));
  }

  const row1 = command.row + rowSpan;
  const col1 = command.col + colSpan;
  if (row1 > rows.length || col1 > columns.length) {
    return left(CommandRejectedError.of('mergeOutOfTablix', { id: command.id }));
  }

  const anchor = positionedCells(rows[command.row]!, columnCount).find(
    (entry) => entry.col === command.col && !entry.placeholder,
  );
  if (!anchor) {
    return left(
      CommandRejectedError.of('cellMissing', {
        id: command.id,
        row: command.row,
        col: command.col,
      }),
    );
  }

  for (let row = command.row; row < row1; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      const inside = entry.col >= command.col && entry.col < col1;
      if (!inside) {
        if (
          entry.col < command.col &&
          row >= command.row &&
          entry.col + entry.colSpan > command.col
        ) {
          return left(CommandRejectedError.of('selectionCutsMergedCell'));
        }
        continue;
      }
      if (entry.col + entry.colSpan > col1 || row + entry.rowSpan > row1) {
        return left(CommandRejectedError.of('selectionCutsMergedCell'));
      }
      if (!entry.cell.equals(anchor.cell) && (entry.colSpan > 1 || entry.rowSpan > 1)) {
        return left(CommandRejectedError.of('selectionHasMergedCells'));
      }
    }
  }
  for (let row = 0; row < command.row; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      const reachesRow = row + entry.rowSpan > command.row;
      const overlapsCols = entry.col + entry.colSpan > command.col && entry.col < col1;
      if (reachesRow && overlapsCols) {
        return left(CommandRejectedError.of('selectionCrossesVerticalMerge'));
      }
    }
  }

  for (let row = command.row; row < row1; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      if (row === command.row && entry.cell.equals(anchor.cell)) continue;
      if (entry.col < command.col || entry.col >= col1) continue;
      if (entry.placeholder) continue;
      entry.cell.child('CellContents')?.remove();
    }
  }

  writeMergeSpan(anchor.cell, 'ColSpan', colSpan);
  writeMergeSpan(anchor.cell, 'RowSpan', rowSpan);

  return right({ snapshotOut: true });
}

export function applyUnmergeCells(
  ctx: CommandContext,
  command: UnmergeCellsCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, columns } = parts.value;
  const columnCount = columns.length;

  const row = rows[command.row];
  if (!row) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const entry = positionedCells(row, columnCount).find(
    (candidate) => candidate.col === command.col && !candidate.placeholder,
  );
  if (!entry) {
    return left(
      CommandRejectedError.of('cellMissing', {
        id: command.id,
        row: command.row,
        col: command.col,
      }),
    );
  }
  if (entry.colSpan === 1 && entry.rowSpan === 1) {
    return left(CommandRejectedError.of('cellNotMerged'));
  }

  const coverage: boolean[][] = [];
  for (let index = command.row; index < command.row + entry.rowSpan; index += 1) {
    coverage[index] = rowSpanCoverage(rows, index, columnCount);
  }
  const anchorSlot = usesSlotCells(row, columnCount, coverage[command.row]);
  entry.cell.child('CellContents')?.child('ColSpan')?.remove();
  entry.cell.child('CellContents')?.child('RowSpan')?.remove();

  const takenNames = new Set<string>();
  const format = cellTextbox(entry.cell);
  for (let index = command.row; index < command.row + entry.rowSpan; index += 1) {
    const target = rows[index];
    if (!target) continue;
    const cells = target.child('TablixCells');
    if (!cells) continue;
    const slot =
      index === command.row ? anchorSlot : usesSlotCells(target, columnCount, coverage[index]);
    for (let column = command.col; column < command.col + entry.colSpan; column += 1) {
      if (index === command.row && column === command.col) continue;
      if (slot) {
        const placeholder = tablixCells(target)[column];
        if (placeholder && !placeholder.child('CellContents')) {
          fillCellWithTextbox(ctx, placeholder, takenNames, format);
        }
        continue;
      }
      const position = insertCellPosition(target, column, columnCount, slot);
      const cell = createCellWithTextbox(ctx, cells, takenNames, undefined, format);
      cells.insertChildAt(cell, position);
    }
  }

  return right({ snapshotOut: true });
}

interface TablixParts {
  id: string;
  body: RdlcNode;
  rowsContainer: RdlcNode;
  columnsContainer: RdlcNode;
  columns: RdlcNode[];
  rows: RdlcNode[];
  hierarchy: RdlcNode;
  members: RdlcNode;
  columnHierarchy: RdlcNode;
  columnMembers: RdlcNode;
}

function tablixParts(ctx: CommandContext, id: string): Either<DomainError, TablixParts> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));

  const body = tablix.child('TablixBody');
  const rowsContainer = body?.child('TablixRows');
  const columnsContainer = body?.child('TablixColumns');
  const hierarchy = tablix.child('TablixRowHierarchy');
  const members = hierarchy?.child('TablixMembers');
  const columnHierarchy = tablix.child('TablixColumnHierarchy');
  const columnMembers = columnHierarchy?.child('TablixMembers');

  if (
    !body ||
    !rowsContainer ||
    !columnsContainer ||
    !columnsContainer.children('TablixColumn').length ||
    !hierarchy ||
    !members ||
    !columnHierarchy ||
    !columnMembers
  ) {
    return left(CommandRejectedError.of('tablixIncomplete', { id }));
  }

  return right({
    id,
    body,
    rowsContainer,
    columnsContainer,
    columns: tablixColumns(tablix),
    rows: tablixRows(tablix),
    hierarchy,
    members,
    columnHierarchy,
    columnMembers,
  });
}

function coverByRowSpan(
  rows: RdlcNode[],
  row: number,
  columnCount: number,
): { covered: boolean[]; spanning: PositionedCell[] } {
  const covered = new Array<boolean>(columnCount).fill(false);
  const spanning: PositionedCell[] = [];
  for (let index = 0; index < row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columnCount)) {
      if (entry.placeholder || entry.rowSpan <= 1 || index + entry.rowSpan <= row) continue;
      for (let column = entry.col; column < entry.col + entry.colSpan; column += 1) {
        covered[column] = true;
      }
      spanning.push(entry);
    }
  }
  return { covered, spanning };
}

function coveredAtColumn(
  rows: RdlcNode[],
  row: number,
  column: number,
  columnCount: number,
): boolean {
  for (let index = 0; index < row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columnCount)) {
      if (entry.placeholder || entry.rowSpan <= 1 || index + entry.rowSpan <= row) continue;
      if (entry.col < column && column < entry.col + entry.colSpan) return true;
    }
  }
  return false;
}

function cellCovering(
  row: RdlcNode,
  column: number,
  columnCount: number,
): PositionedCell | undefined {
  return positionedCells(row, columnCount).find(
    (entry) => !entry.placeholder && entry.col <= column && column < entry.col + entry.colSpan,
  );
}

function insertCellPosition(
  row: RdlcNode,
  column: number,
  columnCount: number,
  slot = usesSlotCells(row, columnCount),
): number {
  if (slot) return Math.min(column, tablixCells(row).length);
  const cells = positionedCells(row, columnCount);
  const index = cells.findIndex((entry) => entry.col >= column);
  return index === -1 ? tablixCells(row).length : cells[index]!.index;
}

function writeSpan(cell: RdlcNode, tag: 'ColSpan' | 'RowSpan', value: number): void {
  cell.child('CellContents')?.child(tag)?.setText(String(value));
}

function writeMergeSpan(cell: RdlcNode, tag: 'ColSpan' | 'RowSpan', value: number): void {
  const contents = cellContents(cell);
  const node = contents.child(tag);

  if (value <= 1) node?.remove();
  else if (node) node.setText(String(value));
  else contents.appendChild(contents.createElement(tag, String(value)));
}

function cellContents(cell: RdlcNode): RdlcNode {
  const existing = cell.child('CellContents');
  if (existing) return existing;
  const contents = cell.createElement('CellContents');
  cell.insertChildAt(contents, 0);
  return contents;
}

function createCellWithTextbox(
  ctx: CommandContext,
  parent: RdlcNode,
  taken: Set<string>,
  value?: string,
  format?: RdlcNode,
): RdlcNode {
  const cell = parent.createElement('TablixCell');
  cell.appendChild(contentsWithTextbox(ctx, cell, taken, value, format));
  return cell;
}

function fillCellWithTextbox(
  ctx: CommandContext,
  cell: RdlcNode,
  taken: Set<string>,
  format?: RdlcNode,
): void {
  cell.appendChild(contentsWithTextbox(ctx, cell, taken, undefined, format));
}

function contentsWithTextbox(
  ctx: CommandContext,
  parent: RdlcNode,
  taken: Set<string>,
  value?: string,
  format?: RdlcNode,
): RdlcNode {
  const contents = parent.createElement('CellContents');
  const name = nextItemName(ctx, 'textbox', taken);
  taken.add(name);
  contents.appendChild(emptyTextbox(contents, name, value, format));
  return contents;
}

function emptyTextbox(parent: RdlcNode, name: string, value?: string, format?: RdlcNode): RdlcNode {
  const textbox = parent.createElement('Textbox');
  textbox.setAttribute('Name', name);
  textbox.appendChild(textbox.createElement('CanGrow', 'true'));

  const paragraphs = textbox.createElement('Paragraphs');
  const paragraph = paragraphs.createElement('Paragraph');
  const runs = paragraph.createElement('TextRuns');
  const run = runs.createElement('TextRun');
  run.appendChild(run.createElement('Value', value ?? ''));
  runs.appendChild(run);
  paragraph.appendChild(runs);
  paragraphs.appendChild(paragraph);
  textbox.appendChild(paragraphs);
  if (format) copyTextboxFormat(format, textbox, paragraph, run);
  return textbox;
}

function copyTextboxFormat(
  source: RdlcNode,
  textbox: RdlcNode,
  paragraph: RdlcNode,
  run: RdlcNode,
): void {
  const sourceParagraph = source.child('Paragraphs')?.child('Paragraph');
  const sourceRun = sourceParagraph?.child('TextRuns')?.child('TextRun');

  const runStyle = sourceRun?.child('Style');
  if (runStyle) run.appendChild(runStyle.clone());
  const paragraphStyle = sourceParagraph?.child('Style');
  if (paragraphStyle) paragraph.appendChild(paragraphStyle.clone());
  const textboxStyle = source.child('Style');
  if (textboxStyle) textbox.appendChild(textboxStyle.clone());
}

function cellTextbox(cell: RdlcNode): RdlcNode | undefined {
  return cell.child('CellContents')?.child('Textbox');
}

function neighborIndex(
  count: number,
  index: number,
  side: 'next' | 'previous',
): number | undefined {
  const next = index < count ? index : undefined;
  const previous = index - 1 >= 0 && index - 1 < count ? index - 1 : undefined;
  return side === 'next' ? (next ?? previous) : (previous ?? next);
}

function formatSourceAt(
  rows: RdlcNode[],
  row: number,
  column: number,
  columnCount: number,
): RdlcNode | undefined {
  for (let index = row; index >= 0; index -= 1) {
    const current = rows[index];
    if (!current) continue;
    const covered = rowSpanCoverage(rows, index, columnCount);
    const entry = positionedCells(current, columnCount, covered).find(
      (candidate) =>
        !candidate.placeholder &&
        candidate.col <= column &&
        column < candidate.col + candidate.colSpan &&
        index + candidate.rowSpan > row,
    );
    if (!entry?.cell.child('CellContents')) continue;
    return cellTextbox(entry.cell);
  }
  return undefined;
}

function referenceText(
  nodes: RdlcNode[],
  reference: number | undefined,
  tag: string,
  fallback: Length,
): string {
  const neighbor = reference === undefined ? undefined : nodes[reference];
  return neighbor?.child(tag)?.text() ?? formatLength(fallback);
}

function removeEmptyContainers(container: RdlcNode): void {
  let current: RdlcNode | null = container;

  while (current) {
    const parent: RdlcNode | null = current.parent;
    if (!parent) break;
    if (parent.tagName === 'TablixRowHierarchy' || parent.tagName === 'TablixColumnHierarchy') {
      break;
    }
    if (current.tagName === 'TablixMembers') {
      if (current.children('TablixMember').length > 0) break;
    } else if (current.tagName === 'TablixMember') {
      if (current.child('TablixMembers')) break;
    } else {
      break;
    }
    current.remove();
    current = parent;
  }
}
