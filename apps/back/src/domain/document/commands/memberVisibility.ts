import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { insertAfterTags } from './nodeChanges.js';
import { clearHidden, visibilityValue, writeHidden } from './setVisibility.js';
import { memberAt, tablixHierarchy } from '../tablix/tablixParts.js';

export type SetMemberVisibilityCommand = Extract<RdlcCommand, { cmd: 'setMemberVisibility' }>;
export type SetMemberToggleItemCommand = Extract<RdlcCommand, { cmd: 'setMemberToggleItem' }>;

export function applySetMemberVisibility(
  ctx: CommandContext,
  command: SetMemberVisibilityCommand,
): Either<DomainError, CommandOutcome> {
  const found = findMember(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const member = found.value;

  if (command.hidden === null) {
    clearHidden(member);
  } else {
    const value = visibilityValue(command.hidden);
    if (value.isLeft()) return left(value.value);
    writeHidden(member, value.value);
  }

  return right({ snapshotOut: true });
}

export function applySetMemberToggleItem(
  ctx: CommandContext,
  command: SetMemberToggleItemCommand,
): Either<DomainError, CommandOutcome> {
  const found = findMember(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const member = found.value;

  const item = command.item?.trim() ?? '';
  const visibility = member.child('Visibility');

  if (item === '') {
    const toggle = visibility?.child('ToggleItem');
    if (!visibility || !toggle) return right({});
    toggle.remove();
    if (visibility.children().length === 0) visibility.remove();
    return right({ snapshotOut: true });
  }

  if (!visibility) {
    const created = member.createElement('Visibility');
    created.appendChild(created.createElement('ToggleItem', item));
    insertAfterTags(member, created, [
      'TablixHeader',
      'TablixMembers',
      'CustomProperties',
      'FixedData',
    ]);
    return right({ snapshotOut: true });
  }

  const existing = visibility.child('ToggleItem');
  if (existing) {
    if (existing.text() === item) return right({});
    existing.setText(item);
    return right({ snapshotOut: true });
  }

  visibility.appendChild(visibility.createElement('ToggleItem', item));
  return right({ snapshotOut: true });
}

export function findMember(
  ctx: CommandContext,
  id: string,
  axis: 'row' | 'column',
  path: number[],
): Either<DomainError, RdlcNode> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));

  const root = tablixHierarchy(tablix, axis);
  if (!root) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'tablixHasNoRowHierarchy' : 'tablixHasNoColumnHierarchy',
        { id },
      ),
    );
  }

  const member = memberAt(root, path);
  if (!member) {
    return left(
      CommandRejectedError.of(axis === 'row' ? 'rowPathMissing' : 'columnPathMissing', {
        path: path.join('.'),
        id,
      }),
    );
  }

  return right(member);
}
