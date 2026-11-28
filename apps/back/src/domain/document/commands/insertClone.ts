import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import { insertCloneAt, pastedGeometry } from './cloneInsert.js';
import { fitClonesIntoRectangle } from './fitClones.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { claimSlot } from './insertItem.js';
import type { InsertCloneCommand, InsertClonesCommand } from './internal.js';
import { resolveScope } from './scope.js';

/**
 * Pega un clon del portapapeles (`insertClone`). El nodo origen está
 * desprendido del documento: se clona, se renombra y se inserta en el scope.
 */
export function applyInsertClone(
  ctx: CommandContext,
  command: InsertCloneCommand,
): Either<DomainError, CommandOutcome> {
  const pasted = pasteClone(ctx, command);
  if (pasted.isLeft()) return left(pasted.value);
  const { container, name, clone } = pasted.value;
  fitClonesIntoRectangle(container, command.scope, [clone]);

  return right({
    applied: [{ id: name, values: pastedGeometry(clone) }],
    createdId: name,
  });
}

/** Pega varios clones consecutivos (multiselección) en un solo paso de undo. */
export function applyInsertClones(
  ctx: CommandContext,
  command: InsertClonesCommand,
): Either<DomainError, CommandOutcome> {
  // Registro compartido: sin él, dos clones del mismo lote elegirían el mismo
  // nombre libre (el índice no ve lo insertado hasta terminar).
  const taken = new Set<string>();
  const pasted: { container: RdlcNode; name: string; clone: RdlcNode }[] = [];
  for (const [offset, source] of command.sources.entries()) {
    const result = pasteClone(
      ctx,
      { cmd: 'insertClone', scope: command.scope, index: command.index + offset, source },
      taken,
    );
    if (result.isLeft()) return left(result.value);
    pasted.push(result.value);
  }

  // En un rectángulo el lote se ajusta junto, para no romper su disposición.
  const clones = pasted.map((entry) => entry.clone);
  const container = pasted[0]?.container;
  if (container) fitClonesIntoRectangle(container, command.scope, clones);

  return right({
    applied: pasted.map(({ name, clone }) => ({ id: name, values: pastedGeometry(clone) })),
    createdIds: pasted.map((entry) => entry.name),
    snapshotOut: true,
  });
}

function pasteClone(
  ctx: CommandContext,
  command: InsertCloneCommand,
  sharedTaken?: Set<string>,
): Either<DomainError, { container: RdlcNode; name: string; clone: RdlcNode }> {
  const container = resolveScope(ctx, command.scope);
  if (!container) {
    return left(CommandRejectedError.of('scopeContainerMissing'));
  }

  const slot = claimSlot(container, command.scope);
  if (slot.isLeft()) return left(CommandRejectedError.of(slot.value));

  const { name, clone } = insertCloneAt(
    ctx,
    container,
    command.source,
    slot.value ?? command.index,
    undefined,
    sharedTaken,
  );
  return right({ container, name, clone });
}
