import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetRunLabelCommand = Extract<RdlcCommand, { cmd: 'setRunLabel' }>;

export function applySetRunLabel(
  ctx: CommandContext,
  command: SetRunLabelCommand,
): Either<DomainError, CommandOutcome> {
  const run = findRun(ctx, command);
  if (!run) return left(missingRun(command));

  const label = command.label ?? '';
  const existing = run.child('Label');

  if (label === '') {
    existing?.remove();
    return right({});
  }

  if (existing) {
    if (existing.text() !== label) existing.setText(label);
    return right({});
  }

  const value = run.child('Value');
  if (!value) return left(missingRun(command));

  run.insertBefore(run.createElement('Label', label), value);
  return right({});
}

function findRun(ctx: CommandContext, command: SetRunLabelCommand): RdlcNode | undefined {
  const textbox = ctx.index.get(command.id);
  const paragraph = textbox?.child('Paragraphs')?.children('Paragraph')[command.p];
  return paragraph?.child('TextRuns')?.children('TextRun')[command.r];
}

function missingRun(command: SetRunLabelCommand): DomainError {
  return CommandRejectedError.of('runMissing', {
    id: command.id,
    p: command.p,
    r: command.r,
  });
}
