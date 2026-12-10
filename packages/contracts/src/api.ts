import type { RdlcCommand, ScopeRef } from './commands.js';
import type {
  AppLocale,
  CloseResult,
  CommandResult,
  ConflictDetectedEvent,
  DirtyChangedEvent,
  DocumentChangedEvent,
  ExternalReloadFailedEvent,
  FileMissingChangedEvent,
  FontListResult,
  ListedSessionsResult,
  LocaleResult,
  OpenFileResult,
  OpenRequestedEvent,
  PendingOpenResult,
  PickFileResult,
  PickSavePathResult,
  LintResult,
  ReadProjectionResult,
  RecentFilesResult,
  SaveResult,
  SavedEvent,
  SessionClosedEvent,
  UpdateState,
  UpdateStateResult,
} from './ipc.js';

export interface RdlcApi {
  pickFile(): Promise<PickFileResult>;
  pickSavePath(defaultPath?: string): Promise<PickSavePathResult>;
  consumePendingOpen(): Promise<PendingOpenResult>;
  listFonts(): Promise<FontListResult>;
  openFile(path: string): Promise<OpenFileResult>;
  createNew(path: string): Promise<OpenFileResult>;
  save(sessionId: string, options?: { overwrite?: boolean }): Promise<SaveResult>;
  saveAs(sessionId: string, path: string): Promise<SaveResult>;
  reloadFile(sessionId: string): Promise<OpenFileResult>;
  readProjection(sessionId: string): Promise<ReadProjectionResult>;
  lint(sessionId: string): Promise<LintResult>;
  recentFiles(): Promise<RecentFilesResult>;
  close(sessionId: string, force?: boolean): Promise<CloseResult>;
  confirmWindowClose(proceed: boolean): Promise<void>;
  acknowledgeCloseRequest(): Promise<void>;
  listSessions(): Promise<ListedSessionsResult>;
  getLocale(): Promise<LocaleResult>;
  setLocale(locale: AppLocale): Promise<LocaleResult>;

  getUpdateState(): Promise<UpdateStateResult>;
  checkForUpdates(): Promise<UpdateStateResult>;
  downloadUpdate(): Promise<UpdateStateResult>;
  installUpdate(): Promise<UpdateStateResult>;
  skipUpdateVersion(): Promise<UpdateStateResult>;
  openReleasePage(): Promise<void>;

  executeCommand(sessionId: string, command: RdlcCommand): Promise<CommandResult>;
  undo(sessionId: string): Promise<CommandResult>;
  redo(sessionId: string): Promise<CommandResult>;

  copy(sessionId: string, ids: string[]): Promise<CommandResult>;
  cut(sessionId: string, ids: string[]): Promise<CommandResult>;
  paste(sessionId: string, scope: ScopeRef, index: number): Promise<CommandResult>;

  copyCells(
    sessionId: string,
    id: string,
    cells: { row: number; col: number }[],
  ): Promise<CommandResult>;
  pasteCells(sessionId: string, id: string, row: number, col: number): Promise<CommandResult>;

  pathForFile(file: File): string;

  onDocumentChanged(callback: (event: DocumentChangedEvent) => void): () => void;
  onDirtyChanged(callback: (event: DirtyChangedEvent) => void): () => void;
  onConflictDetected(callback: (event: ConflictDetectedEvent) => void): () => void;
  onCloseRequested(callback: () => void): () => void;
  onFileMissingChanged(callback: (event: FileMissingChangedEvent) => void): () => void;
  onExternalReloadFailed(callback: (event: ExternalReloadFailedEvent) => void): () => void;
  onSessionClosed(callback: (event: SessionClosedEvent) => void): () => void;
  onSaved(callback: (event: SavedEvent) => void): () => void;
  onOpenRequested(callback: (event: OpenRequestedEvent) => void): () => void;
  onUpdateStateChanged(callback: (state: UpdateState) => void): () => void;
}
