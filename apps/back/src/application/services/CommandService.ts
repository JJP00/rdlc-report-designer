import { Injectable, Inject } from '@nestjs/common';
import type { CommandResult, RdlcCommand, ScopeRef } from '@rdlc-designer/contracts';
import { applyCommand } from '../../domain/document/commands/applyCommand.js';
import type {
  AppliedCommand,
  DomainCommand,
} from '../../domain/document/commands/CommandContext.js';
import type { DocumentChange, RdlcDocument } from '../../domain/document/tree/RdlcNode.js';
import { left, right, type Either } from '../../shared/either.js';
import type { DomainError } from '../../shared/domainError.js';
import { CommandRejectedError } from '../../shared/domainError.js';
import type { ICommandService } from './ICommandService.js';
import type { ISessionService } from './ISessionService.js';
import { SESSION_SERVICE } from './ISessionService.js';

const RESENDS_PROJECTION: Record<DomainCommand['cmd'], boolean> = {
  setLocation: false,
  setSize: false,
  setBounds: false,
  resizeTable: false,
  resizeColumn: false,
  resizeRow: false,
  addRow: true,
  addRowOutsideGroup: true,
  addRowInsideGroup: true,
  addTotalRow: true,
  deleteRow: true,
  addColumn: true,
  deleteColumn: true,
  deleteRows: true,
  deleteColumns: true,
  mergeCells: true,
  unmergeCells: true,
  setText: false,
  setParagraphs: false,
  setRunLabel: false,
  setStyle: false,
  setItemOptions: false,
  setItemPageBreak: false,
  setName: true,
  setZIndex: false,
  setVisibility: false,
  setMemberVisibility: false,
  setMemberToggleItem: false,
  setGroupExpression: false,
  setGroupName: true,
  setGroupExpressions: false,
  addRowGroup: true,
  addColumnGroup: true,
  addRowToGroup: true,
  addColumnToGroup: true,
  deleteRowGroup: true,
  setGroupPageBreaks: false,
  setGroupPageName: false,
  setGroupSorting: false,
  setMemberOptions: false,
  setTablixFilters: false,
  setPageSize: true,
  setPageMargins: true,
  setRegionHeight: true,
  setSectionWidth: true,
  setHeaderFooterOptions: false,
  setRegionPresent: true,
  setReportCode: true,
  setImageOptions: false,
  insertItem: true,
  duplicateItem: true,
  deleteItem: true,
  moveItem: true,
  batch: true,
  moveItems: false,
  deleteItems: true,
  duplicateItems: true,
  insertClone: true,
  insertClones: true,
  insertCellClones: true,
};

interface SessionJournal {
  document: RdlcDocument;
  undoStack: DocumentChange[];
  redoStack: DocumentChange[];
}

@Injectable()
export class CommandService implements ICommandService {
  private readonly journals = new Map<string, SessionJournal>();

  constructor(@Inject(SESSION_SERVICE) private readonly sessions: ISessionService) {}

  execute(sessionId: string, command: RdlcCommand): Either<DomainError, CommandResult> {
    const applied = this.applyAndJournal(sessionId, command);
    if (applied.isLeft()) return left(applied.value);

    const { outcome, version } = applied.value;
    return right({
      ok: true,
      version,
      ...(outcome.createdId ? { id: outcome.createdId } : {}),
      ...(outcome.createdIds ? { ids: outcome.createdIds } : {}),
      ...(outcome.applied ? { applied: outcome.applied } : {}),
    });
  }

  copy(sessionId: string, ids: string[]): Either<DomainError, CommandResult> {
    const copied = this.sessions.copyToClipboard(sessionId, ids);
    if (copied.isLeft()) return left(copied.value);
    return right({ ok: true, version: this.sessions.versionOf(sessionId), ids: copied.value });
  }

  cut(sessionId: string, ids: string[]): Either<DomainError, CommandResult> {
    const copied = this.sessions.copyToClipboard(sessionId, ids);
    if (copied.isLeft()) return left(copied.value);
    const deleted = this.execute(sessionId, { cmd: 'deleteItems', ids: copied.value });
    if (deleted.isLeft()) return left(deleted.value);
    return right({ ...deleted.value, ids: copied.value });
  }

  paste(sessionId: string, scope: ScopeRef, index: number): Either<DomainError, CommandResult> {
    const sources = this.sessions.clipboardOf(sessionId);
    if (!sources || sources.length === 0) {
      const reason =
        this.sessions.clipboardContentOf(sessionId)?.kind === 'cells'
          ? 'clipboardHoldsCells'
          : 'clipboardEmpty';
      return left(CommandRejectedError.of(reason));
    }

    const applied = this.applyAndJournal(sessionId, { cmd: 'insertClones', scope, index, sources });
    if (applied.isLeft()) return left(applied.value);

    const { outcome, version } = applied.value;
    return right({
      ok: true,
      version,
      ...(outcome.createdIds?.[0] ? { id: outcome.createdIds[0] } : {}),
      ...(outcome.createdIds ? { ids: outcome.createdIds } : {}),
      ...(outcome.applied ? { applied: outcome.applied } : {}),
    });
  }

  copyCells(
    sessionId: string,
    id: string,
    cells: { row: number; col: number }[],
  ): Either<DomainError, CommandResult> {
    const copied = this.sessions.copyCellsToClipboard(sessionId, id, cells);
    if (copied.isLeft()) return left(copied.value);
    return right({
      ok: true,
      version: this.sessions.versionOf(sessionId),
      cells: { done: copied.value, total: copied.value },
    });
  }

  pasteCells(
    sessionId: string,
    id: string,
    row: number,
    col: number,
  ): Either<DomainError, CommandResult> {
    const content = this.sessions.clipboardContentOf(sessionId);
    const entries =
      content?.kind === 'cells'
        ? content.entries
        : content?.nodes[0]
          ? [{ dRow: 0, dCol: 0, source: content.nodes[0] }]
          : [];
    if (entries.length === 0) return left(CommandRejectedError.of('clipboardEmpty'));

    const applied = this.applyAndJournal(sessionId, {
      cmd: 'insertCellClones',
      id,
      row,
      col,
      entries,
    });
    if (applied.isLeft()) return left(applied.value);

    const { outcome, version } = applied.value;
    const total = content?.kind === 'items' ? content.nodes.length : outcome.cells?.total;
    return right({
      ok: true,
      version,
      ...(outcome.cells
        ? {
            cells: {
              done: outcome.cells.done,
              total: total ?? entries.length,
              source: content?.kind ?? 'cells',
            },
          }
        : {}),
    });
  }

  undo(sessionId: string): Either<DomainError, CommandResult> {
    return this.replay(sessionId, 'undo');
  }

  redo(sessionId: string): Either<DomainError, CommandResult> {
    return this.replay(sessionId, 'redo');
  }

  private replay(
    sessionId: string,
    direction: 'undo' | 'redo',
  ): Either<DomainError, CommandResult> {
    const target = this.sessions.getEditTarget(sessionId);
    if (target.isLeft()) return left(target.value);

    const journal = this.journal(sessionId, target.value.document);
    const [from, to] =
      direction === 'undo'
        ? [journal.undoStack, journal.redoStack]
        : [journal.redoStack, journal.undoStack];
    const change = from.pop();
    if (!change) return right({ ok: true, version: this.sessions.versionOf(sessionId) });

    change[direction]();
    to.push(change);
    this.sessions.rebuildIndex(sessionId);
    const version = this.sessions.touch(sessionId, { snapshotOut: true });
    this.sessions.refreshDirty(sessionId);
    return right({ ok: true, version });
  }

  drop(sessionId: string): void {
    this.journals.delete(sessionId);
  }

  private applyAndJournal(
    sessionId: string,
    command: DomainCommand,
  ): Either<DomainError, { outcome: AppliedCommand; version: number }> {
    const target = this.sessions.getEditTarget(sessionId);
    if (target.isLeft()) return left(target.value);

    const applied = applyCommand(
      { root: target.value.document.root, index: target.value.index },
      command,
    );
    if (applied.isLeft()) return left(applied.value);

    const journal = this.journal(sessionId, target.value.document);
    journal.undoStack.push(applied.value.change);
    journal.redoStack.length = 0;
    this.sessions.rebuildIndex(sessionId);

    const version = this.sessions.touch(sessionId, {
      snapshotOut: RESENDS_PROJECTION[command.cmd] || applied.value.snapshotOut === true,
    });

    return right({ outcome: applied.value, version });
  }

  private journal(sessionId: string, document: RdlcDocument): SessionJournal {
    let journal = this.journals.get(sessionId);
    if (!journal || journal.document !== document) {
      journal = { document, undoStack: [], redoStack: [] };
      this.journals.set(sessionId, journal);
    }
    return journal;
  }
}
