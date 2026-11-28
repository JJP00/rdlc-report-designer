import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetZIndexCommand = Extract<RdlcCommand, { cmd: 'setZIndex' }>;

/**
 * Orden de apilado del item (`<ZIndex>`; el mayor queda encima).
 *
 * - `zIndex > 0` escribe el valor (creando el nodo en orden canónico).
 * - `zIndex = 0` **quita** la etiqueta: el XSD la define `unsignedInt` con
 *   valor por defecto 0, así que un 0 explícito es ruido.
 * - `zIndex < 0` significa «detrás de todos»: como no hay negativos válidos,
 *   el dominio **corre** los `ZIndex` de los hermanos `-zIndex` posiciones y
 *   deja el item en 0 (p. ej. «Enviar atrás» manda `-1`). Es un solo comando
 *   (un paso de undo) aunque toque varios nodos.
 *
 * El comando pide snapshot: el front no puede anticipar el reajuste de los
 * hermanos.
 */
export function applySetZIndex(
  ctx: CommandContext,
  command: SetZIndexCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  if (command.zIndex < 0) {
    if (!node.parent) {
      return left(CommandRejectedError.of('itemHasNoContainer', { id: command.id }));
    }
    sendToBack(node, command.zIndex);
    return right({ snapshotOut: true });
  }

  writeZIndex(node, command.zIndex);
  return right({
    applied: [{ id: command.id, values: { zIndex: command.zIndex } }],
  });
}

/** «Detrás de todos»: el item a 0 y los hermanos corridos `-requested`. */
function sendToBack(node: RdlcNode, requested: number): void {
  const parent = node.parent!;
  const delta = -requested;

  for (const sibling of parent.children()) {
    if (sibling.equals(node)) continue;
    const zIndex = sibling.child('ZIndex');
    if (zIndex) {
      zIndex.setText(String((Number.parseInt(zIndex.text() ?? '', 10) || 0) + delta));
      continue;
    }
    insertCanonical(sibling, 'ZIndex', sibling.createElement('ZIndex', String(delta)));
  }

  writeZIndex(node, 0);
}

/** Escribe (o quita, con 0) el `ZIndex`. */
function writeZIndex(node: RdlcNode, value: number): void {
  const existing = node.child('ZIndex');

  if (value === 0) {
    existing?.remove();
    return;
  }

  if (existing) {
    if (existing.text() !== String(value)) existing.setText(String(value));
    return;
  }

  insertCanonical(node, 'ZIndex', node.createElement('ZIndex', String(value)));
}
