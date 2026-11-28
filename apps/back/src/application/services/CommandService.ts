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

/**
 * Comandos que reenvían la proyección completa aunque no la pidan: cambian
 * límites, estructura o nombres y el front no puede deducirlo de `applied`.
 * El tipo obliga a decidirlo para cada comando nuevo.
 */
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
  insertClone: true,
  insertClones: true,
  insertCellClones: true,
};

interface SessionJournal {
  /**
   * Documento al que pertenecen los cambios. Si la sesión recarga el fichero
   * (cambio externo), los nodos del journal quedan desprendidos: se detecta por
   * identidad y el journal se descarta.
   */
  document: RdlcDocument;
  undoStack: DocumentChange[];
  redoStack: DocumentChange[];
}

/**
 * Journal de comandos por sesión. `execute` aplica el comando al DOM del
 * documento (en memoria) y apila lo que cambió; `undo` lo quita y `redo` lo
 * vuelve a poner.
 */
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
      // `insertItem`/`duplicateItem` devuelven el nombre del item nuevo: el
      // front lo selecciona sin tener que adivinarlo. Un `batch` de varios
      // devuelve `ids`.
      ...(outcome.createdId ? { id: outcome.createdId } : {}),
      ...(outcome.createdIds ? { ids: outcome.createdIds } : {}),
      ...(outcome.applied ? { applied: outcome.applied } : {}),
    });
  }

  /**
   * Copiar no toca el documento: no entra en el journal (no hay nada que
   * deshacer, y marcar dirty por copiar sería mentira).
   */
  copy(sessionId: string, ids: string[]): Either<DomainError, CommandResult> {
    const copied = this.sessions.copyToClipboard(sessionId, ids);
    if (copied.isLeft()) return left(copied.value);
    return right({ ok: true, version: this.sessions.versionOf(sessionId) });
  }

  /**
   * Cortar = copiar al portapapeles + eliminar. Los borrados van en un `batch`
   * (un solo Ctrl+Z devuelve todos a su sitio, también con multiselección).
   */
  cut(sessionId: string, ids: string[]): Either<DomainError, CommandResult> {
    const copied = this.sessions.copyToClipboard(sessionId, ids);
    if (copied.isLeft()) return left(copied.value);
    return this.execute(sessionId, {
      cmd: 'batch',
      commands: ids.map((id) => ({ cmd: 'deleteItem' as const, id })),
    });
  }

  /**
   * Pegar: inserta clones del portapapeles (con nombres nuevos) en
   * `scope[index]`; con varios elementos, todos en un solo paso de undo.
   */
  paste(sessionId: string, scope: ScopeRef, index: number): Either<DomainError, CommandResult> {
    const sources = this.sessions.clipboardOf(sessionId);
    if (!sources || sources.length === 0) {
      // Celdas copiadas: solo se pegan sobre una celda (`pasteCells`).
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

  /**
   * Copiar celdas: guarda el contenido de las celdas del Tablix `id` con su
   * diseño relativo. Cortar celdas no existe (vaciar una celda no tiene un
   * equivalente claro): el front copia.
   */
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

  /**
   * Pegar celdas: el bloque copiado desde la celda ancla (Excel), en un solo
   * paso de undo. Con items sueltos en el portapapeles se pega el primero en la
   * celda ancla (una celda del cuerpo lleva un solo item).
   */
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
    // Items sueltos: `total` es cuántos había, aunque solo se pegue el primero.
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
    // Deshacer o rehacer puede devolver el documento a su estado en disco.
    this.sessions.refreshDirty(sessionId);
    return right({ ok: true, version });
  }

  /** El journal se descarta al cerrar la sesión (la pila no sobrevive). */
  drop(sessionId: string): void {
    this.journals.delete(sessionId);
  }

  /** Aplica un comando al documento, lo apunta en el journal y toca la sesión. */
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

    // Algunos comandos (p. ej. `setStyle`) piden además la proyección cuando
    // tocan partes que `applied` no puede expresar.
    const version = this.sessions.touch(sessionId, {
      snapshotOut: RESENDS_PROJECTION[command.cmd] || applied.value.snapshotOut === true,
    });

    return right({ outcome: applied.value, version });
  }

  /**
   * Journal de la sesión, atado al documento vivo: si el documento cambió
   * (recarga por edición externa) los cambios apuntan a nodos desprendidos, así
   * que se empieza de cero en vez de "deshacer" sobre un árbol fantasma.
   */
  private journal(sessionId: string, document: RdlcDocument): SessionJournal {
    let journal = this.journals.get(sessionId);
    if (!journal || journal.document !== document) {
      journal = { document, undoStack: [], redoStack: [] };
      this.journals.set(sessionId, journal);
    }
    return journal;
  }
}
