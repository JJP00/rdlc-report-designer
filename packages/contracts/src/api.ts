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

/**
 * API que el preload expone al renderer como `window.api`.
 * Los componentes NUNCA llaman a `ipcRenderer`: todo pasa por esta interfaz.
 */
export interface RdlcApi {
  /** Abre el diálogo nativo de ficheros; `path: null` si se cancela. */
  pickFile(): Promise<PickFileResult>;
  /** Abre el diálogo nativo de guardado; `path: null` si se cancela. */
  pickSavePath(defaultPath?: string): Promise<PickSavePathResult>;
  /** Fichero con el que se arrancó la app (arg. de línea de comandos), si lo hay. */
  consumePendingOpen(): Promise<PendingOpenResult>;
  /** Fuentes instaladas en el sistema (barra de formato / expresiones). */
  listFonts(): Promise<FontListResult>;
  openFile(path: string): Promise<OpenFileResult>;
  /** Crea un informe nuevo en blanco en `path` y lo abre. */
  createNew(path: string): Promise<OpenFileResult>;
  save(sessionId: string, options?: { overwrite?: boolean }): Promise<SaveResult>;
  /** Guarda copiando a `path` (la sesión pasa a apuntar ahí). */
  saveAs(sessionId: string, path: string): Promise<SaveResult>;
  /** Recarga desde disco descartando los cambios locales (conflicto resuelto). */
  reloadFile(sessionId: string): Promise<OpenFileResult>;
  /**
   * Proyección vigente del backend (sin tocar el documento): el front la usa
   * para deshacer el optimismo de un comando rechazado.
   */
  readProjection(sessionId: string): Promise<ReadProjectionResult>;
  /** Lint de BC del documento vigente: avisa, nunca bloquea el guardado. */
  lint(sessionId: string): Promise<LintResult>;
  /** Ficheros abiertos recientemente, más nuevos primero. */
  recentFiles(): Promise<RecentFilesResult>;
  /** `force` cierra aunque haya cambios sin guardar (tras confirmar). */
  close(sessionId: string, force?: boolean): Promise<CloseResult>;
  /** Responde al cierre de ventana pedido por el SO (tras decidir el usuario). */
  confirmWindowClose(proceed: boolean): Promise<void>;
  /**
   * El renderer está vivo y atendiendo la petición de cierre: cancela el
   * vigilante del main (si no responde a tiempo, avisará para cerrar sin
   * guardar). Se llama al recibir `onCloseRequested`, antes de decidir (P0.1).
   */
  acknowledgeCloseRequest(): Promise<void>;
  /** Sesiones vivas del backend (re-adopción tras recargar la interfaz, P0.1). */
  listSessions(): Promise<ListedSessionsResult>;
  /** Idioma efectivo y preferencia (el renderer lo pide antes del primer render). */
  getLocale(): Promise<LocaleResult>;
  /** Cambia el idioma de la app (Fichero → Idioma): persiste en `userData`. */
  setLocale(locale: AppLocale): Promise<LocaleResult>;

  /** Estado vigente de las actualizaciones (al montar el renderer). */
  getUpdateState(): Promise<UpdateStateResult>;
  /** Comprobación manual: ignora «omitir versión» y siempre informa del resultado. */
  checkForUpdates(): Promise<UpdateStateResult>;
  /** Descarga la versión ofrecida (instalaciones que se pueden actualizar). */
  downloadUpdate(): Promise<UpdateStateResult>;
  /** Reinicia e instala la versión descargada (tras la guarda de cambios sin guardar). */
  installUpdate(): Promise<UpdateStateResult>;
  /** Omite la versión ofrecida: no se vuelve a proponer sola. */
  skipUpdateVersion(): Promise<UpdateStateResult>;
  /** Abre la página de releases en el navegador (instalaciones no actualizables). */
  openReleasePage(): Promise<void>;

  /** Ejecuta un comando de edición (el backend queda sincronizado al momento). */
  executeCommand(sessionId: string, command: RdlcCommand): Promise<CommandResult>;
  undo(sessionId: string): Promise<CommandResult>;
  redo(sessionId: string): Promise<CommandResult>;

  /**
   * Portapapeles de items (vive en el backend: guarda los subárboles XML
   * exactos). `cut` = copiar + `deleteItem` en lote (un solo paso de undo).
   * Acepta varios ids (multiselección).
   */
  copy(sessionId: string, ids: string[]): Promise<CommandResult>;
  cut(sessionId: string, ids: string[]): Promise<CommandResult>;
  /** Pega clones con nombres nuevos en `scope[index]`; devuelve `ids` nuevos. */
  paste(sessionId: string, scope: ScopeRef, index: number): Promise<CommandResult>;

  /**
   * Copia el **contenido** de celdas del Tablix `id` (fila/columna de rejilla,
   * en orden de lectura) con su posición relativa; `cells.done` = celdas con
   * contenido copiadas. Cortar celdas no existe: copiar y pegar nada más.
   */
  copyCells(
    sessionId: string,
    id: string,
    cells: { row: number; col: number }[],
  ): Promise<CommandResult>;
  /**
   * Pega el portapapeles desde la celda ancla (Excel): lo que no cabe se
   * descarta sin crecer la tabla (`cells.done` de `cells.total`). Un solo undo.
   */
  pasteCells(sessionId: string, id: string, row: number, col: number): Promise<CommandResult>;

  /** Ruta real de un fichero soltado sobre la ventana (drag&drop de `.rdlc`). */
  pathForFile(file: File): string;

  /** Cambio externo del fichero (watcher) o snapshot tras undo/redo. */
  onDocumentChanged(callback: (event: DocumentChangedEvent) => void): () => void;
  /** La pestaña tiene (o deja de tener) cambios sin guardar. */
  onDirtyChanged(callback: (event: DirtyChangedEvent) => void): () => void;
  /**
   * El fichero cambió en disco mientras había ediciones sin guardar: el backend
   * NO pisa el documento; el front avisa y el usuario decide.
   */
  onConflictDetected(callback: (event: ConflictDetectedEvent) => void): () => void;
  /** El SO quiere cerrar la ventana: el front decide y responde. */
  onCloseRequested(callback: () => void): () => void;
  /** El fichero de la sesión desapareció (`missing: true`) o volvió (BUG-55). */
  onFileMissingChanged(callback: (event: FileMissingChangedEvent) => void): () => void;
  /**
   * Un cambio externo no se pudo recargar (fichero a medias u otra versión del
   * esquema) y la sesión no tenía cambios: aviso suave, sin diálogo (BUG-53).
   */
  onExternalReloadFailed(callback: (event: ExternalReloadFailedEvent) => void): () => void;
  /** La sesión se cerró en el backend: el workspace retira su pestaña (fase A). */
  onSessionClosed(callback: (event: SessionClosedEvent) => void): () => void;
  /** Guardado consumado en el backend (robustez del estado por pestaña, fase A). */
  onSaved(callback: (event: SavedEvent) => void): () => void;
  /**
   * Abrir un informe pedido desde fuera con la app ya abierta (2.ª instancia
   * de la asociación de ficheros: doble clic en el Explorador).
   */
  onOpenRequested(callback: (event: OpenRequestedEvent) => void): () => void;
  /** Cambió el estado de las actualizaciones (comprobación, descarga, listo…). */
  onUpdateStateChanged(callback: (state: UpdateState) => void): () => void;
}
