import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate, insertCanonical } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetItemPageBreakCommand = Extract<RdlcCommand, { cmd: 'setItemPageBreak' }>;

/**
 * Salto de página **del item** (`<PageBreak><BreakLocation>`; Rectangle/Tablix,
 * los que BC usa). `None` o `null` quitan el bloque (es el valor por defecto).
 */
export function applySetItemPageBreak(
  ctx: CommandContext,
  command: SetItemPageBreakCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  if (command.breakLocation === null || command.breakLocation === 'None') {
    node.child('PageBreak')?.remove();
    return right({ applied: [{ id: command.id, values: { pageBreak: 'None' } }] });
  }

  const pageBreak = childOrCreate(node, 'PageBreak');
  const location = pageBreak.child('BreakLocation');

  if (!location) {
    const created = pageBreak.createElement('BreakLocation', command.breakLocation);
    insertCanonical(pageBreak, 'BreakLocation', created);
  } else if (location.text() !== command.breakLocation) {
    location.setText(command.breakLocation);
  }

  return right({
    applied: [{ id: command.id, values: { pageBreak: command.breakLocation } }],
  });
}
