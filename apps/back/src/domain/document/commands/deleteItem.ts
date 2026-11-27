import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { pruneEmptyReportItems } from './nodeChanges.js';

export type DeleteItemCommand = Extract<RdlcCommand, { cmd: 'deleteItem' }>;

/**
 * Elimina el elemento. El inverso (`restoreNode`, interno) reinserta el mismo
 * subárbol en su sitio: no hace falta serializar nada.
 */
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

  const index = container.children().findIndex((sibling) => sibling.equals(node));
  node.remove();
  const pruned = pruneEmptyReportItems(container);

  // El undo va al revés: primero vuelve el contenedor y luego el item.
  return right({
    inverse: [{ cmd: 'restoreNode', node, container, index, name: command.id }, ...pruned],
  });
}
