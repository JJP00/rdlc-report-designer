import type { RdlcCommand, TablixFilterDto } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { detach } from './nodeChanges.js';

export type SetTablixFiltersCommand = Extract<RdlcCommand, { cmd: 'setTablixFilters' }>;

/**
 * Reemplaza los filtros del Tablix (`Filters > Filter`). El bloque entero se
 * reconstruye en orden canónico, en el índice que ocupaba.
 * Una lista vacía quita el bloque.
 */
export function applySetTablixFilters(
  ctx: CommandContext,
  command: SetTablixFiltersCommand,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(command.id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id: command.id }));
  if (tablix.tagName !== 'Tablix') {
    return left(CommandRejectedError.of('notATablix', { id: command.id }));
  }

  for (const filter of command.filters) {
    const expression = filter.expression.trim();
    if (expression === '' || expression === '=') {
      return left(CommandRejectedError.of('filterExpressionEmpty'));
    }
    // El XSD exige al menos un `FilterValue` dentro de `FilterValues`.
    if (filter.values.length === 0) {
      return left(CommandRejectedError.of('filterValuesEmpty'));
    }
  }

  const existing = tablix.child('Filters');

  if (command.filters.length === 0) {
    existing?.remove();
    return right({ snapshotOut: true });
  }

  const created = buildFilters(tablix, command.filters);
  if (existing) tablix.insertChildAt(created, detach(existing).index);
  else insertCanonical(tablix, 'Filters', created);
  return right({ snapshotOut: true });
}

/** Subárbol `<Filters>` canónico desde la lista del contrato. */
function buildFilters(tablix: RdlcNode, filters: TablixFilterDto[]): RdlcNode {
  const container = tablix.createElement('Filters');
  for (const filter of filters) {
    const node = container.createElement('Filter');
    node.appendChild(node.createElement('FilterExpression', filter.expression));
    node.appendChild(node.createElement('Operator', filter.operator));
    const values = container.createElement('FilterValues');
    for (const value of filter.values) {
      values.appendChild(values.createElement('FilterValue', value));
    }
    node.appendChild(values);
    container.appendChild(node);
  }
  return container;
}
