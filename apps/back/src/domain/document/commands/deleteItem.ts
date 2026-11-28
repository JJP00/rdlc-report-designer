import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { pruneEmptyReportItems } from './nodeChanges.js';

export type DeleteItemCommand = Extract<RdlcCommand, { cmd: 'deleteItem' }>;

/** Elimina el elemento. */
export function applyDeleteItem(
  ctx: CommandContext,
  command: DeleteItemCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const container = node.parent;
  if (!container) {
    return left(CommandRejectedError.of('itemHasNoContainer', { id: command.id }));
  }

  node.remove();
  pruneEmptyReportItems(container);

  return right({});
}
