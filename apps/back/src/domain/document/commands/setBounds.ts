import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { clampPosition, clampSize } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { growContainerToFit } from './growContainer.js';
import { writeLengthUndoable } from './nodeChanges.js';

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

  // El inverso devuelve el texto anterior de cada tag, no las medidas leídas:
  // reescribirlas cambiaría su formato y perdería las que no se saben leer. Los
  // tags que no existían (items en una celda) se quitan.
  const restoreBounds = [
    writeLengthUndoable(node, 'Top', position.top),
    writeLengthUndoable(node, 'Left', position.left),
    writeLengthUndoable(node, 'Width', size.width),
    writeLengthUndoable(node, 'Height', size.height),
  ];

  const growth = growContainerToFit(node);

  return right({
    inverse: [...restoreBounds, ...(growth?.inverse ?? [])],
    applied: [
      {
        id: command.id,
        values: { ...position, ...size },
      },
      ...(growth ? [growth.applied] : []),
    ],
  });
}
