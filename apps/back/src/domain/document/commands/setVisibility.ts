import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetVisibilityCommand = Extract<RdlcCommand, { cmd: 'setVisibility' }>;

export function applySetVisibility(
  ctx: CommandContext,
  command: SetVisibilityCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  if (command.hidden === null) {
    clearHidden(node);
    return right({ applied: [{ id: command.id, values: {} }] });
  }

  const value = visibilityValue(command.hidden);
  if (value.isLeft()) return left(value.value);

  writeHidden(node, value.value);
  return right({
    applied: [{ id: command.id, values: { hidden: command.hidden } }],
  });
}

export function visibilityValue(hidden: boolean | string): Either<DomainError, string> {
  const value = typeof hidden === 'boolean' ? String(hidden) : hidden;
  if (value.trim() === '') {
    return left(CommandRejectedError.of('visibilityExpressionEmpty'));
  }
  return right(value);
}

export function writeHidden(node: RdlcNode, value: string): void {
  const visibility = childOrCreate(node, 'Visibility');
  const hidden = visibility.child('Hidden');

  if (hidden) {
    hidden.setText(value);
    return;
  }

  const created = visibility.createElement('Hidden', value);
  const toggle = visibility.child('ToggleItem');
  if (toggle) visibility.insertBefore(created, toggle);
  else visibility.appendChild(created);
}

export function clearHidden(node: RdlcNode): void {
  const visibility = node.child('Visibility');
  const hidden = visibility?.child('Hidden');
  if (!visibility || !hidden) return;

  if (visibility.child('ToggleItem')) hidden.remove();
  else visibility.remove();
}
