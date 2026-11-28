import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { clampPosition, clampSize, writeLength } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { growContainerToFit } from './growContainer.js';

export type SetBoundsCommand = Extract<RdlcCommand, { cmd: 'setBounds' }>;

/**
 * Mueve **y** redimensiona en un solo comando: es lo que necesitan los
 * tiradores de la selección (arrastrar una esquina cambia posición y tamaño) y
 * así el undo es un único paso. Normaliza como `setLocation` + `setSize`.
 */
export function applySetBounds(
  ctx: CommandContext,
  command: SetBoundsCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const bounds = ctx.index.boundsOf(command.id);
  // Primero la posición (la región manda) y luego el tamaño desde esa posición.
  const position = clampPosition(command.top, command.left, command.width, command.height, bounds);
  const size = clampSize(command.width, command.height, position.top, position.left, bounds);

  writeLength(node, 'Top', position.top);
  writeLength(node, 'Left', position.left);
  writeLength(node, 'Width', size.width);
  writeLength(node, 'Height', size.height);

  const growth = growContainerToFit(node);

  return right({
    applied: [
      {
        id: command.id,
        values: { ...position, ...size },
      },
      ...(growth ? [growth] : []),
    ],
  });
}
