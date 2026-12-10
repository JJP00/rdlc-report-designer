import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { clampPosition, readLength, writeLength } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { growContainerToFit } from './growContainer.js';

export type SetLocationCommand = Extract<RdlcCommand, { cmd: 'setLocation' }>;

export function applySetLocation(
  ctx: CommandContext,
  command: SetLocationCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const width = readLength(node, 'Width') ?? { value: 0, unit: 'cm' };
  const height = readLength(node, 'Height') ?? { value: 0, unit: 'cm' };

  const bounds = ctx.index.boundsOf(command.id);
  const { top, left: clampedLeft } = clampPosition(
    command.top,
    command.left,
    width,
    height,
    bounds,
  );

  writeLength(node, 'Top', top);
  writeLength(node, 'Left', clampedLeft);

  const growth = growContainerToFit(node);

  return right({
    applied: [{ id: command.id, values: { top, left: clampedLeft } }, ...(growth ? [growth] : [])],
  });
}
