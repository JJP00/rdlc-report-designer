import type { ListedSession, ProjectionDto } from '@rdlc-designer/contracts';
import type { CellClipboardEntry } from '../../domain/document/commands/pasteCells.js';
import type { DocumentIndex } from '../../domain/document/index/DocumentIndex.js';
import type { RdlcDocument, RdlcNode } from '../../domain/document/tree/RdlcNode.js';
import type { Either } from '../../shared/either.js';
import type { DomainError } from '../../shared/domainError.js';
import type { LintFinding } from '../../domain/lint/types.js';

export const SESSION_SERVICE = Symbol('ISessionService');

export interface OpenSessionResult {
  sessionId: string;
  projection: ProjectionDto;
  warnings?: string[];
}

export interface SaveSessionResult {
  path: string;
  bytesIdentical: boolean;
  warningReason?: SaveWarningReason;
}

export interface SaveOptions {
  overwrite?: boolean;
}

export type SaveWarningReason = 'watchUnsupported';

export type CloseSessionResult = { closed: true } | { closed: false; reason: 'dirty' };

export type ClipboardContent =
  { kind: 'items'; nodes: RdlcNode[] } | { kind: 'cells'; entries: CellClipboardEntry[] };

export interface EditTarget {
  document: RdlcDocument;
  index: DocumentIndex;
}

export interface TouchOptions {
  snapshotOut?: boolean;
}

export interface ISessionService {
  listSessions(): ListedSession[];
  open(filePath: string): Promise<Either<DomainError, OpenSessionResult>>;
  createNew(filePath: string): Promise<Either<DomainError, OpenSessionResult>>;
  save(sessionId: string, options?: SaveOptions): Promise<Either<DomainError, SaveSessionResult>>;
  saveAs(sessionId: string, filePath: string): Promise<Either<DomainError, SaveSessionResult>>;
  reload(sessionId: string): Promise<Either<DomainError, OpenSessionResult>>;
  projectionOf(sessionId: string): Either<DomainError, ProjectionDto>;
  lintOf(sessionId: string): Either<DomainError, LintFinding[]>;
  close(
    sessionId: string,
    options?: { force?: boolean },
  ): Promise<Either<DomainError, CloseSessionResult>>;

  getEditTarget(sessionId: string): Either<DomainError, EditTarget>;

  copyToClipboard(sessionId: string, ids: string[]): Either<DomainError, string[]>;
  copyCellsToClipboard(
    sessionId: string,
    id: string,
    cells: readonly { row: number; col: number }[],
  ): Either<DomainError, number>;
  clipboardOf(sessionId: string): RdlcNode[] | undefined;
  clipboardContentOf(sessionId: string): ClipboardContent | undefined;
  rebuildIndex(sessionId: string): void;
  touch(sessionId: string, options?: TouchOptions): number;
  refreshDirty(sessionId: string): void;
  versionOf(sessionId: string): number;
}
