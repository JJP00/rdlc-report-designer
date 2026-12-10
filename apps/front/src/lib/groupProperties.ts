import type { RdlcCommand, TablixMemberDto } from '@rdlc-designer/contracts';
import type { VariableEntry } from './variables';

export interface GroupExpressionDraft {
  id: string;
  expression: string;
}

export interface GroupSortDraft {
  id: string;
  expression: string;
  direction: 'Ascending' | 'Descending';
}

export interface GroupPageBreakDraft {
  between: boolean;
  start: boolean;
  end: boolean;
}

export interface GroupPropertiesDraft {
  name: string;
  expressions: GroupExpressionDraft[];
  pageBreaks: GroupPageBreakDraft;
  sorting: GroupSortDraft[];
  hidden: boolean | string | null;
  toggleItem: string | null;
}

export function ensureExpression(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === '=') return null;
  return trimmed.startsWith('=') ? trimmed : `=${trimmed}`;
}

export function newExpressionDraft(expression: string): GroupExpressionDraft {
  return { id: crypto.randomUUID(), expression };
}

export function newSortDraft(): GroupSortDraft {
  return { id: crypto.randomUUID(), expression: '', direction: 'Ascending' };
}

export function groupPropertiesDraft(member: TablixMemberDto): GroupPropertiesDraft {
  return {
    name: member.name ?? '',
    expressions: [newExpressionDraft(member.expression ?? '')],
    pageBreaks: {
      between: member.pageBreaks?.includes('Between') ?? false,
      start: member.pageBreaks?.includes('Start') ?? false,
      end: member.pageBreaks?.includes('End') ?? false,
    },
    sorting: (member.sortExpressions ?? []).map((sort) => ({
      id: crypto.randomUUID(),
      expression: sort.value,
      direction: sort.direction ?? 'Ascending',
    })),
    hidden: member.hidden ?? null,
    toggleItem: member.toggleItem ?? null,
  };
}

export function groupPropertiesCommands(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
  before: GroupPropertiesDraft,
  after: GroupPropertiesDraft,
): RdlcCommand[] {
  const commands: RdlcCommand[] = [];

  if (after.name.trim() !== '' && after.name !== before.name) {
    commands.push({ cmd: 'setGroupName', id: tablixId, axis, path, name: after.name.trim() });
  }

  if (!sameExpressions(before.expressions, after.expressions)) {
    commands.push({
      cmd: 'setGroupExpressions',
      id: tablixId,
      axis,
      path,
      expressions: after.expressions.map((row) => row.expression),
    });
  }

  if (!samePageBreaks(before.pageBreaks, after.pageBreaks)) {
    commands.push({ cmd: 'setGroupPageBreaks', id: tablixId, axis, path, ...after.pageBreaks });
  }

  if (!sameSorting(before.sorting, after.sorting)) {
    commands.push({
      cmd: 'setGroupSorting',
      id: tablixId,
      axis,
      path,
      sorts: after.sorting.map((sort) => ({
        expression: sort.expression,
        direction: sort.direction,
      })),
    });
  }

  if (before.hidden !== after.hidden) {
    commands.push({ cmd: 'setMemberVisibility', id: tablixId, axis, path, hidden: after.hidden });
  }

  if (before.toggleItem !== after.toggleItem) {
    commands.push({
      cmd: 'setMemberToggleItem',
      id: tablixId,
      axis,
      path,
      item: after.toggleItem,
    });
  }

  return commands;
}

export function isGroupPropertiesValid(draft: GroupPropertiesDraft): boolean {
  return (
    draft.name.trim() !== '' &&
    draft.expressions.length > 0 &&
    draft.expressions.every((row) => isUsableExpression(row.expression)) &&
    draft.sorting.every((sort) => isUsableExpression(sort.expression))
  );
}

export function variableForExpression(
  entries: VariableEntry[],
  expression: string,
): VariableEntry | undefined {
  return entries.find((entry) => entry.expression === expression);
}

function isUsableExpression(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== '' && trimmed !== '=';
}

function sameExpressions(a: GroupExpressionDraft[], b: GroupExpressionDraft[]): boolean {
  return a.length === b.length && a.every((row, index) => row.expression === b[index]?.expression);
}

function samePageBreaks(a: GroupPageBreakDraft, b: GroupPageBreakDraft): boolean {
  return a.between === b.between && a.start === b.start && a.end === b.end;
}

function sameSorting(a: GroupSortDraft[], b: GroupSortDraft[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (sort, index) =>
        sort.expression === b[index]?.expression && sort.direction === b[index]?.direction,
    )
  );
}
