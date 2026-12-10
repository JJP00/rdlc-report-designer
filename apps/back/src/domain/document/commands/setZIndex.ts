import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetZIndexCommand = Extract<RdlcCommand, { cmd: 'setZIndex' }>;

export function applySetZIndex(
  ctx: CommandContext,
  command: SetZIndexCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  if (command.zIndex < 0) {
    if (!node.parent) {
      return left(CommandRejectedError.of('itemHasNoContainer', { id: command.id }));
    }
    sendToBack(node, command.zIndex);
    return right({ snapshotOut: true });
  }

  writeZIndex(node, command.zIndex);
  return right({
    applied: [{ id: command.id, values: { zIndex: command.zIndex } }],
  });
}

function sendToBack(node: RdlcNode, requested: number): void {
  const parent = node.parent!;
  const delta = -requested;

  for (const sibling of parent.children()) {
    if (sibling.equals(node)) continue;
    const zIndex = sibling.child('ZIndex');
    if (zIndex) {
      zIndex.setText(String((Number.parseInt(zIndex.text() ?? '', 10) || 0) + delta));
      continue;
    }
    insertCanonical(sibling, 'ZIndex', sibling.createElement('ZIndex', String(delta)));
  }

  writeZIndex(node, 0);
}

function writeZIndex(node: RdlcNode, value: number): void {
  const existing = node.child('ZIndex');

  if (value === 0) {
    existing?.remove();
    return;
  }

  if (existing) {
    if (existing.text() !== String(value)) existing.setText(String(value));
    return;
  }

  insertCanonical(node, 'ZIndex', node.createElement('ZIndex', String(value)));
}
