import type { RdlcCommand } from '@rdlc-designer/contracts';
import { right, type Either } from '../../../shared/either.js';
import type { DomainError } from '../../../shared/domainError.js';
import { childOrCreate } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetReportCodeCommand = Extract<RdlcCommand, { cmd: 'setReportCode' }>;

/**
 * Bloque `<Code>` VB custom (atómico). Si no existe se crea en su posición
 * canónica dentro de `<Report>` (tras `ReportSections`).
 *
 * Con código vacío el bloque **no se crea** y, si existía, se quita: así un
 * fichero sin código no gana un `<Code></Code>` al vaciarlo y guardar.
 */
export function applySetReportCode(
  ctx: CommandContext,
  command: SetReportCodeCommand,
): Either<DomainError, CommandOutcome> {
  const existing = ctx.root.child('Code');

  if (command.code.trim().length === 0) {
    existing?.remove();
    return right({});
  }

  const code = existing ?? childOrCreate(ctx.root, 'Code');
  code.setText(command.code);

  return right({});
}
