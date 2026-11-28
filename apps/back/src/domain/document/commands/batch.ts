import { left, right, type Either } from '../../../shared/either.js';
import type { DomainError } from '../../../shared/domainError.js';
import { DocumentIndex } from '../index/DocumentIndex.js';
import { applyCommand } from './applyCommand.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import type { RdlcCommand } from '@rdlc-designer/contracts';

type BatchCommand = Extract<RdlcCommand, { cmd: 'batch' }>;

export function applyBatch(
  ctx: CommandContext,
  command: BatchCommand,
): Either<DomainError, CommandOutcome> {
  const applied: NonNullable<CommandOutcome['applied']> = [];
  const createdIds: string[] = [];

  let current = ctx;

  for (const [position, inner] of command.commands.entries()) {
    const result = applyCommand(current, inner);
    if (result.isLeft()) return left(result.value);
    if (result.value.applied) applied.push(...result.value.applied);
    if (result.value.createdId) createdIds.push(result.value.createdId);
    if (position < command.commands.length - 1) current = rebuild(current);
  }

  return right({
    ...(applied.length > 0 ? { applied } : {}),
    ...(createdIds.length > 0 ? { createdIds } : {}),
    snapshotOut: true,
  });
}

function rebuild(ctx: CommandContext): CommandContext {
  return { root: ctx.root, index: DocumentIndex.build(ctx.root) };
}
