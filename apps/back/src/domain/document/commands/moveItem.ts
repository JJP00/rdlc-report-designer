import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import { formatLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { ensureBandGeometry } from './bandGeometry.js';
import { growContainerToFit } from './growContainer.js';
import { claimSlot } from './insertItem.js';
import { pruneEmptyReportItems } from './nodeChanges.js';
import { resolveScope } from './scope.js';

export type MoveItemCommand = Extract<RdlcCommand, { cmd: 'moveItem' }>;

/**
 * Reparenta/reordena un item (un solo paso de undo): el nodo se mueve al
 * contenedor destino (`body`, `pageHeader/footer`, rectángulo o celda de
 * Tablix) en su índice y, si el drag trae posición, se escriben `Top`/`Left`
 * **relativos al contenedor nuevo**.
 *
 * - Un destino que es el propio item o un descendiente suyo se rechaza (ciclo).
 * - Dentro de una celda el contenido **no declara** `Top`/`Left` (los pone la
 *   celda): se quitan.
 * - Al entrar en un rectángulo de tamaño explícito, el contenedor **crece**
 *   para envolver al hijo (como el drag de `setLocation`).
 */
export function applyMoveItem(
  ctx: CommandContext,
  command: MoveItemCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  // El contenedor se crea si falta (`ReportItems`/`CellContents`).
  const container = resolveScope(ctx, command.toScope);
  if (!container) {
    return left(CommandRejectedError.of('scopeContainerMissing'));
  }
  if (isSelfOrDescendant(container, node)) {
    return left(CommandRejectedError.of('moveIntoSelf'));
  }

  const source = node.parent;
  if (!source) return left(CommandRejectedError.of('itemHasNoContainer', { id: command.id }));
  // Una celda admite un solo item (reordenar el que ya está sí vale).
  let freedIndex: number | undefined;
  if (!source.equals(container)) {
    const slot = claimSlot(container, command.toScope);
    if (slot.isLeft()) return left(CommandRejectedError.of(slot.value));
    freedIndex = slot.value;
  }
  const sourceIndex = source.children().findIndex((child) => child.equals(node));

  // Top/Left relativos al contenedor nuevo.
  if (command.toScope.kind === 'tablixCell') {
    node.child('Top')?.remove();
    node.child('Left')?.remove();
  } else {
    if (command.top) writePosition(node, 'Top', command.top);
    if (command.left) writePosition(node, 'Left', command.left);
    // Una banda (cuerpo/cabecera/pie) exige `Width`/`Height` explícitos: RB
    // estira al tamaño de la banda el item que no los declara y lo pinta
    // encima (su fondo blanco tapa la tabla → el informe parece vacío).
    ensureBandGeometry(node, container, command.top, command.left);
  }

  // Mover: mismo contenedor con índice posterior se corre una posición (el
  // índice del front cuenta el item todavía en su sitio).
  let toIndex = freedIndex ?? command.toIndex;
  if (source.equals(container) && sourceIndex !== -1 && sourceIndex < toIndex) {
    toIndex -= 1;
  }
  node.remove();
  container.insertChildAt(node, toIndex);
  if (!source.equals(container)) pruneEmptyReportItems(source);

  // El rectángulo destino crece si el hijo se sale de él (los contenedores
  // implícitos 0×0 no se tocan: manda la celda).
  const growth = command.toScope.kind === 'rectangle' ? growContainerToFit(node) : undefined;

  return right(growth ? { applied: [growth] } : {});
}

/** true si `candidate` es el nodo o está dentro de él (mover sería un ciclo). */
function isSelfOrDescendant(candidate: RdlcNode, node: RdlcNode): boolean {
  let current: RdlcNode | null = candidate;
  while (current) {
    if (current.equals(node)) return true;
    current = current.parent;
  }
  return false;
}

/** Escribe `Top`/`Left` (creándolo en orden canónico si falta). */
function writePosition(node: RdlcNode, tag: 'Top' | 'Left', length: Length): void {
  const formatted = formatLength(length);
  const existing = node.child(tag);
  if (existing) {
    if (existing.text() !== formatted) existing.setText(formatted);
    return;
  }
  insertCanonical(node, tag, node.createElement(tag, formatted));
}
