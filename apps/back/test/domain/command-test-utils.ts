import type {
  AppliedCommand,
  CommandOutcome,
} from '../../src/domain/document/commands/CommandContext.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { right, type Either } from '../../src/shared/either.js';
import type { DomainError } from '../../src/shared/domainError.js';

/** Deshace un comando aplicado (lo mismo que hace el journal del CommandService). */
export function undoAll(_ctx: CommandContext, outcome: AppliedCommand): Either<DomainError, void> {
  outcome.change.undo();
  return right(undefined);
}

/** Valores normalizados del elemento `id` dentro del resultado. */
export function appliedOf(
  outcome: CommandOutcome,
  id: string,
): Record<string, unknown> | undefined {
  return outcome.applied?.find((entry) => entry.id === id)?.values;
}
