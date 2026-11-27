import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome, DomainCommand } from './CommandContext.js';
import { detach, restore, setNodeTextChange } from './nodeChanges.js';

export type SetImageOptionsCommand = Extract<RdlcCommand, { cmd: 'setImageOptions' }>;

const TAGS: Record<string, string> = {
  source: 'Source',
  value: 'Value',
  mimeType: 'MIMEType',
  sizing: 'Sizing',
};

/**
 * Propiedades de un `<Image>`: origen (External/Embedded/Database), valor
 * (expresión de campo o URL), MIME y ajuste. `null` = quitar la propiedad.
 */
export function applySetImageOptions(
  ctx: CommandContext,
  command: SetImageOptionsCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));
  if (node.tagName !== 'Image') {
    return left(CommandRejectedError.of('notAnImage', { id: command.id }));
  }

  const patch: Record<string, string | null | undefined> = {
    source: command.source,
    value: command.value,
    mimeType: command.mimeType,
    sizing: command.sizing,
  };

  const inverse = applyPatch(node, patch);

  return right({
    inverse,
    applied: [{ id: command.id, values: { ...readImage(node) } }],
  });
}

/**
 * Aplica el parche y devuelve su inverso **byte-exacto**: cada propiedad quitada
 * vuelve a su índice, la modificada recupera su texto y la creada se quita.
 */
function applyPatch(
  node: RdlcNode,
  patch: Record<string, string | null | undefined>,
): DomainCommand[] {
  const inverse: DomainCommand[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const tag = TAGS[key]!;
    const existing = node.child(tag);

    if (value === null) {
      if (existing) inverse.push(restore(detach(existing), existing));
      continue;
    }

    if (existing) {
      inverse.push(setNodeTextChange({ node: existing, value: existing.text() ?? '' }));
      existing.setText(value);
      continue;
    }
    const created = node.createElement(tag, value);
    insertCanonical(node, tag, created);
    inverse.push({ cmd: 'removeNode', node: created });
  }
  return inverse;
}

export function readImage(node: RdlcNode): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, tag] of Object.entries(TAGS)) {
    const text = node.child(tag)?.text();
    if (text !== undefined) values[key] = text;
  }
  return values;
}
