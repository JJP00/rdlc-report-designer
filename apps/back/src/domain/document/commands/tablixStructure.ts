import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { formatLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import { applyCommand } from './applyCommand.js';
import {
  inverseCommands,
  type CommandContext,
  type CommandOutcome,
  type DomainCommand,
} from './CommandContext.js';
import { nextItemName } from './insertItem.js';
import {
  detach,
  insertAfterTags,
  restore,
  setNodeTextChange,
  type Detached,
  type TextChange,
} from './nodeChanges.js';
import {
  leafAt,
  leafInsertionPoint,
  memberChainAt,
  memberLeafRange,
  positionedCells,
  rowSpanCoverage,
  tablixCells,
  tablixColumns,
  tablixRows,
  usesSlotCells,
  type PositionedCell,
} from './tablixParts.js';

/**
 * Estructura del Tablix (F2 parte 3): añadir/quitar filas y columnas.
 *
 * Reglas:
 * - La rejilla manda: cada fila del `TablixBody` es una hoja de
 *   `TablixRowHierarchy` (y cada columna de `TablixColumnHierarchy`); los
 *   comandos insertan/eliminan **ambos** a la vez.
 * - Las celdas fusionadas se respetan: insertar en medio de un `RowSpan`/
 *   `ColSpan` lo alarga y la fila/columna nueva nace con celdas de relleno
 *   (vacías) en las posiciones cubiertas; al eliminar, los spans que pasan por
 *   encima se acortan. Si la operación dejaría filas huérfanas (una celda con
 *   `RowSpan` que se elimina) o la rejilla sin filas/columnas, se rechaza con un
 *   motivo.
 * - Convención de fusión: BC/SSRS escriben **una `TablixCell` por columna** y
 *   dejan celdas de relleno vacías bajo cada `ColSpan`; esas filas se mantienen
 *   así al fusionar (la celda cubierta se vacía, no se quita), separar (se
 *   rellena el hueco existente) y al añadir/quitar columnas (el relleno nace o
 *   desaparece con la columna). Las filas ya fusionadas por versiones anteriores
 *   del editor (solo anclas) conservan su forma.
 * - Las celdas nuevas nacen con un **Textbox vacío** dentro (como Report
 *   Builder y como al separar celdas): listas para escribir y seleccionables,
 *   sin celdas muertas. Sin `Width/Height`: el tamaño lo pone la celda.
 * - Las celdas nuevas **heredan el formato** (solo el estilo visual: `Style` del
 *   Textbox, del primer párrafo y del primer run; nunca nombre, acciones ni
 *   visibilidad) de la vecina del lado **opuesto** al de la inserción: insertar
 *   encima/izquierda copia la fila/columna que se corre; debajo/derecha, la
 *   anterior. En el borde de la tabla se usa la otra. El texto sigue vacío.
 * - El inverso usa `setNodeText` (texto exacto anterior de cada span) y
 *   `restoreNode`/`removeNode`: el undo vuelve al XML byte a byte.
 * - La **fusión** solo combina celdas contiguas de una misma fila (un tramo
 *   horizontal): los bloques verticales se rechazan para no descartar el
 *   contenido de celdas de otras filas. Las fusiones verticales que ya vengan
 *   en el fichero se respetan y se pueden separar con `unmergeCells`.
 */

export type AddRowCommand = Extract<RdlcCommand, { cmd: 'addRow' }>;
export type DeleteRowCommand = Extract<RdlcCommand, { cmd: 'deleteRow' }>;
export type AddColumnCommand = Extract<RdlcCommand, { cmd: 'addColumn' }>;
export type DeleteColumnCommand = Extract<RdlcCommand, { cmd: 'deleteColumn' }>;
export type DeleteRowsCommand = Extract<RdlcCommand, { cmd: 'deleteRows' }>;
export type DeleteColumnsCommand = Extract<RdlcCommand, { cmd: 'deleteColumns' }>;
export type MergeCellsCommand = Extract<RdlcCommand, { cmd: 'mergeCells' }>;
export type UnmergeCellsCommand = Extract<RdlcCommand, { cmd: 'unmergeCells' }>;

const DEFAULT_ROW_HEIGHT: Length = { value: 0.5, unit: 'cm' };
const DEFAULT_COLUMN_WIDTH: Length = { value: 2, unit: 'cm' };

/* ------------------------------- addRow --------------------------------- */

export type AddRowOutsideGroupCommand = Extract<RdlcCommand, { cmd: 'addRowOutsideGroup' }>;
export type AddRowInsideGroupCommand = Extract<RdlcCommand, { cmd: 'addRowInsideGroup' }>;

/** Plan de inserción de fila: dónde va en el body y dónde su miembro. */
interface RowInsertPlan {
  /** Índice del body donde nace la fila. */
  row: number;
  /** Contenedor e índice del `TablixMember` nuevo. */
  member: { container: RdlcNode; index: number };
}

export type AddTotalRowCommand = Extract<RdlcCommand, { cmd: 'addTotalRow' }>;

export function applyAddRow(
  ctx: CommandContext,
  command: AddRowCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, members } = parts.value;

  if (command.row > rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  // Miembro estático en la posición de hoja equivalente (dentro del grupo).
  return performAddRow(
    ctx,
    parts.value,
    {
      row: command.row,
      member: leafInsertionPoint(members, command.row),
    },
    command.height,
    command.where === 'below' ? 'previous' : 'next',
  );
}

/**
 * Fila **fuera del grupo** que contiene la fila `row`: se apoya en el grupo más
 * interno de su cadena (si el propio miembro es un grupo hoja, ese mismo) y el
 * nuevo miembro se inserta en el contenedor del padre, antes o después del
 * grupo; la fila del body nace pegada a su borde.
 */
export function applyAddRowOutsideGroup(
  ctx: CommandContext,
  command: AddRowOutsideGroupCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, hierarchy } = parts.value;

  if (command.row >= rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const chain = memberChainAt(hierarchy, command.row);
  if (!chain || chain.length === 0) {
    return left(
      CommandRejectedError.of('rowHierarchyMemberMissing', {
        id: command.id,
        row: command.row,
      }),
    );
  }

  // El grupo más interno de la cadena (el propio miembro puede ser grupo hoja).
  const group = [...chain].reverse().find((ref) => ref.member.child('Group'));
  if (!group) {
    return left(CommandRejectedError.of('rowNotInAGroup'));
  }

  const range = memberLeafRange(hierarchy, group.member);
  if (!range) {
    return left(CommandRejectedError.of('groupLeafRangeMissing'));
  }

  const above = command.where === 'above';
  return performAddRow(
    ctx,
    parts.value,
    {
      // La fila nace pegada al borde del grupo (encima o debajo de sus hojas).
      row: above ? range.start : range.end + 1,
      member: { container: group.container, index: above ? group.index : group.index + 1 },
    },
    command.height,
    above ? 'next' : 'previous',
  );
}

/**
 * Fila **dentro del grupo** que contiene la fila `row`, pegada a ella. Si el
 * grupo es hoja (su fila ES el grupo), se convierte en contenedor con la fila
 * original como primer miembro; el body no cambia de orden.
 */
export function applyAddRowInsideGroup(
  ctx: CommandContext,
  command: AddRowInsideGroupCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, hierarchy } = parts.value;

  if (command.row >= rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const chain = memberChainAt(hierarchy, command.row);
  if (!chain || chain.length === 0) {
    return left(
      CommandRejectedError.of('rowHierarchyMemberMissing', {
        id: command.id,
        row: command.row,
      }),
    );
  }

  const leaf = chain[chain.length - 1]!;
  const group = [...chain].reverse().find((ref) => ref.member.child('Group'));
  if (!group) {
    return left(CommandRejectedError.of('rowNotInAGroup'));
  }

  const above = command.where === 'above';
  const created: RdlcNode[] = [];
  let member: RowInsertPlan['member'];

  if (group.member.equals(leaf.member)) {
    // Grupo hoja: la fila original pasa a ser su primer miembro (mismo body).
    const members = group.member.createElement('TablixMembers');
    members.appendChild(members.createElement('TablixMember'));
    insertAfterTags(group.member, members, ['Group', 'SortExpressions', 'TablixHeader']);
    created.push(members);
    member = { container: members, index: above ? 0 : 1 };
  } else {
    member = {
      container: leaf.container,
      index: above ? leaf.index : leaf.index + 1,
    };
  }

  const outcome = performAddRow(
    ctx,
    parts.value,
    { row: above ? command.row : command.row + 1, member },
    command.height,
    above ? 'next' : 'previous',
  );
  if (outcome.isLeft()) {
    // Un rechazo no pasa por el journal: el grupo hoja vuelve a quedar como estaba.
    for (const node of created) node.remove();
    return outcome;
  }

  // El inverso quita también el contenedor creado al convertir el grupo hoja.
  return right({
    inverse: [
      ...inverseCommands(outcome.value),
      ...created.map((node) => ({ cmd: 'removeNode', node }) as const),
    ],
    snapshotOut: true,
  });
}

/* ------------------------------ addTotalRow ------------------------------ */

/**
 * F2.c · fila de **totales del grupo**: inserta una fila estática pegada al
 * grupo que contiene `row` (como `addRowOutsideGroup`) y precarga cada celda con
 * el agregado de su columna, con el ámbito del grupo. La heurística es
 * documental (el corpus de BC no declara tipos de campo): si el campo del
 * detalle aparece en algún `Sum(` del informe, el total es `=Sum(...)`; si no,
 * `=First(...)` (total de un campo no aditivo). Las columnas cuya expresión de
 * detalle referencia varios campos quedan vacías.
 */
export function applyAddTotalRow(
  ctx: CommandContext,
  command: AddTotalRowCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, hierarchy, columns } = parts.value;

  if (command.row >= rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const chain = memberChainAt(hierarchy, command.row);
  if (!chain || chain.length === 0) {
    return left(
      CommandRejectedError.of('rowHierarchyMemberMissing', {
        id: command.id,
        row: command.row,
      }),
    );
  }

  const group = [...chain].reverse().find((ref) => ref.member.child('Group'));
  if (!group) {
    return left(CommandRejectedError.of('rowNotInAGroup'));
  }

  const range = memberLeafRange(hierarchy, group.member);
  if (!range) {
    return left(CommandRejectedError.of('groupLeafRangeMissing'));
  }

  const textFor = totalExpressions(ctx.root, rows, columns.length, range, group.member);

  const above = command.where === 'above';
  return performAddRow(
    ctx,
    parts.value,
    {
      row: above ? range.start : range.end + 1,
      member: { container: group.container, index: above ? group.index : group.index + 1 },
    },
    command.height,
    above ? 'next' : 'previous',
    textFor,
  );
}

/** Agregado de cada columna para la fila de totales (o vacío). */
function totalExpressions(
  root: RdlcNode,
  rows: RdlcNode[],
  columnCount: number,
  range: { start: number; end: number },
  groupMember: RdlcNode,
): (column: number) => string | undefined {
  const name = groupMember.child('Group')?.attribute('Name');
  const scope = name ? `, "${name}"` : '';
  const summed = collectSummedFields(root);
  const byColumn: (string | undefined)[] = [];

  for (let column = 0; column < columnCount; column += 1) {
    const field = detailFieldAt(rows, range, column, columnCount);
    if (field === undefined) {
      byColumn.push(undefined);
      continue;
    }
    const aggregate = summed.has(field) ? 'Sum' : 'First';
    byColumn.push(`=${aggregate}(Fields!${field}.Value${scope})`);
  }

  return (column) => byColumn[column];
}

/**
 * Campo del detalle de una columna: la **última** fila del grupo cuya celda
 * declara una expresión con **un único campo** referenciado — vale
 * `=Fields!X.Value`, `=Sum(Fields!X.Value)` o `=Format(Fields!X.Value)`. Las
 * filas de resumen con `ColSpan` suelen estar encima del detalle y no mandan, y
 * las expresiones con varios campos (totales compuestos) se ignoran.
 */
function detailFieldAt(
  rows: RdlcNode[],
  range: { start: number; end: number },
  column: number,
  columnCount: number,
): string | undefined {
  for (let index = range.end; index >= range.start; index -= 1) {
    const row = rows[index];
    if (!row) continue;
    const entry = positionedCells(row, columnCount).find(
      (cell) => !cell.placeholder && column >= cell.col && column < cell.col + cell.colSpan,
    );
    if (!entry) continue;
    const content = entry.cell
      .child('CellContents')
      ?.children()
      .find((child) => child.tagName !== 'ColSpan' && child.tagName !== 'RowSpan');
    const value = content
      ?.child('Paragraphs')
      ?.child('Paragraph')
      ?.child('TextRuns')
      ?.child('TextRun')
      ?.child('Value')
      ?.text();
    const field = value ? uniqueFieldReference(value) : undefined;
    if (field) return field;
  }
  return undefined;
}

/** Campo único referenciado por una expresión (`undefined` si hay 0 o varios). */
function uniqueFieldReference(expression: string): string | undefined {
  if (!expression.startsWith('=')) return undefined;
  const refs = [...expression.matchAll(/Fields!([A-Za-z_]\w*)\.Value/g)].map((match) => match[1]!);
  if (refs.length === 0) return undefined;
  return new Set(refs).size === 1 ? refs[0] : undefined;
}

/** Campos que el informe ya agrega con `Sum(` en algún `<Value>`. */
function collectSummedFields(root: RdlcNode): Set<string> {
  const fields = new Set<string>();
  const walk = (node: RdlcNode): void => {
    if (node.tagName === 'Value') {
      const text = node.text() ?? '';
      if (/\bSum\s*\(/.test(text)) {
        for (const match of text.matchAll(/Fields!([A-Za-z_]\w*)\.Value/g)) {
          fields.add(match[1]!);
        }
      }
    }
    for (const child of node.children()) walk(child);
  };
  walk(root);
  return fields;
}

/** Crea la fila (con sus celdas) y el miembro, y devuelve el inverso común. */
function performAddRow(
  ctx: CommandContext,
  parts: TablixParts,
  plan: RowInsertPlan,
  height: Length | undefined,
  /** Vecina que presta el formato: la fila que baja (`next`) o la anterior (`previous`). */
  copyFrom: 'next' | 'previous',
  /** Expresión de la celda de cada columna (filas de totales): vacío si `undefined`. */
  textFor?: (column: number) => string | undefined,
): Either<DomainError, CommandOutcome> {
  const { body, rowsContainer, columns, rows } = parts;

  // Una jerarquía con más hojas que filas puede pedir una posición más allá del
  // final del body: no hay dónde poner la fila.
  if (plan.row > rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: parts.id, row: plan.row }));
  }

  // Formato de la fila vecina, leído **antes** de tocar los spans de la rejilla.
  const reference = neighborIndex(rows.length, plan.row, copyFrom);
  const formats = columns.map((_, column) =>
    reference === undefined ? undefined : formatSourceAt(rows, reference, column, columns.length),
  );

  const { covered, spanning } = coverByRowSpan(rows, plan.row, columns.length);
  if (covered.every(Boolean)) {
    return left(CommandRejectedError.of('rowCoveredByMergedCells'));
  }
  // Superado el rechazo, los `RowSpan` que pasan por la fila nueva se alargan.
  const changes: TextChange[] = [];
  for (const entry of spanning) writeSpan(entry.cell, 'RowSpan', entry.rowSpan + 1, changes);

  // Fila nueva (vacía) con una celda por columna descubierta.
  const created: RdlcNode[] = [];
  const row = body.createElement('TablixRow');
  row.appendChild(
    row.createElement(
      'Height',
      height ? formatLength(height) : referenceText(rows, reference, 'Height', DEFAULT_ROW_HEIGHT),
    ),
  );
  const cells = row.createElement('TablixCells');
  const takenNames = new Set<string>();
  for (let column = 0; column < columns.length; column += 1) {
    // La columna cubierta por un `RowSpan` de arriba nace como celda de relleno:
    // la fila mantiene una celda por columna (convención SSRS/BC).
    if (covered[column]) cells.appendChild(row.createElement('TablixCell'));
    else {
      cells.appendChild(
        createCellWithTextbox(ctx, row, takenNames, textFor?.(column), formats[column]),
      );
    }
  }
  row.appendChild(cells);
  rowsContainer.insertChildAt(row, plan.row);
  created.push(row);

  const member = plan.member.container.createElement('TablixMember');
  plan.member.container.insertChildAt(member, plan.member.index);
  created.push(member);

  return right({
    inverse: [
      ...changes.map(setNodeTextChange),
      ...created.map((node) => ({ cmd: 'removeNode', node }) as const),
    ],
    snapshotOut: true,
  });
}

/* ------------------------------ deleteRow -------------------------------- */

export function applyDeleteRow(
  ctx: CommandContext,
  command: DeleteRowCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { columns, hierarchy, rows } = parts.value;

  if (rows.length <= 1) {
    return left(CommandRejectedError.of('tablixNeedsRow'));
  }
  if (command.row >= rows.length) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const row = rows[command.row]!;
  for (const entry of positionedCells(row, columns.length)) {
    if (entry.rowSpan > 1) {
      return left(CommandRejectedError.of('rowHasVerticalMerge'));
    }
  }

  const leaf = leafAt(hierarchy, command.row);
  if (!leaf) {
    return left(
      CommandRejectedError.of('rowHierarchyMemberMissing', {
        id: command.id,
        row: command.row,
      }),
    );
  }

  const changes: TextChange[] = [];
  for (let index = 0; index < command.row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columns.length)) {
      if (entry.rowSpan <= 1 || index + entry.rowSpan <= command.row) continue;
      writeSpan(entry.cell, 'RowSpan', entry.rowSpan - 1, changes);
    }
  }

  const rowRestore = detach(row);
  const memberRestore = detach(leaf.member);
  const emptyContainers = removeEmptyContainers(leaf.container);

  return right({
    inverse: [
      ...changes.map(setNodeTextChange),
      restore(rowRestore, row),
      restore(memberRestore, leaf.member),
      ...emptyContainers.map(({ node, restore: position }) => restore(position, node)),
    ],
    snapshotOut: true,
  });
}

/* ------------------------------ addColumn -------------------------------- */

export function applyAddColumn(
  ctx: CommandContext,
  command: AddColumnCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { body, columns, columnsContainer, rows, columnMembers } = parts.value;

  if (command.column > columns.length) {
    return left(
      CommandRejectedError.of('columnOutOfTablix', { id: command.id, column: command.column }),
    );
  }

  const columnCount = columns.length;
  const changes: TextChange[] = [];
  const created: RdlcNode[] = [];

  // Una decisión por fila, **antes** de tocarla: si la columna nueva cae dentro
  // de un `ColSpan`, el ancla crece y —en las filas SSRS/BC (una celda por
  // columna)— nace una celda de relleno en el hueco; si no, la fila gana una
  // celda con textbox. Leer la fila otra vez tras mutarla la interpretaría con
  // el recuento de columnas viejo (doble inserción: `TextboxN` + relleno).
  const takenNames = new Set<string>();
  // Formato de la columna vecina por fila, leído **antes** de mutar ninguna fila
  // (insertar celdas desplazaría las posiciones de rejilla).
  const reference = neighborIndex(
    columnCount,
    command.column,
    command.where === 'right' ? 'previous' : 'next',
  );
  const formats = rows.map((_, rowIndex) =>
    reference === undefined ? undefined : formatSourceAt(rows, rowIndex, reference, columnCount),
  );
  // Las decisiones leen filas de arriba, así que se toman todas sobre la rejilla
  // intacta: una fila ya mutada se malinterpreta con el recuento viejo.
  const decisions = rows.map((row, rowIndex) => {
    // Las columnas que un `RowSpan` de arriba cubre en esta fila son las que
    // delatan la convención SSRS/BC aunque no haya `ColSpan` que desborde.
    const covered = rowSpanCoverage(rows, rowIndex, columnCount);
    return {
      slot: usesSlotCells(row, columnCount, covered),
      containing: positionedCells(row, columnCount, covered).find(
        (entry) =>
          !entry.placeholder &&
          entry.colSpan > 1 &&
          entry.col < command.column &&
          command.column < entry.col + entry.colSpan,
      ),
      underRowSpan: coveredAtColumn(rows, rowIndex, command.column, columnCount),
    };
  });
  rows.forEach((row, rowIndex) => {
    const { slot, containing, underRowSpan } = decisions[rowIndex]!;

    if (containing) {
      writeSpan(containing.cell, 'ColSpan', containing.colSpan + 1, changes);
      if (slot) {
        const cells = row.child('TablixCells');
        if (cells) {
          const placeholder = row.createElement('TablixCell');
          cells.insertChildAt(placeholder, command.column);
          created.push(placeholder);
        }
      }
      return;
    }

    if (underRowSpan) {
      // La columna nueva cae dentro de un `RowSpan` de arriba: en las filas
      // SSRS/BC nace su celda de relleno (una `TablixCell` por columna).
      if (slot) {
        const cells = row.child('TablixCells');
        if (cells) {
          const placeholder = row.createElement('TablixCell');
          cells.insertChildAt(placeholder, command.column);
          created.push(placeholder);
        }
      }
      return;
    }
    const cells = row.child('TablixCells');
    if (!cells) return;
    const position = insertCellPosition(row, command.column, columnCount, slot);
    const cell = createCellWithTextbox(ctx, cells, takenNames, undefined, formats[rowIndex]);
    cells.insertChildAt(cell, position);
    created.push(cell);
  });

  // Columna nueva en la rejilla y su hoja en la jerarquía de columnas.
  const column = body.createElement('TablixColumn');
  column.appendChild(
    column.createElement(
      'Width',
      command.width
        ? formatLength(command.width)
        : referenceText(columns, reference, 'Width', DEFAULT_COLUMN_WIDTH),
    ),
  );
  columnsContainer.insertChildAt(column, command.column);
  created.push(column);

  const point = leafInsertionPoint(columnMembers, command.column);
  const member = point.container.createElement('TablixMember');
  point.container.insertChildAt(member, point.index);
  created.push(member);

  return right({
    inverse: [
      ...changes.map(setNodeTextChange),
      ...created.map((node) => ({ cmd: 'removeNode', node }) as const),
    ],
    snapshotOut: true,
  });
}

/* ----------------------------- deleteColumn ------------------------------ */

export function applyDeleteColumn(
  ctx: CommandContext,
  command: DeleteColumnCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { columns, rows, columnHierarchy } = parts.value;

  if (columns.length <= 1) {
    return left(CommandRejectedError.of('tablixNeedsColumn'));
  }
  if (command.column >= columns.length) {
    return left(
      CommandRejectedError.of('columnOutOfTablix', { id: command.id, column: command.column }),
    );
  }

  const leaf = leafAt(columnHierarchy, command.column);
  if (!leaf) {
    return left(
      CommandRejectedError.of('columnHierarchyMemberMissing', {
        id: command.id,
        column: command.column,
      }),
    );
  }

  const columnCount = columns.length;
  // Todas las filas se validan **antes** de tocar ninguna: un rechazo no pasa
  // por el journal y lo ya borrado no se podría deshacer.
  const targets: { row: RdlcNode; entry: PositionedCell }[] = [];
  for (const row of rows) {
    const entry = cellCovering(row, command.column, columnCount);
    if (!entry) {
      return left(
        CommandRejectedError.of('gridDoesNotCoverColumn', {
          id: command.id,
          column: command.column,
        }),
      );
    }
    if (entry.colSpan === 1 && entry.rowSpan > 1) {
      return left(CommandRejectedError.of('columnHasVerticalMerge'));
    }
    targets.push({ row, entry });
  }

  const changes: TextChange[] = [];
  const removedCells: { node: RdlcNode; restore: Detached }[] = [];
  for (const { row, entry } of targets) {
    const slot = usesSlotCells(row, columnCount);

    if (entry.colSpan === 1) {
      removedCells.push({ node: entry.cell, restore: detach(entry.cell) });
      continue;
    }

    // La columna cae dentro de un `ColSpan`: el ancla se acorta y, en las filas
    // SSRS/BC (una celda por columna), desaparece la celda de relleno que la
    // representaba (la última si la columna es el propio ancla).
    writeSpan(entry.cell, 'ColSpan', entry.colSpan - 1, changes);
    if (slot) {
      const cell =
        tablixCells(row)[
          entry.col === command.column ? entry.col + entry.colSpan - 1 : command.column
        ];
      if (cell) removedCells.push({ node: cell, restore: detach(cell) });
    }
  }

  const column = columns[command.column]!;
  const columnRestore = detach(column);
  const memberRestore = detach(leaf.member);
  const emptyContainers = removeEmptyContainers(leaf.container);

  return right({
    inverse: [
      ...changes.map(setNodeTextChange),
      ...removedCells.map(({ node, restore: position }) => restore(position, node)),
      restore(columnRestore, column),
      restore(memberRestore, leaf.member),
      ...emptyContainers.map(({ node, restore: position }) => restore(position, node)),
    ],
    snapshotOut: true,
  });
}

/* ------------------------- borrado en lote ------------------------------- */

/** Varias filas en un solo comando (un paso de undo), de abajo hacia arriba. */
export function applyDeleteRows(
  ctx: CommandContext,
  command: DeleteRowsCommand,
): Either<DomainError, CommandOutcome> {
  return deleteMany(
    ctx,
    [...command.rows].sort((a, b) => b - a),
    (context, row) => applyDeleteRow(context, { cmd: 'deleteRow', id: command.id, row }),
  );
}

/** Varias columnas en un solo comando (un paso de undo), de derecha a izquierda. */
export function applyDeleteColumns(
  ctx: CommandContext,
  command: DeleteColumnsCommand,
): Either<DomainError, CommandOutcome> {
  return deleteMany(
    ctx,
    [...command.columns].sort((a, b) => b - a),
    (context, column) =>
      applyDeleteColumn(context, { cmd: 'deleteColumn', id: command.id, column }),
  );
}

function deleteMany(
  ctx: CommandContext,
  indexes: number[],
  apply: (ctx: CommandContext, index: number) => Either<DomainError, CommandOutcome>,
): Either<DomainError, CommandOutcome> {
  const inverse: DomainCommand[] = [];
  for (const index of indexes) {
    const result = apply(ctx, index);
    if (result.isLeft()) {
      // Atómico: un rechazo deshace los borrados ya aplicados (mismo contrato
      // que `applyBatch`/`insertClones`); el documento queda como estaba.
      for (const undo of [...inverse].reverse()) applyCommand(ctx, undo);
      return left(result.value);
    }
    inverse.push(...inverseCommands(result.value));
  }
  return right({ inverse, snapshotOut: true });
}

/* --------------------------- combinar celdas ----------------------------- */

export function applyMergeCells(
  ctx: CommandContext,
  command: MergeCellsCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, columns } = parts.value;
  const columnCount = columns.length;

  const { rowSpan, colSpan } = command;
  // Solo tramos horizontales: una fusión que se come celdas de otras filas
  // descarta su contenido (las celdas cubiertas se eliminan) y no se admite.
  if (rowSpan > 1) {
    return left(CommandRejectedError.of('mergeNeedsSingleRow'));
  }
  if (colSpan <= 1) {
    return left(CommandRejectedError.of('mergeSingleCell'));
  }

  const row1 = command.row + rowSpan;
  const col1 = command.col + colSpan;
  if (row1 > rows.length || col1 > columns.length) {
    return left(CommandRejectedError.of('mergeOutOfTablix', { id: command.id }));
  }

  const anchor = positionedCells(rows[command.row]!, columnCount).find(
    (entry) => entry.col === command.col && !entry.placeholder,
  );
  if (!anchor) {
    return left(
      CommandRejectedError.of('cellMissing', {
        id: command.id,
        row: command.row,
        col: command.col,
      }),
    );
  }

  // La selección debe ser un rectángulo de celdas simples (sin fusiones previas
  // dentro ni celdas que la crucen) para que el resultado sea predecible.
  for (let row = command.row; row < row1; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      const inside = entry.col >= command.col && entry.col < col1;
      if (!inside) {
        if (
          entry.col < command.col &&
          row >= command.row &&
          entry.col + entry.colSpan > command.col
        ) {
          return left(CommandRejectedError.of('selectionCutsMergedCell'));
        }
        continue;
      }
      if (entry.col + entry.colSpan > col1 || row + entry.rowSpan > row1) {
        return left(CommandRejectedError.of('selectionCutsMergedCell'));
      }
      // El ancla ya fusionada se reconoce por **nodo**, no por identidad del
      // objeto `PositionedCell` (cada `positionedCells` devuelve objetos nuevos):
      // ampliar una fusión existente es válido; otra celda fusionada no.
      if (!entry.cell.equals(anchor.cell) && (entry.colSpan > 1 || entry.rowSpan > 1)) {
        return left(CommandRejectedError.of('selectionHasMergedCells'));
      }
    }
  }
  for (let row = 0; row < command.row; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      const reachesRow = row + entry.rowSpan > command.row;
      const overlapsCols = entry.col + entry.colSpan > command.col && entry.col < col1;
      if (reachesRow && overlapsCols) {
        return left(CommandRejectedError.of('selectionCrossesVerticalMerge'));
      }
    }
  }

  const changes: TextChange[] = [];
  const removed: { node: RdlcNode; restore: Detached }[] = [];
  const created: RdlcNode[] = [];

  // Las celdas cubiertas se vacían antes de escribir el span del ancla (si se
  // escribiera antes, el `ColSpan` desplazaría sus columnas). BC/SSRS exigen
  // **una celda por columna**: las cubiertas **se quedan** como relleno (solo
  // pierden su `CellContents`); si se quitaran, Report Builder lanza «El índice
  // estaba fuera del intervalo» al abrir el informe. El undo lo restaura.
  for (let row = command.row; row < row1; row += 1) {
    for (const entry of positionedCells(rows[row]!, columnCount)) {
      if (row === command.row && entry.cell.equals(anchor.cell)) continue;
      if (entry.col < command.col || entry.col >= col1) continue;
      if (entry.placeholder) continue;
      const contents = entry.cell.child('CellContents');
      if (contents) removed.push({ node: contents, restore: detach(contents) });
    }
  }

  writeMergeSpan(anchor.cell, 'ColSpan', colSpan, changes, removed, created);
  writeMergeSpan(anchor.cell, 'RowSpan', rowSpan, changes, removed, created);

  return right({
    inverse: [
      ...changes.map(setNodeTextChange),
      ...removed.map(({ node, restore: position }) => restore(position, node)),
      ...created.map((node) => ({ cmd: 'removeNode', node }) as const),
    ],
    snapshotOut: true,
  });
}

export function applyUnmergeCells(
  ctx: CommandContext,
  command: UnmergeCellsCommand,
): Either<DomainError, CommandOutcome> {
  const parts = tablixParts(ctx, command.id);
  if (parts.isLeft()) return left(parts.value);
  const { rows, columns } = parts.value;
  const columnCount = columns.length;

  const row = rows[command.row];
  if (!row) {
    return left(CommandRejectedError.of('rowOutOfTablix', { id: command.id, row: command.row }));
  }

  const entry = positionedCells(row, columnCount).find(
    (candidate) => candidate.col === command.col && !candidate.placeholder,
  );
  if (!entry) {
    return left(
      CommandRejectedError.of('cellMissing', {
        id: command.id,
        row: command.row,
        col: command.col,
      }),
    );
  }
  if (entry.colSpan === 1 && entry.rowSpan === 1) {
    return left(CommandRejectedError.of('cellNotMerged'));
  }

  const removed: { node: RdlcNode; restore: Detached }[] = [];
  // Convención de cada fila del rango **antes** de quitar el span (después ya
  // no habría rellenos que rellenar): la cobertura por `RowSpan` es la que
  // delata las celdas de relleno de la convención SSRS/BC.
  const coverage: boolean[][] = [];
  for (let index = command.row; index < command.row + entry.rowSpan; index += 1) {
    coverage[index] = rowSpanCoverage(rows, index, columnCount);
  }
  const anchorSlot = usesSlotCells(row, columnCount, coverage[command.row]);
  removeSpanNode(entry.cell, 'ColSpan', removed);
  removeSpanNode(entry.cell, 'RowSpan', removed);

  const created: RdlcNode[] = [];
  const takenNames = new Set<string>();
  // Las celdas que quedan libres heredan el formato de la celda fusionada.
  const format = cellTextbox(entry.cell);
  for (let index = command.row; index < command.row + entry.rowSpan; index += 1) {
    const target = rows[index];
    if (!target) continue;
    const cells = target.child('TablixCells');
    if (!cells) continue;
    const slot =
      index === command.row ? anchorSlot : usesSlotCells(target, columnCount, coverage[index]);
    for (let column = command.col; column < command.col + entry.colSpan; column += 1) {
      if (index === command.row && column === command.col) continue;
      // SSRS/BC: la columna cubierta ya existe como celda de relleno; se rellena
      // en su sitio. Editor: se inserta una celda nueva (nace con textbox).
      if (slot) {
        const placeholder = tablixCells(target)[column];
        if (placeholder && !placeholder.child('CellContents')) {
          fillCellWithTextbox(ctx, placeholder, takenNames, created, format);
        }
        continue;
      }
      const position = insertCellPosition(target, column, columnCount, slot);
      const cell = createCellWithTextbox(ctx, cells, takenNames, undefined, format);
      cells.insertChildAt(cell, position);
      created.push(cell);
    }
  }

  return right({
    inverse: [
      ...removed.map(({ node, restore: position }) => restore(position, node)),
      ...created.map((node) => ({ cmd: 'removeNode', node }) as const),
    ],
    snapshotOut: true,
  });
}

/* ------------------------------- helpers --------------------------------- */

interface TablixParts {
  id: string;
  body: RdlcNode;
  rowsContainer: RdlcNode;
  columnsContainer: RdlcNode;
  columns: RdlcNode[];
  rows: RdlcNode[];
  hierarchy: RdlcNode;
  members: RdlcNode;
  columnHierarchy: RdlcNode;
  columnMembers: RdlcNode;
}

/** Piezas obligatorias del Tablix; si falta alguna, el comando se rechaza. */
function tablixParts(ctx: CommandContext, id: string): Either<DomainError, TablixParts> {
  const tablix = ctx.index.get(id);
  if (!tablix) return left(CommandRejectedError.of('itemMissing', { id }));

  const body = tablix.child('TablixBody');
  const rowsContainer = body?.child('TablixRows');
  const columnsContainer = body?.child('TablixColumns');
  const hierarchy = tablix.child('TablixRowHierarchy');
  const members = hierarchy?.child('TablixMembers');
  const columnHierarchy = tablix.child('TablixColumnHierarchy');
  const columnMembers = columnHierarchy?.child('TablixMembers');

  if (
    !body ||
    !rowsContainer ||
    !columnsContainer ||
    !columnsContainer.children('TablixColumn').length ||
    !hierarchy ||
    !members ||
    !columnHierarchy ||
    !columnMembers
  ) {
    return left(CommandRejectedError.of('tablixIncomplete', { id }));
  }

  return right({
    id,
    body,
    rowsContainer,
    columnsContainer,
    columns: tablixColumns(tablix),
    rows: tablixRows(tablix),
    hierarchy,
    members,
    columnHierarchy,
    columnMembers,
  });
}

/**
 * Columnas cubiertas por un `RowSpan` que llega a la fila `row`, y las celdas
 * que habría que alargar. Solo lee: el llamador puede rechazar sin haber mutado.
 */
function coverByRowSpan(
  rows: RdlcNode[],
  row: number,
  columnCount: number,
): { covered: boolean[]; spanning: PositionedCell[] } {
  const covered = new Array<boolean>(columnCount).fill(false);
  const spanning: PositionedCell[] = [];
  for (let index = 0; index < row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columnCount)) {
      if (entry.placeholder || entry.rowSpan <= 1 || index + entry.rowSpan <= row) continue;
      for (let column = entry.col; column < entry.col + entry.colSpan; column += 1) {
        covered[column] = true;
      }
      spanning.push(entry);
    }
  }
  return { covered, spanning };
}

/** true si un `RowSpan` de una fila anterior cubre esa columna en la fila dada. */
function coveredAtColumn(
  rows: RdlcNode[],
  row: number,
  column: number,
  columnCount: number,
): boolean {
  for (let index = 0; index < row; index += 1) {
    for (const entry of positionedCells(rows[index]!, columnCount)) {
      if (entry.placeholder || entry.rowSpan <= 1 || index + entry.rowSpan <= row) continue;
      // La columna nueva queda dentro del `ColSpan` solo si está estrictamente
      // dentro: en los bordes, la celda se corre y no la cubre.
      if (entry.col < column && column < entry.col + entry.colSpan) return true;
    }
  }
  return false;
}

/** Celda ancla que cubre la columna (la que empieza en ella o un `ColSpan` que la pisa). */
function cellCovering(
  row: RdlcNode,
  column: number,
  columnCount: number,
): PositionedCell | undefined {
  return positionedCells(row, columnCount).find(
    (entry) => !entry.placeholder && entry.col <= column && column < entry.col + entry.colSpan,
  );
}

/** Índice donde insertar la celda de la columna nueva dentro de una fila. */
function insertCellPosition(
  row: RdlcNode,
  column: number,
  columnCount: number,
  /** Convención de la fila si el llamador ya la calculó (con cobertura de RowSpan). */
  slot = usesSlotCells(row, columnCount),
): number {
  // SSRS/BC: la celda i es la columna i, así que la celda nueva va en su índice.
  if (slot) return Math.min(column, tablixCells(row).length);
  const cells = positionedCells(row, columnCount);
  const index = cells.findIndex((entry) => entry.col >= column);
  return index === -1 ? tablixCells(row).length : cells[index]!.index;
}

function writeSpan(
  cell: RdlcNode,
  tag: 'ColSpan' | 'RowSpan',
  value: number,
  changes: TextChange[],
): void {
  const node = cell.child('CellContents')?.child(tag);
  if (!node) return;
  changes.push({ node, value: node.text() ?? '' });
  node.setText(String(value));
}

/**
 * Span del ancla de una fusión: escribe el tag si hace falta (`>1`), o lo quita
 * cuando la fusión no aplica en ese eje. Todo queda registrado para el undo.
 */
function writeMergeSpan(
  cell: RdlcNode,
  tag: 'ColSpan' | 'RowSpan',
  value: number,
  changes: TextChange[],
  removed: { node: RdlcNode; restore: Detached }[],
  created: RdlcNode[],
): void {
  const contents = cellContents(cell, created);
  const node = contents.child(tag);

  if (value > 1) {
    if (node) {
      changes.push({ node, value: node.text() ?? '' });
      node.setText(String(value));
    } else {
      const span = contents.createElement(tag, String(value));
      contents.appendChild(span);
      created.push(span);
    }
  } else if (node) {
    removed.push({ node, restore: detach(node) });
  }
}

/** `CellContents` de la celda, creándolo si falta (queda en `created` para el undo). */
function cellContents(cell: RdlcNode, created: RdlcNode[]): RdlcNode {
  const existing = cell.child('CellContents');
  if (existing) return existing;
  const contents = cell.createElement('CellContents');
  cell.insertChildAt(contents, 0);
  created.push(contents);
  return contents;
}

function removeSpanNode(
  cell: RdlcNode,
  tag: 'ColSpan' | 'RowSpan',
  removed: { node: RdlcNode; restore: Detached }[],
): void {
  const node = cell.child('CellContents')?.child(tag);
  if (node) removed.push({ node, restore: detach(node) });
}

/**
 * Celda nueva con un Textbox vacío dentro (sin `Top/Left/Width/Height`: el
 * tamaño lo pone la celda, como en BC). Al añadir una fila/columna o al separar
 * una fusión, la celda no queda muerta: nace lista para escribir, como un
 * control insertado en Report Builder.
 */
function createCellWithTextbox(
  ctx: CommandContext,
  parent: RdlcNode,
  taken: Set<string>,
  /** Texto/expresión inicial del textbox (filas de totales). */
  value?: string,
  /** Textbox de la celda vecina de la que copiar el formato. */
  format?: RdlcNode,
): RdlcNode {
  const cell = parent.createElement('TablixCell');
  cell.appendChild(contentsWithTextbox(ctx, cell, taken, value, format));
  return cell;
}

/**
 * Rellena una celda existente (un hueco de una fusión SSRS/BC) con un
 * `CellContents` + textbox vacío. El nodo creado se registra para el undo.
 */
function fillCellWithTextbox(
  ctx: CommandContext,
  cell: RdlcNode,
  taken: Set<string>,
  created: RdlcNode[],
  format?: RdlcNode,
): void {
  const contents = contentsWithTextbox(ctx, cell, taken, undefined, format);
  cell.appendChild(contents);
  created.push(contents);
}

/** `CellContents` con un Textbox vacío (sin longitudes: las pone la celda). */
function contentsWithTextbox(
  ctx: CommandContext,
  parent: RdlcNode,
  taken: Set<string>,
  value?: string,
  format?: RdlcNode,
): RdlcNode {
  const contents = parent.createElement('CellContents');
  const name = nextItemName(ctx, 'textbox', taken);
  taken.add(name);
  contents.appendChild(emptyTextbox(contents, name, value, format));
  return contents;
}

/** Textbox vacío con el orden canónico del XSD y sin longitudes. */
function emptyTextbox(
  parent: RdlcNode,
  name: string,
  value?: string,
  /** Textbox del que copiar el formato (solo estilos visuales, sin texto). */
  format?: RdlcNode,
): RdlcNode {
  const textbox = parent.createElement('Textbox');
  textbox.setAttribute('Name', name);
  textbox.appendChild(textbox.createElement('CanGrow', 'true'));

  const paragraphs = textbox.createElement('Paragraphs');
  const paragraph = paragraphs.createElement('Paragraph');
  const runs = paragraph.createElement('TextRuns');
  const run = runs.createElement('TextRun');
  run.appendChild(run.createElement('Value', value ?? ''));
  runs.appendChild(run);
  paragraph.appendChild(runs);
  paragraphs.appendChild(paragraph);
  textbox.appendChild(paragraphs);
  if (format) copyTextboxFormat(format, textbox, paragraph, run);
  return textbox;
}

/**
 * Copia el formato visual de `source` al textbox nuevo: el `Style` del Textbox
 * (bordes, fondo, relleno, alineación vertical…), el del **primer** párrafo
 * (`TextAlign`…) y el del **primer** run (fuente, tamaño, color, `Format`…). Solo
 * nodos `Style`: nombre, acciones, visibilidad y longitudes no se tocan. Cada
 * `Style` va tras el contenido del elemento (orden canónico de Report Builder).
 */
function copyTextboxFormat(
  source: RdlcNode,
  textbox: RdlcNode,
  paragraph: RdlcNode,
  run: RdlcNode,
): void {
  const sourceParagraph = source.child('Paragraphs')?.child('Paragraph');
  const sourceRun = sourceParagraph?.child('TextRuns')?.child('TextRun');

  const runStyle = sourceRun?.child('Style');
  if (runStyle) run.appendChild(runStyle.clone());
  const paragraphStyle = sourceParagraph?.child('Style');
  if (paragraphStyle) paragraph.appendChild(paragraphStyle.clone());
  const textboxStyle = source.child('Style');
  if (textboxStyle) textbox.appendChild(textboxStyle.clone());
}

/** Textbox de una celda (`undefined` si el contenido es otra cosa o no hay). */
function cellTextbox(cell: RdlcNode): RdlcNode | undefined {
  return cell.child('CellContents')?.child('Textbox');
}

/**
 * Índice de la fila/columna vecina que presta el formato a la que nace en
 * `index`: `next` es la que baja/se corre (`index`), `previous` la anterior; en el
 * borde se usa la otra. `undefined` si no hay ninguna.
 */
function neighborIndex(
  count: number,
  index: number,
  side: 'next' | 'previous',
): number | undefined {
  const next = index < count ? index : undefined;
  const previous = index - 1 >= 0 && index - 1 < count ? index - 1 : undefined;
  return side === 'next' ? (next ?? previous) : (previous ?? next);
}

/**
 * Textbox cuyo formato rige en la posición de rejilla (`row`, `column`): el de la
 * celda que la cubre (ancla de un `ColSpan`/`RowSpan`, subiendo por las filas si
 * un `RowSpan` de arriba la cubre). `undefined` si el contenido no es un Textbox.
 */
function formatSourceAt(
  rows: RdlcNode[],
  row: number,
  column: number,
  columnCount: number,
): RdlcNode | undefined {
  for (let index = row; index >= 0; index -= 1) {
    const current = rows[index];
    if (!current) continue;
    const covered = rowSpanCoverage(rows, index, columnCount);
    const entry = positionedCells(current, columnCount, covered).find(
      (candidate) =>
        !candidate.placeholder &&
        candidate.col <= column &&
        column < candidate.col + candidate.colSpan &&
        index + candidate.rowSpan > row,
    );
    // Relleno de un `RowSpan` (sin contenido) o fila sin celda ahí: mirar arriba.
    if (!entry?.cell.child('CellContents')) continue;
    return cellTextbox(entry.cell);
  }
  return undefined;
}

/**
 * Texto del tag en la fila/columna de referencia (la misma que presta el
 * formato; mantiene la unidad original). Sin referencia, el valor por defecto.
 */
function referenceText(
  nodes: RdlcNode[],
  reference: number | undefined,
  tag: string,
  fallback: Length,
): string {
  const neighbor = reference === undefined ? undefined : nodes[reference];
  return neighbor?.child(tag)?.text() ?? formatLength(fallback);
}

/** Nodo desprendido con la posición donde el undo debe restaurarlo. */
interface RemovedNode {
  node: RdlcNode;
  restore: Detached;
}

/**
 * Sube por la jerarquía quitando los contenedores que se quedaron vacíos y los
 * grupos que, tras perder a su única hija, quedarían como hojas **sin fila o
 * columna** del body (la jerarquía tendría más hojas que filas: informe
 * inválido en Report Builder).
 * Devuelve los nodos quitados del más interno al más externo (el journal los
 * restaura en orden inverso).
 */
function removeEmptyContainers(container: RdlcNode): RemovedNode[] {
  const removed: RemovedNode[] = [];
  let current: RdlcNode | null = container;

  while (current) {
    const parent: RdlcNode | null = current.parent;
    if (!parent) break;
    // El contenedor raíz de la jerarquía debe existir siempre.
    if (parent.tagName === 'TablixRowHierarchy' || parent.tagName === 'TablixColumnHierarchy') {
      break;
    }
    if (current.tagName === 'TablixMembers') {
      if (current.children('TablixMember').length > 0) break;
    } else if (current.tagName === 'TablixMember') {
      // Un miembro con `TablixMembers` sigue siendo un contenedor: no se toca.
      if (current.child('TablixMembers')) break;
    } else {
      break;
    }
    removed.push({ node: current, restore: detach(current) });
    current = parent;
  }

  return removed;
}
