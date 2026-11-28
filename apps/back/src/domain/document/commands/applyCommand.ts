import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import type { Either } from '../../../shared/either.js';
import type {
  AppliedCommand,
  CommandContext,
  CommandOutcome,
  DomainCommand,
} from './CommandContext.js';
import { applyDeleteItem } from './deleteItem.js';
import { applyDuplicateItem } from './duplicateItem.js';
import { applyInsertItem } from './insertItem.js';
import { applyInsertClone, applyInsertClones } from './insertClone.js';
import { applyInsertCellClones } from './pasteCells.js';
import { applyMoveItem } from './moveItem.js';
import { applySetLocation } from './setLocation.js';
import { applySetBounds } from './setBounds.js';
import { applyResizeColumn, applyResizeRow, applyResizeTable } from './resizeTablix.js';
import {
  applyAddColumn,
  applyAddRow,
  applyAddRowInsideGroup,
  applyAddRowOutsideGroup,
  applyAddTotalRow,
  applyDeleteColumn,
  applyDeleteColumns,
  applyDeleteRow,
  applyDeleteRows,
  applyMergeCells,
  applyUnmergeCells,
} from './tablixStructure.js';
import { applySetPageMargins } from './setPageMargins.js';
import { applySetPageSize } from './setPageSize.js';
import {
  applySetHeaderFooterOptions,
  applySetRegionHeight,
  applySetRegionPresent,
  applySetSectionWidth,
} from './pageRegions.js';
import { applySetParagraphs } from './setParagraphs.js';
import { applySetRunLabel } from './setRunLabel.js';
import { applySetImageOptions } from './setImageOptions.js';
import { applySetItemOptions } from './setItemOptions.js';
import { applySetMemberOptions } from './setMemberOptions.js';
import { applySetItemPageBreak } from './setItemPageBreak.js';
import { applySetTablixFilters } from './setTablixFilters.js';
import { applySetName } from './setName.js';
import { applySetReportCode } from './setReportCode.js';
import { applySetSize } from './setSize.js';
import { applySetStyle } from './setStyle.js';
import { applySetText } from './setText.js';
import { applySetVisibility } from './setVisibility.js';
import { applySetZIndex } from './setZIndex.js';
import { applySetMemberToggleItem, applySetMemberVisibility } from './memberVisibility.js';
import { applyBatch } from './batch.js';
import {
  applyAddColumnGroup,
  applyAddColumnToGroup,
  applyAddRowGroup,
  applyAddRowToGroup,
  applyDeleteRowGroup,
  applySetGroupExpression,
  applySetGroupExpressions,
  applySetGroupName,
  applySetGroupPageBreaks,
  applySetGroupPageName,
  applySetGroupSorting,
} from './tablixGroups.js';

/**
 * Aplica un comando como una **transacción**: si se rechaza o lanza, el documento
 * queda como estaba; si se aplica, `change` permite deshacerlo y rehacerlo.
 * Ningún comando tiene que limpiar lo que dejó a medias.
 */
export function applyCommand(
  ctx: CommandContext,
  command: DomainCommand,
): Either<DomainError, AppliedCommand> {
  const transaction = ctx.root.beginTransaction();
  let result: Either<DomainError, CommandOutcome>;
  try {
    result = dispatch(ctx, command);
  } catch (error) {
    transaction.rollback();
    throw error;
  }
  if (result.isLeft()) {
    transaction.rollback();
    return left(result.value);
  }
  return right({ ...result.value, change: transaction.commit() });
}

/**
 * Dispatcher de comandos del dominio (públicos e internos).
 * Si un comando no está implementado todavía se rechaza explícitamente
 * (nunca se ignora en silencio).
 */
function dispatch(
  ctx: CommandContext,
  command: DomainCommand,
): Either<DomainError, CommandOutcome> {
  switch (command.cmd) {
    case 'setLocation':
      return applySetLocation(ctx, command);
    case 'setSize':
      return applySetSize(ctx, command);
    case 'setBounds':
      return applySetBounds(ctx, command);
    case 'resizeTable':
      return applyResizeTable(ctx, command);
    case 'resizeColumn':
      return applyResizeColumn(ctx, command);
    case 'resizeRow':
      return applyResizeRow(ctx, command);
    case 'addRow':
      return applyAddRow(ctx, command);
    case 'addRowOutsideGroup':
      return applyAddRowOutsideGroup(ctx, command);
    case 'addRowInsideGroup':
      return applyAddRowInsideGroup(ctx, command);
    case 'addTotalRow':
      return applyAddTotalRow(ctx, command);
    case 'deleteRow':
      return applyDeleteRow(ctx, command);
    case 'addColumn':
      return applyAddColumn(ctx, command);
    case 'deleteColumn':
      return applyDeleteColumn(ctx, command);
    case 'deleteRows':
      return applyDeleteRows(ctx, command);
    case 'deleteColumns':
      return applyDeleteColumns(ctx, command);
    case 'mergeCells':
      return applyMergeCells(ctx, command);
    case 'unmergeCells':
      return applyUnmergeCells(ctx, command);
    case 'setText':
      return applySetText(ctx, command);
    case 'setParagraphs':
      return applySetParagraphs(ctx, command);
    case 'setRunLabel':
      return applySetRunLabel(ctx, command);
    case 'setStyle':
      return applySetStyle(ctx, command);
    case 'setItemOptions':
      return applySetItemOptions(ctx, command);
    case 'setItemPageBreak':
      return applySetItemPageBreak(ctx, command);
    case 'setName':
      return applySetName(ctx, command);
    case 'setZIndex':
      return applySetZIndex(ctx, command);
    case 'setVisibility':
      return applySetVisibility(ctx, command);
    case 'setMemberVisibility':
      return applySetMemberVisibility(ctx, command);
    case 'setMemberToggleItem':
      return applySetMemberToggleItem(ctx, command);
    case 'setGroupExpression':
      return applySetGroupExpression(ctx, command);
    case 'setGroupName':
      return applySetGroupName(ctx, command);
    case 'setGroupExpressions':
      return applySetGroupExpressions(ctx, command);
    case 'addRowGroup':
      return applyAddRowGroup(ctx, command);
    case 'addColumnGroup':
      return applyAddColumnGroup(ctx, command);
    case 'addRowToGroup':
      return applyAddRowToGroup(ctx, command);
    case 'addColumnToGroup':
      return applyAddColumnToGroup(ctx, command);
    case 'deleteRowGroup':
      return applyDeleteRowGroup(ctx, command);
    case 'setGroupPageBreaks':
      return applySetGroupPageBreaks(ctx, command);
    case 'setGroupPageName':
      return applySetGroupPageName(ctx, command);
    case 'setGroupSorting':
      return applySetGroupSorting(ctx, command);
    case 'setMemberOptions':
      return applySetMemberOptions(ctx, command);
    case 'setTablixFilters':
      return applySetTablixFilters(ctx, command);
    case 'setPageSize':
      return applySetPageSize(ctx, command);
    case 'setPageMargins':
      return applySetPageMargins(ctx, command);
    case 'setRegionHeight':
      return applySetRegionHeight(ctx, command);
    case 'setSectionWidth':
      return applySetSectionWidth(ctx, command);
    case 'setHeaderFooterOptions':
      return applySetHeaderFooterOptions(ctx, command);
    case 'setRegionPresent':
      return applySetRegionPresent(ctx, command);
    case 'setReportCode':
      return applySetReportCode(ctx, command);
    case 'setImageOptions':
      return applySetImageOptions(ctx, command);
    case 'insertItem':
      return applyInsertItem(ctx, command);
    case 'duplicateItem':
      return applyDuplicateItem(ctx, command);
    case 'deleteItem':
      return applyDeleteItem(ctx, command);
    case 'moveItem':
      return applyMoveItem(ctx, command);
    case 'batch':
      return applyBatch(ctx, command);

    case 'insertClone':
      return applyInsertClone(ctx, command);
    case 'insertClones':
      return applyInsertClones(ctx, command);
    case 'insertCellClones':
      return applyInsertCellClones(ctx, command);

    default:
      return left(
        CommandRejectedError.of('commandNotImplemented', {
          cmd: (command as RdlcCommand).cmd,
        }),
      );
  }
}
