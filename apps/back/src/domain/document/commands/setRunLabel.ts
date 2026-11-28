import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetRunLabelCommand = Extract<RdlcCommand, { cmd: 'setRunLabel' }>;

/**
 * Etiqueta de diseñador de UN TextRun (`<Label>`: lo que BC/RB pinta en lugar
 * de la expresión). `null` — o cadena vacía — la quita.
 *
 * El `<Label>` es hijo del `<TextRun>` y va **antes** del `<Value>` (orden del
 * XSD): si no existe se inserta delante del `Value`.
 */
export function applySetRunLabel(
  ctx: CommandContext,
  command: SetRunLabelCommand,
): Either<DomainError, CommandOutcome> {
  const run = findRun(ctx, command);
  if (!run) return left(missingRun(command));

  const label = command.label ?? '';
  const existing = run.child('Label');

  // Quitar la etiqueta (o un `null` sobre un run que no la tiene: no-op).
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

/** El TextRun `[p][r]` del Textbox `id`, si existe. */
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
