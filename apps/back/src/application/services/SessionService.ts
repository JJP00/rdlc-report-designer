import { randomUUID } from 'node:crypto';
import { IPC_EVENTS } from '@rdlc-designer/contracts';
import type { ListedSession, ProjectionDto } from '@rdlc-designer/contracts';
import { Injectable, Inject } from '@nestjs/common';
import { selectionRoots } from '../../domain/document/selection/selectionRoots.js';
import { copyCellContents } from '../../domain/document/commands/pasteCells.js';
import { DocumentIndex } from '../../domain/document/index/DocumentIndex.js';
import { lintDocument } from '../../domain/lint/lintDocument.js';
import type { LintFinding } from '../../domain/lint/types.js';
import { BLANK_REPORT_XML } from '../../domain/document/templates/blankReport.js';
import type { EventBusPort } from '../ports/out/EventBusPort.js';
import { EVENT_BUS_PORT } from '../ports/out/EventBusPort.js';
import type { FileStat, FileSystemPort } from '../ports/out/FileSystemPort.js';
import { FILE_SYSTEM_PORT } from '../ports/out/FileSystemPort.js';
import type { FileWatcherPort, Unwatch } from '../ports/out/FileWatcherPort.js';
import { FILE_WATCHER_PORT } from '../ports/out/FileWatcherPort.js';
import type { RdlcProjectionPort } from '../ports/out/RdlcProjectionPort.js';
import { RDLC_PROJECTION_PORT } from '../ports/out/RdlcProjectionPort.js';
import type { RdlcParserPort } from '../ports/out/RdlcParserPort.js';
import { RDLC_PARSER_PORT } from '../ports/out/RdlcParserPort.js';
import type { RdlcSerializerPort } from '../ports/out/RdlcSerializerPort.js';
import { RDLC_SERIALIZER_PORT } from '../ports/out/RdlcSerializerPort.js';
import type {
  XmlSchemaValidatorPort,
  SchemaValidationResult,
} from '../ports/out/XmlSchemaValidatorPort.js';
import { XML_SCHEMA_VALIDATOR_PORT } from '../ports/out/XmlSchemaValidatorPort.js';
import type { RdlcDocument, RdlcNode } from '../../domain/document/tree/RdlcNode.js';
import { left, right, type Either } from '../../shared/either.js';
import type { DomainError } from '../../shared/domainError.js';
import {
  CommandRejectedError,
  FileConflictError,
  FileNotFoundError,
  InvalidXmlError,
  IoError,
  UnexpectedError,
  UnknownSessionError,
  UnsupportedRdlSchemaError,
  ValidationFailedError,
} from '../../shared/domainError.js';
import type {
  ClipboardContent,
  CloseSessionResult,
  EditTarget,
  ISessionService,
  OpenSessionResult,
  SaveOptions,
  SaveSessionResult,
  SaveWarningReason,
  TouchOptions,
} from './ISessionService.js';

interface Session {
  sessionId: string;
  filePath: string;
  document: RdlcDocument;
  index: DocumentIndex;
  originalBytes: Buffer;
  version: number;
  dirty: boolean;
  lastWriteMs: number;
  lastWriteSize: number;
  writing: boolean;
  missing: boolean;
  reportedConflict?: Buffer;
  clipboard?: ClipboardContent;
  unwatch?: Unwatch;
}

@Injectable()
export class SessionService implements ISessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly sessionLocks = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(FILE_SYSTEM_PORT) private readonly fileSystem: FileSystemPort,
    @Inject(FILE_WATCHER_PORT) private readonly fileWatcher: FileWatcherPort,
    @Inject(RDLC_PARSER_PORT) private readonly parser: RdlcParserPort,
    @Inject(RDLC_SERIALIZER_PORT) private readonly serializer: RdlcSerializerPort,
    @Inject(RDLC_PROJECTION_PORT) private readonly projection: RdlcProjectionPort,
    @Inject(XML_SCHEMA_VALIDATOR_PORT) private readonly schema: XmlSchemaValidatorPort,
    @Inject(EVENT_BUS_PORT) private readonly events: EventBusPort,
  ) {}

  listSessions(): ListedSession[] {
    return [...this.sessions.values()].map((session) => ({
      sessionId: session.sessionId,
      filePath: session.filePath,
      dirty: session.dirty,
      missing: session.missing,
      projection: this.project(session),
    }));
  }

  async open(filePath: string): Promise<Either<DomainError, OpenSessionResult>> {
    if (!(await this.fileSystem.exists(filePath))) {
      return left(FileNotFoundError.create(filePath));
    }

    const read = await this.tryRead(filePath);
    if (read.isLeft()) return left(read.value);

    const parsed = this.tryParse(filePath, read.value);
    if (parsed.isLeft()) return left(parsed.value);

    const schemaProblem = checkSupportedSchema(filePath, parsed.value.root);
    if (schemaProblem) return left(schemaProblem);

    let diskStat: FileStat;
    try {
      diskStat = await this.fileSystem.stat(filePath);
    } catch (error) {
      return left(IoError.create('read', filePath, error));
    }

    let validation: SchemaValidationResult;
    try {
      validation = this.schema.validate(read.value.toString('utf8'));
    } catch (error) {
      return left(UnexpectedError.create(error));
    }

    const sessionId = randomUUID();
    const session: Session = {
      sessionId,
      filePath,
      document: parsed.value,
      index: DocumentIndex.build(parsed.value.root),
      originalBytes: read.value,
      version: 1,
      dirty: false,
      lastWriteMs: diskStat.mtimeMs,
      lastWriteSize: diskStat.size,
      writing: false,
      missing: false,
    };

    let unwatch: Unwatch;
    try {
      unwatch = await this.fileWatcher.watch(
        filePath,
        () => {
          void this.onExternalChange(sessionId);
        },
        () => {
          void this.onFileUnlinked(sessionId);
        },
      );
    } catch (error) {
      return left(IoError.create('watch', filePath, error));
    }
    session.unwatch = unwatch;
    this.sessions.set(sessionId, session);

    const warnings = validation.valid ? undefined : validation.problems;

    return right({
      sessionId,
      projection: this.project(session),
      ...(warnings ? { warnings } : {}),
    });
  }

  async createNew(filePath: string): Promise<Either<DomainError, OpenSessionResult>> {
    try {
      await this.fileSystem.writeFile(filePath, Buffer.from(BLANK_REPORT_XML, 'utf8'));
    } catch (error) {
      return left(IoError.create('write', filePath, error));
    }
    return this.open(filePath);
  }

  async save(
    sessionId: string,
    options?: SaveOptions,
  ): Promise<Either<DomainError, SaveSessionResult>> {
    return this.enqueue(sessionId, () => this.saveLocked(sessionId, options?.overwrite === true));
  }

  private async saveLocked(
    sessionId: string,
    overwrite: boolean,
  ): Promise<Either<DomainError, SaveSessionResult>> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    if (!(await this.referenceStillOnDisk(session))) {
      const read = await this.tryRead(session.filePath);
      const external = read.isRight() ? read.value : undefined;
      const accepted = overwrite && external && session.reportedConflict?.equals(external);
      if (!accepted) {
        session.reportedConflict = external;
        return left(FileConflictError.create(session.filePath));
      }
    }

    const serialized = this.serializeValidated(session);
    if (serialized.isLeft()) return left(serialized.value);

    const written = await this.writeTo(session, session.filePath, serialized.value.bytes);
    if (written.isLeft()) return left(written.value);

    this.markSaved(session, session.filePath);
    return right({
      path: session.filePath,
      bytesIdentical: serialized.value.bytesIdentical,
    });
  }

  async saveAs(
    sessionId: string,
    filePath: string,
  ): Promise<Either<DomainError, SaveSessionResult>> {
    return this.enqueue(sessionId, () => this.saveAsLocked(sessionId, filePath));
  }

  private async saveAsLocked(
    sessionId: string,
    filePath: string,
  ): Promise<Either<DomainError, SaveSessionResult>> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    const serialized = this.serializeValidated(session);
    if (serialized.isLeft()) return left(serialized.value);

    const written = await this.writeTo(session, filePath, serialized.value.bytes);
    if (written.isLeft()) return left(written.value);

    let unwatch: Unwatch | undefined;
    let warningReason: SaveWarningReason | undefined;
    try {
      unwatch = await this.fileWatcher.watch(
        filePath,
        () => {
          void this.onExternalChange(sessionId);
        },
        () => {
          void this.onFileUnlinked(sessionId);
        },
      );
    } catch {
      warningReason = 'watchUnsupported';
    }

    session.unwatch?.();
    session.unwatch = unwatch;
    session.filePath = filePath;

    this.markSaved(session, filePath);
    return right({
      path: filePath,
      bytesIdentical: serialized.value.bytesIdentical,
      ...(warningReason ? { warningReason } : {}),
    });
  }

  async reload(sessionId: string): Promise<Either<DomainError, OpenSessionResult>> {
    return this.enqueue(sessionId, () => this.reloadLocked(sessionId));
  }

  private async reloadLocked(sessionId: string): Promise<Either<DomainError, OpenSessionResult>> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    const read = await this.tryRead(session.filePath);
    if (read.isLeft()) return left(read.value);
    const parsed = this.tryParse(session.filePath, read.value);
    if (parsed.isLeft()) return left(parsed.value);

    const schemaProblem = checkSupportedSchema(session.filePath, parsed.value.root);
    if (schemaProblem) return left(schemaProblem);

    let diskStat: FileStat;
    try {
      diskStat = await this.fileSystem.stat(session.filePath);
    } catch (error) {
      return left(IoError.create('read', session.filePath, error));
    }

    let validation: SchemaValidationResult;
    try {
      validation = this.schema.validate(read.value.toString('utf8'));
    } catch (error) {
      return left(UnexpectedError.create(error));
    }

    session.document = parsed.value;
    session.index = DocumentIndex.build(parsed.value.root);
    session.originalBytes = read.value;
    session.reportedConflict = undefined;
    session.version += 1;
    session.lastWriteMs = diskStat.mtimeMs;
    session.lastWriteSize = diskStat.size;
    session.clipboard = undefined;
    this.clearMissing(session);
    if (session.dirty) {
      session.dirty = false;
      this.events.send(IPC_EVENTS.dirtyChanged, { sessionId, dirty: false });
    }

    const warnings = validation.valid ? undefined : validation.problems;
    return right({
      sessionId,
      projection: this.project(session),
      ...(warnings ? { warnings } : {}),
    });
  }

  async close(
    sessionId: string,
    options?: { force?: boolean },
  ): Promise<Either<DomainError, CloseSessionResult>> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    if (session.dirty && options?.force !== true) {
      return right({ closed: false, reason: 'dirty' });
    }

    session.unwatch?.();
    this.sessions.delete(sessionId);
    this.events.send(IPC_EVENTS.sessionClosed, { sessionId });
    return right({ closed: true });
  }

  getEditTarget(sessionId: string): Either<DomainError, EditTarget> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));
    return right({ document: session.document, index: session.index });
  }

  copyToClipboard(sessionId: string, ids: string[]): Either<DomainError, string[]> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    const roots = selectionRoots(session.index, ids);
    const nodes: RdlcNode[] = [];
    for (const id of roots) {
      const node = session.index.get(id);
      if (!node) return left(CommandRejectedError.of('itemMissing', { id }));
      nodes.push(node.clone());
    }
    session.clipboard = { kind: 'items', nodes };
    return right(roots);
  }

  copyCellsToClipboard(
    sessionId: string,
    id: string,
    cells: readonly { row: number; col: number }[],
  ): Either<DomainError, number> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));

    const copied = copyCellContents(
      { root: session.document.root, index: session.index },
      id,
      cells,
    );
    if (copied.isLeft()) return left(copied.value);
    if (copied.value.length === 0) return left(CommandRejectedError.of('cellsNothingToCopy'));

    session.clipboard = { kind: 'cells', entries: copied.value };
    return right(copied.value.length);
  }

  clipboardOf(sessionId: string): RdlcNode[] | undefined {
    const clipboard = this.sessions.get(sessionId)?.clipboard;
    return clipboard?.kind === 'items' ? clipboard.nodes : undefined;
  }

  clipboardContentOf(sessionId: string): ClipboardContent | undefined {
    return this.sessions.get(sessionId)?.clipboard;
  }

  rebuildIndex(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.index = DocumentIndex.build(session.document.root);
  }

  touch(sessionId: string, options?: TouchOptions): number {
    const session = this.sessions.get(sessionId);
    if (!session) return 0;

    session.version += 1;

    if (!session.dirty && session.document.isDirty()) {
      session.dirty = true;
      this.events.send(IPC_EVENTS.dirtyChanged, { sessionId, dirty: true });
    }

    if (options?.snapshotOut) {
      this.events.send(IPC_EVENTS.documentChanged, {
        sessionId,
        projection: this.project(session),
        reason: 'internal',
      });
    }
    return session.version;
  }

  versionOf(sessionId: string): number {
    return this.sessions.get(sessionId)?.version ?? 0;
  }

  projectionOf(sessionId: string): Either<DomainError, ProjectionDto> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));
    return right(this.project(session));
  }

  lintOf(sessionId: string): Either<DomainError, LintFinding[]> {
    const session = this.sessions.get(sessionId);
    if (!session) return left(UnknownSessionError.create(sessionId));
    return right(lintDocument(session.document.root));
  }

  refreshDirty(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session || !session.dirty) return;
    try {
      const bytes = Buffer.from(this.serializer.serialize(session.document), 'utf8');
      if (!bytes.equals(session.originalBytes)) return;
    } catch {
      return;
    }
    session.dirty = false;
    this.events.send(IPC_EVENTS.dirtyChanged, { sessionId, dirty: false });
  }

  private enqueue<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.sessionLocks.get(sessionId) ?? Promise.resolve();
    const task = previous.then(operation, operation);
    const tail = task.then(
      () => undefined,
      () => undefined,
    );
    this.sessionLocks.set(sessionId, tail);
    void tail.then(() => {
      if (this.sessionLocks.get(sessionId) === tail) this.sessionLocks.delete(sessionId);
    });
    return task;
  }

  private async onExternalChange(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || session.writing) return;

    try {
      const stat = await this.fileSystem.stat(session.filePath);
      this.clearMissing(session);

      if (stat.mtimeMs === session.lastWriteMs && stat.size === session.lastWriteSize) {
        return;
      }

      const bytes = await this.fileSystem.readFile(session.filePath);
      if (stat.mtimeMs <= session.lastWriteMs && bytes.equals(session.originalBytes)) {
        session.lastWriteMs = stat.mtimeMs;
        session.lastWriteSize = stat.size;
        return;
      }

      if (session.dirty) {
        if (session.reportedConflict?.equals(bytes)) return;
        session.reportedConflict = bytes;
        this.events.send(IPC_EVENTS.conflictDetected, {
          sessionId,
          filePath: session.filePath,
        });
        return;
      }

      let doc: RdlcDocument;
      try {
        doc = this.parser.parse(bytes.toString('utf8'));
      } catch {
        this.sendExternalReloadFailed(session, 'unreadable');
        return;
      }

      if (checkSupportedSchema(session.filePath, doc.root)) {
        this.sendExternalReloadFailed(session, 'unsupportedSchema');
        return;
      }

      session.document = doc;
      session.index = DocumentIndex.build(doc.root);
      session.originalBytes = bytes;
      session.reportedConflict = undefined;
      session.clipboard = undefined;
      session.version += 1;
      session.lastWriteMs = stat.mtimeMs;
      session.lastWriteSize = stat.size;

      this.events.send(IPC_EVENTS.documentChanged, {
        sessionId,
        projection: this.project(session),
        reason: 'external',
      });
    } catch {
      if (session.dirty) {
        this.events.send(IPC_EVENTS.conflictDetected, {
          sessionId,
          filePath: session.filePath,
        });
      } else {
        this.sendExternalReloadFailed(session, 'unreadable');
      }
    }
  }

  private async onFileUnlinked(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || session.writing) return;

    try {
      await this.fileSystem.stat(session.filePath);
      return;
    } catch {}

    if (session.missing) return;
    session.missing = true;
    this.events.send(IPC_EVENTS.fileMissingChanged, {
      sessionId,
      filePath: session.filePath,
      missing: true,
    });
  }

  private clearMissing(session: Session, filePath = session.filePath): void {
    if (!session.missing) return;
    session.missing = false;
    this.events.send(IPC_EVENTS.fileMissingChanged, {
      sessionId: session.sessionId,
      filePath,
      missing: false,
    });
  }

  private sendExternalReloadFailed(
    session: Session,
    reason: 'unreadable' | 'unsupportedSchema',
  ): void {
    this.events.send(IPC_EVENTS.externalReloadFailed, {
      sessionId: session.sessionId,
      filePath: session.filePath,
      reason,
    });
  }

  private project(session: Session): ProjectionDto {
    return this.projection.project({
      sessionId: session.sessionId,
      filePath: session.filePath,
      document: session.document,
      version: session.version,
    });
  }

  private serializeValidated(
    session: Session,
  ): Either<DomainError, { bytes: Buffer; bytesIdentical: boolean }> {
    const xml = this.serializer.serialize(session.document);
    let validation: SchemaValidationResult;
    try {
      validation = this.schema.validate(xml);
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      return left(ValidationFailedError.create([problem]));
    }
    if (!validation.valid) {
      return left(ValidationFailedError.create(validation.problems));
    }
    const bytes = Buffer.from(xml, 'utf8');
    return right({ bytes, bytesIdentical: bytes.equals(session.originalBytes) });
  }

  private async referenceStillOnDisk(session: Session): Promise<boolean> {
    let stat: FileStat;
    try {
      stat = await this.fileSystem.stat(session.filePath);
    } catch {
      return true;
    }
    if (stat.mtimeMs === session.lastWriteMs && stat.size === session.lastWriteSize) {
      return true;
    }
    try {
      const bytes = await this.fileSystem.readFile(session.filePath);
      if (bytes.equals(session.originalBytes)) {
        session.lastWriteMs = stat.mtimeMs;
        session.lastWriteSize = stat.size;
        return true;
      }
    } catch {
      return true;
    }
    return false;
  }

  private async writeTo(
    session: Session,
    filePath: string,
    bytes: Buffer,
  ): Promise<Either<DomainError, void>> {
    session.writing = true;
    try {
      await this.fileSystem.writeFile(filePath, bytes);
      const stat = await this.fileSystem.stat(filePath);
      session.lastWriteMs = stat.mtimeMs;
      session.lastWriteSize = stat.size;
      session.originalBytes = bytes;
      session.reportedConflict = undefined;
      this.clearMissing(session, filePath);
      return right(undefined);
    } catch (error) {
      return left(IoError.create('write', filePath, error));
    } finally {
      session.writing = false;
    }
  }

  private markSaved(session: Session, filePath: string): void {
    session.document.markClean();
    if (session.dirty) {
      session.dirty = false;
      this.events.send(IPC_EVENTS.dirtyChanged, { sessionId: session.sessionId, dirty: false });
    }
    this.events.send(IPC_EVENTS.saved, { sessionId: session.sessionId, path: filePath });
  }

  private async tryRead(filePath: string): Promise<Either<DomainError, Buffer>> {
    try {
      return right(await this.fileSystem.readFile(filePath));
    } catch (error) {
      return left(IoError.create('read', filePath, error));
    }
  }

  private tryParse(filePath: string, bytes: Buffer): Either<DomainError, RdlcDocument> {
    try {
      return right(this.parser.parse(bytes.toString('utf8')));
    } catch (error) {
      return left(InvalidXmlError.create(filePath, (error as Error).message));
    }
  }
}

const RDL_2016_NAMESPACE =
  'http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition';

function checkSupportedSchema(filePath: string, root: RdlcNode): DomainError | null {
  if (root.tagName !== 'Report') {
    return InvalidXmlError.create(filePath, `<${root.tagName}> no es un informe RDL/RDLC`);
  }
  const namespace = root.attribute('xmlns');
  if (namespace !== RDL_2016_NAMESPACE) {
    return UnsupportedRdlSchemaError.create(filePath, namespace);
  }
  return null;
}
