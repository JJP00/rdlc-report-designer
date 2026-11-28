import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate, writeLength } from '../geometry/geometry.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetPageMarginsCommand = Extract<RdlcCommand, { cmd: 'setPageMargins' }>;

const MARGIN_TAGS = ['TopMargin', 'BottomMargin', 'LeftMargin', 'RightMargin'] as const;

/** Márgenes de página. Crea `<Page>` si el fichero no lo trae. */
export function applySetPageMargins(
  ctx: CommandContext,
  command: SetPageMarginsCommand,
): Either<DomainError, CommandOutcome> {
  const section = ctx.root.child('ReportSections')?.child('ReportSection');
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  const page = childOrCreate(section, 'Page');

  writeLength(page, 'TopMargin', command.top);
  writeLength(page, 'BottomMargin', command.bottom);
  writeLength(page, 'LeftMargin', command.left);
  writeLength(page, 'RightMargin', command.right);

  return right({});
}

/** Nombres de los márgenes que gestiona el comando (para tests/diagnóstico). */
export const PAGE_MARGIN_TAGS = MARGIN_TAGS;
