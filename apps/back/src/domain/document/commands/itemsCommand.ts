import type { BatchableCommand, RdlcCommand } from '@rdlc-designer/contracts';
import { right, type Either } from '../../../shared/either.js';
import type { DomainError } from '../../../shared/domainError.js';
import { readLength } from '../geometry/geometry.js';
import type { DocumentIndex } from '../index/DocumentIndex.js';
import { movableRoots, selectionRoots } from '../selection/selectionRoots.js';
import { fromCm, toCm, type Length } from '../style/Length.js';
import { applyBatch } from './batch.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type ItemsCommand = Extract<
  RdlcCommand,
  { cmd: 'moveItems' | 'deleteItems' | 'duplicateItems' }
>;

interface ItemsOperation<C extends ItemsCommand> {
  targets: (index: DocumentIndex, ids: readonly string[]) => string[];
  onEach: (ctx: CommandContext, id: string, command: C) => BatchableCommand;
}

const OPERATIONS: {
  [Name in ItemsCommand['cmd']]: ItemsOperation<Extract<ItemsCommand, { cmd: Name }>>;
} = {
  moveItems: {
    targets: movableRoots,
    onEach: (ctx, id, { dx, dy }) => {
      const node = ctx.index.get(id);
      return {
        cmd: 'setLocation',
        id,
        top: shifted(node && readLength(node, 'Top'), dy),
        left: shifted(node && readLength(node, 'Left'), dx),
      };
    },
  },
  deleteItems: {
    targets: selectionRoots,
    onEach: (_ctx, id) => ({ cmd: 'deleteItem', id }),
  },
  duplicateItems: {
    targets: selectionRoots,
    onEach: (_ctx, id) => ({ cmd: 'duplicateItem', id }),
  },
};

export function applyItemsCommand(
  ctx: CommandContext,
  command: ItemsCommand,
): Either<DomainError, CommandOutcome> {
  const operation = OPERATIONS[command.cmd] as ItemsOperation<ItemsCommand>;
  const commands = operation
    .targets(ctx.index, command.ids)
    .map((id) => operation.onEach(ctx, id, command));
  const result = applyBatch(ctx, { cmd: 'batch', commands });
  if (command.cmd !== 'moveItems' || result.isLeft()) return result;
  return right({ applied: result.value.applied ?? [] });
}

function shifted(current: Length | undefined, delta: Length): Length {
  const moved = (current ? toCm(current) : 0) + toCm(delta);
  return fromCm(Math.max(0, Math.round(moved * 10000) / 10000));
}
