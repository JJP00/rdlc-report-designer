import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { writeLengthUndoable } from './nodeChanges.js';

export type SetPageSizeCommand = Extract<RdlcCommand, { cmd: 'setPageSize' }>;

/**
 * Tamaño de página (orientación = intercambio de ancho/alto en el front).
 * Si el fichero no trae `<Page>` (BC a veces lo omite) se crea en su sitio
 * canónico. El undo es byte-exacto: lo creado (incluido `<Page>`) se quita.
 */
export function applySetPageSize(
  ctx: CommandContext,
  command: SetPageSizeCommand,
): Either<DomainError, CommandOutcome> {
  const section = ctx.root.child('ReportSections')?.child('ReportSection');
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  const pageExisted = section.child('Page') !== undefined;
  const page = childOrCreate(section, 'Page');

  return right({
    inverse: [
      ...(pageExisted ? [] : [{ cmd: 'removeNode' as const, node: page }]),
      writeLengthUndoable(page, 'PageWidth', command.width),
      writeLengthUndoable(page, 'PageHeight', command.height),
    ],
  });
}
