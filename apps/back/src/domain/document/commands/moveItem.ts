import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import { formatLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { ensureBandGeometry } from './bandGeometry.js';
import { growContainerToFit } from './growContainer.js';
import { claimSlot } from './insertItem.js';
import { pruneEmptyReportItems } from './nodeChanges.js';
import { resolveScope } from './scope.js';

export type MoveItemCommand = Extract<RdlcCommand, { cmd: 'moveItem' }>;

export function applyMoveItem(
  ctx: CommandContext,
  command: MoveItemCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const container = resolveScope(ctx, command.toScope);
  if (!container) {
    return left(CommandRejectedError.of('scopeContainerMissing'));
  }
  if (isSelfOrDescendant(container, node)) {
    return left(CommandRejectedError.of('moveIntoSelf'));
  }

  const source = node.parent;
  if (!source) return left(CommandRejectedError.of('itemHasNoContainer', { id: command.id }));
  let freedIndex: number | undefined;
  if (!source.equals(container)) {
    const slot = claimSlot(container, command.toScope);
    if (slot.isLeft()) return left(CommandRejectedError.of(slot.value));
    freedIndex = slot.value;
  }
  const sourceIndex = source.children().findIndex((child) => child.equals(node));

  if (command.toScope.kind === 'tablixCell') {
    node.child('Top')?.remove();
    node.child('Left')?.remove();
  } else {
    if (command.top) writePosition(node, 'Top', command.top);
    if (command.left) writePosition(node, 'Left', command.left);
    ensureBandGeometry(node, container, command.top, command.left);
  }

  let toIndex = freedIndex ?? command.toIndex;
  if (source.equals(container) && sourceIndex !== -1 && sourceIndex < toIndex) {
    toIndex -= 1;
  }
  node.remove();
  container.insertChildAt(node, toIndex);
  if (!source.equals(container)) pruneEmptyReportItems(source);

  const growth = command.toScope.kind === 'rectangle' ? growContainerToFit(node) : undefined;

  return right(growth ? { applied: [growth] } : {});
}

function isSelfOrDescendant(candidate: RdlcNode, node: RdlcNode): boolean {
  let current: RdlcNode | null = candidate;
  while (current) {
    if (current.equals(node)) return true;
    current = current.parent;
  }
  return false;
}

function writePosition(node: RdlcNode, tag: 'Top' | 'Left', length: Length): void {
  const formatted = formatLength(length);
  const existing = node.child(tag);
  if (existing) {
    if (existing.text() !== formatted) existing.setText(formatted);
    return;
  }
  insertCanonical(node, tag, node.createElement(tag, formatted));
}
