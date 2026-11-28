import { left, right, type Either } from '../../../shared/either.js';
import type { DomainError } from '../../../shared/domainError.js';
import { DocumentIndex } from '../index/DocumentIndex.js';
import { applyCommand } from './applyCommand.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import type { RdlcCommand } from '@rdlc-designer/contracts';

type BatchCommand = Extract<RdlcCommand, { cmd: 'batch' }>;

/**
 * `batch`: aplica varios comandos como **un solo paso de undo** (edición en
 * lote desde la multiselección). Es atómico: si uno falla, la transacción del
 * lote deshace los ya aplicados.
 */
export function applyBatch(
  ctx: CommandContext,
  command: BatchCommand,
): Either<DomainError, CommandOutcome> {
  const applied: NonNullable<CommandOutcome['applied']> = [];
  const createdIds: string[] = [];

  // El índice se reconstruye entre comandos: si no, el siguiente comando del
  // lote no ve lo que el anterior insertó/borró/renombró y, por ejemplo, dos
  // `duplicateItem` elegirían el mismo `TextboxN`.
  let current = ctx;

  for (const [position, inner] of command.commands.entries()) {
    const result = applyCommand(current, inner);
    if (result.isLeft()) return left(result.value);
    if (result.value.applied) applied.push(...result.value.applied);
    if (result.value.createdId) createdIds.push(result.value.createdId);
    // Tras el último no hace falta: el llamador ya reconstruye por ser `batch`.
    if (position < command.commands.length - 1) current = rebuild(current);
  }

  return right({
    ...(applied.length > 0 ? { applied } : {}),
    ...(createdIds.length > 0 ? { createdIds } : {}),
    // El lote puede tocar partes que `applied` no expresa (varios items): el
    // front refresca con la proyección completa.
    snapshotOut: true,
  });
}

function rebuild(ctx: CommandContext): CommandContext {
  return { root: ctx.root, index: DocumentIndex.build(ctx.root) };
}
