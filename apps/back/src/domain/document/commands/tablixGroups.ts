import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';
import { detach, insertAfterTags } from './nodeChanges.js';
import { findMember } from './memberVisibility.js';
import { leafAt, memberAt, memberLeafRange, tablixColumns, tablixRows } from './tablixParts.js';
import { findGroupByName } from './scopeNames.js';

export type SetGroupExpressionCommand = Extract<RdlcCommand, { cmd: 'setGroupExpression' }>;
export type SetGroupNameCommand = Extract<RdlcCommand, { cmd: 'setGroupName' }>;
export type SetGroupExpressionsCommand = Extract<RdlcCommand, { cmd: 'setGroupExpressions' }>;
export type AddRowGroupCommand = Extract<RdlcCommand, { cmd: 'addRowGroup' }>;
export type AddColumnGroupCommand = Extract<RdlcCommand, { cmd: 'addColumnGroup' }>;
export type AddRowToGroupCommand = Extract<RdlcCommand, { cmd: 'addRowToGroup' }>;
export type AddColumnToGroupCommand = Extract<RdlcCommand, { cmd: 'addColumnToGroup' }>;
export type DeleteRowGroupCommand = Extract<RdlcCommand, { cmd: 'deleteRowGroup' }>;
export type SetGroupPageBreaksCommand = Extract<RdlcCommand, { cmd: 'setGroupPageBreaks' }>;
export type SetGroupPageNameCommand = Extract<RdlcCommand, { cmd: 'setGroupPageName' }>;

/** Valores de `BreakLocation` que el comando puede escribir. */
type BreakLocationValue = 'Start' | 'End' | 'Between' | 'StartAndEnd';
export type SetGroupSortingCommand = Extract<RdlcCommand, { cmd: 'setGroupSorting' }>;

interface GroupSort {
  expression: string;
  direction: 'Ascending' | 'Descending';
}

/**
 * Grupos del Tablix (F2.b/F3): expresiones, creación/eliminación, saltos de
 * página y ordenación, en la jerarquía de **filas o de columnas** (Matrix). El
 * modelo RDL: un `TablixMember` con `<Group>` es dinámico (se repite por valor
 * de las expresiones) y sus hojas son filas/columnas del body.
 *
 * Decisiones (lecciones del ida/vuelta con Report Builder):
 * - Un grupo puede ser **hoja** (sin `TablixMembers`): es la fila/columna de
 *   detalle que se repite (caso real: `Tablix7` de BC y el grupo de columna
 *   `BTC_Document_No_` de `BTCLoadingOrder`). `deleteRowGroup` lo degrada a
 *   hoja estática sin perderla (y conserva su `TablixHeader`).
 * - Un grupo **con hijos**: `deleteRowGroup` **eleva** las hojas al padre y el
 *   miembro desaparece (como RB al quitar el grupo: la línea de grupo no deja
 *   un contenedor fantasma). Si el grupo trae `TablixHeader` con contenido, se
 *   rechaza para no perderlo en silencio.
 * - `addRowGroup`/`addColumnGroup` **envuelven** la hoja elegida en el grupo
 *   nuevo (como RB al agrupar una fila/columna de detalle) y **no tocan
 *   `TablixHeader`**: no se crea cabecera ni se convierte ninguna en hoja; si el
 *   miembro ya tenía cabecera, se conserva.
 * - La ordenación (`SortExpressions`) del grupo espeja la expresión: al crear el
 *   grupo nace ordenado por ella y al editarla se sincroniza si espejaba la
 *   anterior (igual que RB). Ascendente se **omite** en el XML (canónico de BC).
 * - Los saltos de página son **un** `PageBreak` por grupo con un `BreakLocation`
 *   (`Start+End` → `StartAndEnd`; `Between` con `Start`/`End` se rechaza). El
 *   `PageName` va tras el `PageBreak`. Ver `applySetGroupPageBreaks`.
 */

/* ------------------------- expresiones del grupo ------------------------- */

/**
 * Edita la expresión de un grupo apuntado por `path`. El nombre del grupo no
 * cambia (las expresiones de ámbito `Sum(..., "Grupo")` lo referencian).
 */
export function applySetGroupExpression(
  ctx: CommandContext,
  command: SetGroupExpressionCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { member, group } = found.value;

  const existing = group.child('GroupExpressions')?.children('GroupExpression') ?? [];
  if (existing.length > 1) {
    return left(CommandRejectedError.of('groupExpressionsMultiple'));
  }

  const expression = normalizedExpression(command.expression);
  if (expression === null) {
    return left(CommandRejectedError.of('groupExpressionEmpty'));
  }

  const previous = existing[0]?.text();
  if (previous === expression) return right({});

  writeGroupExpressions(group, [expression]);
  syncSortExpressions(member, previous !== undefined ? [previous] : [], [expression]);

  return right({ snapshotOut: true });
}

/**
 * Reemplaza la lista completa de expresiones del grupo (la primera es el
 * «Group on» de RB; las siguientes, los «And on»).
 */
export function applySetGroupExpressions(
  ctx: CommandContext,
  command: SetGroupExpressionsCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { member, group } = found.value;

  if (command.expressions.length === 0) {
    return left(CommandRejectedError.of('groupNeedsExpression'));
  }

  const expressions = normalizedExpressions(command.expressions);
  if (expressions === null) {
    return left(CommandRejectedError.of('groupExpressionEmpty'));
  }

  const previous =
    group
      .child('GroupExpressions')
      ?.children('GroupExpression')
      .map((node) => node.text() ?? '') ?? [];

  writeGroupExpressions(group, expressions);
  syncSortExpressions(member, previous, expressions);

  return right({ snapshotOut: true });
}

/* ------------------------------ addRowGroup ------------------------------ */

/**
 * Envuelve la hoja (fila del body) `row` en un grupo nuevo con `expression`:
 * `<TablixMember><Group/><SortExpressions/><TablixMembers>hoja</TablixMembers>`
 * en el hueco que ocupaba la hoja. El body no cambia (las hojas siguen siendo
 * las mismas); el nombre del grupo se deriva de la expresión y es único.
 */
export function applyAddRowGroup(
  ctx: CommandContext,
  command: AddRowGroupCommand,
): Either<DomainError, CommandOutcome> {
  return addLeafGroup(ctx, command.id, 'row', command.row, command.expression);
}

/** F3 · Matrix: agrupa una columna (espejo de `applyAddRowGroup`). */
export function applyAddColumnGroup(
  ctx: CommandContext,
  command: AddColumnGroupCommand,
): Either<DomainError, CommandOutcome> {
  return addLeafGroup(ctx, command.id, 'column', command.column, command.expression);
}

/**
 * Envuelve la hoja (fila/columna del body) `index` en un grupo nuevo con
 * `expression`: `<TablixMember><Group/><SortExpressions/><TablixMembers>hoja
 * </TablixMembers>` en el hueco que ocupaba la hoja. El body no cambia (las
 * hojas siguen siendo las mismas); el nombre del grupo se deriva de la
 * expresión y es único.
 */
function addLeafGroup(
  ctx: CommandContext,
  id: string,
  axis: 'row' | 'column',
  index: number,
  wanted: string,
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));

  const hierarchy = tablix.child(axis === 'row' ? 'TablixRowHierarchy' : 'TablixColumnHierarchy');
  const leaves = axis === 'row' ? tablixRows(tablix) : tablixColumns(tablix);
  if (!hierarchy?.child('TablixMembers')) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'tablixHasNoRowHierarchy' : 'tablixHasNoColumnHierarchy',
        { id },
      ),
    );
  }
  if (index >= leaves.length) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'rowOutOfTablix' : 'columnOutOfTablix',
        axis === 'row' ? { id, row: index } : { id, column: index },
      ),
    );
  }

  const expression = normalizedExpression(wanted);
  if (expression === null) {
    return left(CommandRejectedError.of('groupExpressionEmpty'));
  }

  const leaf = leafAt(hierarchy, index);
  if (!leaf) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'rowHierarchyMemberMissing' : 'columnHierarchyMemberMissing',
        axis === 'row' ? { id, row: index } : { id, column: index },
      ),
    );
  }

  // El grupo nuevo ocupa el hueco de la hoja y esta pasa a ser su detalle.
  const position = detach(leaf.member);

  const groupMember = leaf.container.createElement('TablixMember');
  const group = groupMember.createElement('Group');
  group.setAttribute('Name', nextGroupName(ctx, expression));
  const groupExpressions = group.createElement('GroupExpressions');
  groupExpressions.appendChild(group.createElement('GroupExpression', expression));
  group.appendChild(groupExpressions);
  groupMember.appendChild(group);

  const sorts = groupMember.createElement('SortExpressions');
  sorts.appendChild(createSortExpression(sorts, { expression, direction: 'Ascending' }));
  groupMember.appendChild(sorts);

  const nested = groupMember.createElement('TablixMembers');
  nested.appendChild(leaf.member);
  groupMember.appendChild(nested);

  position.container.insertChildAt(groupMember, position.index);

  return right({ snapshotOut: true });
}

/* ---------------------------- addRowToGroup ------------------------------ */

/**
 * Añade una fila **contigua** al grupo: la hoja pasa a ser la primera (si va
 * justo antes del rango del grupo) o la última (si va justo después). Si el
 * grupo era hoja (sin `TablixMembers`), nace su contenedor de miembros.
 */
export function applyAddRowToGroup(
  ctx: CommandContext,
  command: AddRowToGroupCommand,
): Either<DomainError, CommandOutcome> {
  return addLeafToGroup(ctx, command.id, 'row', command.row, command.groupPath);
}

/** F3 · Matrix: añade una columna contigua al grupo (espejo de `addRowToGroup`). */
export function applyAddColumnToGroup(
  ctx: CommandContext,
  command: AddColumnToGroupCommand,
): Either<DomainError, CommandOutcome> {
  return addLeafToGroup(ctx, command.id, 'column', command.column, command.groupPath);
}

/**
 * Añade una hoja **contigua** al grupo: pasa a ser la primera (si va justo
 * antes del rango del grupo) o la última (si va justo después). Un grupo hoja
 * (sin `TablixMembers`) se rechaza: añadirle hijos la haría desaparecer.
 */
function addLeafToGroup(
  ctx: CommandContext,
  id: string,
  axis: 'row' | 'column',
  index: number,
  groupPath: number[],
): Either<DomainError, CommandOutcome> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));

  const hierarchy = tablix.child(axis === 'row' ? 'TablixRowHierarchy' : 'TablixColumnHierarchy');
  const root = hierarchy?.child('TablixMembers');
  const leaves = axis === 'row' ? tablixRows(tablix) : tablixColumns(tablix);
  if (!hierarchy || !root) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'tablixHasNoRowHierarchy' : 'tablixHasNoColumnHierarchy',
        { id },
      ),
    );
  }
  if (index >= leaves.length) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'rowOutOfTablix' : 'columnOutOfTablix',
        axis === 'row' ? { id, row: index } : { id, column: index },
      ),
    );
  }

  const leaf = leafAt(hierarchy, index);
  if (!leaf) {
    return left(
      CommandRejectedError.of(
        axis === 'row' ? 'rowHierarchyMemberMissing' : 'columnHierarchyMemberMissing',
        axis === 'row' ? { id, row: index } : { id, column: index },
      ),
    );
  }

  const target = memberAt(root, groupPath);
  if (!target?.child('Group')) {
    return left(CommandRejectedError.of('notAGroup'));
  }
  if (target.equals(leaf.member)) {
    return left(CommandRejectedError.of(axis === 'row' ? 'rowIsThatGroup' : 'columnIsThatGroup'));
  }

  // Un grupo hoja (sin miembros) ES su hoja: añadirle hijos la haría desaparecer.
  const nested = target.child('TablixMembers');
  if (!nested) {
    return left(CommandRejectedError.of(axis === 'row' ? 'rowGroupIsLeaf' : 'columnGroupIsLeaf'));
  }

  const range = memberLeafRange(hierarchy, target);
  if (!range) {
    return left(CommandRejectedError.of('groupLeafRangeMissing'));
  }
  if (index >= range.start && index <= range.end) {
    return left(
      CommandRejectedError.of(axis === 'row' ? 'rowAlreadyInGroup' : 'columnAlreadyInGroup'),
    );
  }
  if (index !== range.start - 1 && index !== range.end + 1) {
    return left(
      CommandRejectedError.of(axis === 'row' ? 'onlyContiguousRows' : 'onlyContiguousColumns'),
    );
  }

  // Si la hoja fuese el único hijo de su grupo, este se quedaría sin hojas.
  if (
    leaf.container.children('TablixMember').length === 1 &&
    leaf.container.parent?.tagName === 'TablixMember'
  ) {
    return left(
      CommandRejectedError.of(axis === 'row' ? 'rowOnlyLeafInGroup' : 'columnOnlyLeafInGroup'),
    );
  }

  leaf.member.remove();
  if (index < range.start) nested.insertChildAt(leaf.member, 0);
  else nested.appendChild(leaf.member);

  return right({ snapshotOut: true });
}

/* ------------------------------ setGroupName ----------------------------- */

/**
 * Renombra el grupo (`Group > @Name`). El nombre debe ser único en todo el
 * documento (el índice incluye items y nombres de grupo). Las expresiones de
 * ámbito ya escritas (`Sum(Fields!X.Value, "GrupoViejo")`) **no** se reescriben:
 * es responsabilidad del usuario, con aviso en el diálogo.
 */
export function applySetGroupName(
  ctx: CommandContext,
  command: SetGroupNameCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { group } = found.value;

  const name = command.name.trim();
  if (name === '') {
    return left(CommandRejectedError.of('groupNameEmpty'));
  }

  const previous = group.attribute('Name');
  if (previous === name) return right({});

  // Los nombres de item y de grupo comparten espacio (ToggleItem, scopes); los
  // campos de DataSet, no: renombrar a un nombre de campo es legítimo. La
  // colisión es **sin distinguir mayúsculas** (RB resuelve con VB).
  const groupWithName = findGroupByName(ctx.root, name);
  if (ctx.index.has(name) || (groupWithName && !groupWithName.equals(group))) {
    return left(CommandRejectedError.of('nameTaken', { name }));
  }

  group.setAttribute('Name', name);
  return right({ snapshotOut: true });
}

/* ---------------------------- deleteRowGroup ----------------------------- */

/**
 * Quita el grupo del miembro:
 * - grupo hoja → se quitan `Group` y su ordenación; la fila se queda estática.
 * - grupo con hijos → las filas se elevan al padre y el miembro desaparece.
 */
export function applyDeleteRowGroup(
  ctx: CommandContext,
  command: DeleteRowGroupCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { member, group } = found.value;

  const children = member.child('TablixMembers')?.children('TablixMember') ?? [];
  if (children.length > 0) {
    if (headerHasContent(member)) {
      return left(CommandRejectedError.of('groupHeaderHasContent'));
    }
    return right(hoistGroup(member, children));
  }

  group.remove();
  member.child('SortExpressions')?.remove();

  return right({ snapshotOut: true });
}

/** Eleva las filas de un grupo al padre y lo quita. */
function hoistGroup(member: RdlcNode, children: RdlcNode[]): CommandOutcome {
  const position = detach(member);
  for (const child of children) child.remove();
  children.forEach((child, index) => {
    position.container.insertChildAt(child, position.index + index);
  });

  return { snapshotOut: true };
}

/* --------------------------- opciones del grupo --------------------------- */

/**
 * Saltos de página del grupo. El XSD (`PageBreakType`) admite varios hijos,
 * pero el modelo de RDL y Report Builder esperan **un único** `PageBreak` con
 * **un** `BreakLocation` (`None`/`Start`/`End`/`StartAndEnd`/`Between`), así que
 * el comando reescribe todo el estado de una vez:
 *
 * El diálogo de RB tiene «Entre cada instancia» y, solo con ella marcada,
 * «También al inicio» y «También al final»; guarda así:
 * - Las tres marcadas → `StartAndEnd` (verificado en RB).
 * - `Between` solo → `Between` (verificado en RB).
 * - `Between` + `Start` → `Start`, `Between` + `End` → `End` (deducido: sin
 *   comprobar en RB; la proyección los vuelve a leer como esa combinación).
 * - `Start` + `End` sin `Between` (ficheros viejos) → `StartAndEnd`.
 * - Ninguna opción → se quitan los `PageBreak` (y con ellos su `ResetPageNumber`).
 * - `resetPageNumber: true` añade `<ResetPageNumber>true</ResetPageNumber>` al
 *   `PageBreak`; `false` lo quita; omitido no lo toca (la UI actual no lo envía,
 *   así que no borra lo que ya tuviera el fichero).
 * - `resetPageNumber: true` sin ningún salto se rechaza
 *   (`groupResetPageNumberNeedsBreak`): un `PageBreak` solo con `None` no hace
 *   nada y RB no lo produce.
 *
 * Ficheros legacy con varios `PageBreak` (salida anterior de este diseñador)
 * se entienden al leerlos (la proyección expande `StartAndEnd` y descarta
 * `None`) y se reescriben a la forma única en la siguiente edición: se conserva
 * el primer `PageBreak` con un valor gestionado y los demás se quitan.
 */
export function applySetGroupPageBreaks(
  ctx: CommandContext,
  command: SetGroupPageBreaksCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { group } = found.value;

  const location = breakLocationOf(command);
  if (location === undefined && command.resetPageNumber === true) {
    return left(CommandRejectedError.of('groupResetPageNumberNeedsBreak'));
  }

  const pageBreaks = group.children('PageBreak');

  if (location === undefined) {
    for (const pageBreak of pageBreaks) pageBreak.remove();
    return right(snapshotIf(pageBreaks.length > 0));
  }

  // Omitido, el reset que ya tuviera el fichero (en cualquiera de los saltos
  // que se van a fusionar) se conserva.
  const resetPageNumber =
    command.resetPageNumber ??
    (pageBreaks.some((pageBreak) => pageBreak.child('ResetPageNumber')?.text() === 'true')
      ? true
      : undefined);

  const keeper = pageBreaks.find(hasManagedLocation) ?? pageBreaks[0];
  let changed = false;
  for (const pageBreak of pageBreaks) {
    if (pageBreak.equals(keeper!)) continue;
    pageBreak.remove();
    changed = true;
  }

  if (!keeper) {
    const created = group.createElement('PageBreak');
    created.appendChild(created.createElement('BreakLocation', location));
    if (resetPageNumber === true) {
      created.appendChild(created.createElement('ResetPageNumber', 'true'));
    }
    insertAfterTags(group, created, ['DocumentMapLabel', 'GroupExpressions', 'ReGroupExpressions']);
    return right({ snapshotOut: true });
  }

  const locations = keeper.children('BreakLocation');
  const locationNode = locations[0];
  if (!locationNode) {
    keeper.insertChildAt(keeper.createElement('BreakLocation', location), 0);
    changed = true;
  } else if (locationNode.text() !== location) {
    locationNode.setText(location);
    changed = true;
  }
  // Un `BreakLocation` repetido dentro del mismo `PageBreak` no es válido en RB.
  for (const extra of locations.slice(1)) {
    extra.remove();
    changed = true;
  }

  const reset = keeper.child('ResetPageNumber');
  if (resetPageNumber === true) {
    if (!reset) {
      insertAfterTags(keeper, keeper.createElement('ResetPageNumber', 'true'), ['BreakLocation']);
      changed = true;
    } else if (reset.text() !== 'true') {
      reset.setText('true');
      changed = true;
    }
  } else if (resetPageNumber === false && reset) {
    reset.remove();
    changed = true;
  }

  return right(snapshotIf(changed));
}

/** Pide la proyección nueva solo si el comando cambió algo. */
function snapshotIf(changed: boolean): CommandOutcome {
  return changed ? { snapshotOut: true } : {};
}

/**
 * Nombre de página del grupo (`PageName`, texto libre). Cadena vacía o solo
 * blancos lo quita. Va tras `PageBreak` en el orden canónico de `Group`.
 */
export function applySetGroupPageName(
  ctx: CommandContext,
  command: SetGroupPageNameCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { group } = found.value;

  const existing = group.child('PageName');
  if (command.pageName.trim() === '') {
    existing?.remove();
    return right(snapshotIf(existing !== undefined));
  }
  if (existing) {
    if (existing.text() === command.pageName) return right({});
    existing.setText(command.pageName);
    return right({ snapshotOut: true });
  }

  insertAfterTags(group, group.createElement('PageName', command.pageName), [
    'DocumentMapLabel',
    'GroupExpressions',
    'ReGroupExpressions',
    'PageBreak',
  ]);
  return right({ snapshotOut: true });
}

/** Ordenación del miembro (`SortExpressions`) con dirección por entrada. */
export function applySetGroupSorting(
  ctx: CommandContext,
  command: SetGroupSortingCommand,
): Either<DomainError, CommandOutcome> {
  const found = findGroup(ctx, command.id, command.axis, command.path);
  if (found.isLeft()) return left(found.value);
  const { member } = found.value;

  const sorts: GroupSort[] = [];
  for (const sort of command.sorts) {
    const expression = normalizedExpression(sort.expression);
    if (expression === null) {
      return left(CommandRejectedError.of('sortExpressionEmpty'));
    }
    sorts.push({ expression, direction: sort.direction ?? 'Ascending' });
  }

  const container = member.child('SortExpressions');

  if (sorts.length === 0) {
    container?.remove();
    return right({ snapshotOut: true });
  }

  if (!container) {
    const created = member.createElement('SortExpressions');
    for (const sort of sorts) created.appendChild(createSortExpression(created, sort));
    insertAfterTags(member, created, ['Group']);
    return right({ snapshotOut: true });
  }

  const existing = container.children('SortExpression');
  const count = Math.max(existing.length, sorts.length);
  for (let index = 0; index < count; index += 1) {
    const current = existing[index];
    const sort = sorts[index];
    if (current && sort) writeSortExpression(current, sort);
    else if (current) current.remove();
    else if (sort) container.appendChild(createSortExpression(container, sort));
  }

  return right({ snapshotOut: true });
}

/* ------------------------------- helpers --------------------------------- */

interface FoundGroup {
  member: RdlcNode;
  group: RdlcNode;
}

/** Miembro apuntado por `path` y su `<Group>`; si no es grupo, se rechaza. */
function findGroup(
  ctx: CommandContext,
  id: string,
  axis: 'row' | 'column',
  path: number[],
): Either<DomainError, FoundGroup> {
  const found = findMember(ctx, id, axis, path);
  if (found.isLeft()) return left(found.value);
  const member = found.value;

  const group = member.child('Group');
  if (!group) {
    return left(CommandRejectedError.of('notAGroup'));
  }

  return right({ member, group });
}

/** true si la `TablixHeader` del miembro tiene un report item dentro. */
function headerHasContent(member: RdlcNode): boolean {
  const contents = member.child('TablixHeader')?.child('CellContents');
  if (!contents) return false;
  return contents
    .children()
    .some((child) => !['ColSpan', 'RowSpan', 'Height'].includes(child.tagName));
}

/** Escribe la lista de expresiones en `GroupExpressions` (crea/quita nodos). */
function writeGroupExpressions(group: RdlcNode, expressions: string[]): void {
  const container = group.child('GroupExpressions');
  if (!container) {
    const created = group.createElement('GroupExpressions');
    for (const expression of expressions) {
      created.appendChild(created.createElement('GroupExpression', expression));
    }
    // Canónico: `GroupExpressions` va al principio (tras `DocumentMapLabel`).
    group.insertChildAt(created, group.child('DocumentMapLabel') ? 1 : 0);
    return;
  }

  const existing = container.children('GroupExpression');
  const count = Math.max(existing.length, expressions.length);
  for (let index = 0; index < count; index += 1) {
    const current = existing[index];
    const expression = expressions[index];
    if (current && expression !== undefined) {
      if (current.text() !== expression) current.setText(expression);
    } else if (current) {
      current.remove();
    } else if (expression !== undefined) {
      container.appendChild(container.createElement('GroupExpression', expression));
    }
  }
}

/** Sincroniza la ordenación que espejaba la primera expresión anterior. */
function syncSortExpressions(member: RdlcNode, previous: string[], next: string[]): void {
  const from = previous[0];
  const to = next[0];
  if (from === undefined || to === undefined || from === to) return;
  for (const sort of member.child('SortExpressions')?.children('SortExpression') ?? []) {
    const value = sort.child('Value');
    if (value?.text() === from) value.setText(to);
  }
}

/** Escribe `Value`/`Direction` de un `SortExpression` (ascendente = sin nodo). */
function writeSortExpression(sort: RdlcNode, wanted: GroupSort): void {
  const value = sort.child('Value');
  if (!value) sort.insertChildAt(sort.createElement('Value', wanted.expression), 0);
  else if (value.text() !== wanted.expression) value.setText(wanted.expression);

  const direction = sort.child('Direction');
  if (wanted.direction !== 'Descending') {
    // Ascendente es el valor por defecto: se omite (canónico en BC).
    direction?.remove();
  } else if (!direction) {
    sort.appendChild(sort.createElement('Direction', 'Descending'));
  } else if (direction.text() !== 'Descending') {
    direction.setText('Descending');
  }
}

function createSortExpression(parent: RdlcNode, sort: GroupSort): RdlcNode {
  const node = parent.createElement('SortExpression');
  node.appendChild(node.createElement('Value', sort.expression));
  if (sort.direction === 'Descending') {
    node.appendChild(node.createElement('Direction', 'Descending'));
  }
  return node;
}

/** Expresión lista para el XML: recortada y con `=` (lo que espera RDL). */
function normalizedExpression(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === '=') return null;
  return trimmed.startsWith('=') ? trimmed : `=${trimmed}`;
}

function normalizedExpressions(values: string[]): string[] | null {
  const result: string[] = [];
  for (const value of values) {
    const expression = normalizedExpression(value);
    if (expression === null) return null;
    result.push(expression);
  }
  return result;
}

/**
 * Valor de `BreakLocation` que escribe el comando (ver `applySetGroupPageBreaks`),
 * o `undefined` si no hay ningún salto marcado.
 */
function breakLocationOf(command: SetGroupPageBreaksCommand): BreakLocationValue | undefined {
  if (command.start && command.end) return 'StartAndEnd';
  if (command.start) return 'Start';
  if (command.end) return 'End';
  if (command.between) return 'Between';
  return undefined;
}

/** `PageBreak` que ya lleva un `BreakLocation` con valor de salto real. */
function hasManagedLocation(pageBreak: RdlcNode): boolean {
  const location = pageBreak.child('BreakLocation')?.text();
  return (
    location === 'Start' ||
    location === 'End' ||
    location === 'Between' ||
    location === 'StartAndEnd'
  );
}

/**
 * Nombre del grupo nuevo a partir de la expresión (`=Fields!X.Value` → `X`,
 * como RB) y **único** entre los nombres de ámbito del informe (`Group`,
 * `DataSet` y los **report items**: un grupo no puede llamarse como un textbox,
 * test BUG-11). Si ya existe, añade 1, 2…
 */
function nextGroupName(ctx: CommandContext, expression: string): string {
  const taken = collectScopeNames(ctx.root);
  // Los items no están en `ctx.root` como `<Group>`: viven en el índice.
  for (const name of ctx.index.names()) taken.add(name.toLowerCase());
  const base = groupNameBase(expression);
  let name = base;
  for (let index = 1; taken.has(name.toLowerCase()); index += 1) name = `${base}${index}`;
  return name;
}

function collectScopeNames(root: RdlcNode): Set<string> {
  const names = new Set<string>();
  const walk = (node: RdlcNode): void => {
    if (node.tagName === 'Group' || node.tagName === 'DataSet') {
      const name = node.attribute('Name');
      if (name) names.add(name.toLowerCase());
    }
    for (const child of node.children()) walk(child);
  };
  walk(root);
  return names;
}

/** Base del nombre: el primer campo de la expresión, o la expresión saneada. */
function groupNameBase(expression: string): string {
  const field = /Fields!([A-Za-z_]\w*)\.Value/.exec(expression);
  const raw = field?.[1] ?? expression;
  const cleaned = raw
    .replace(/^[\s=]+/, '')
    .replace(/[^\w]+/g, '_')
    // El lookbehind evita reintentar desde cada `_` de una racha (coste cuadrático).
    .replace(/^_+|(?<!_)_+$/g, '')
    .slice(0, 48);
  return cleaned === '' ? 'Group' : cleaned;
}
