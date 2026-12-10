import { z } from 'zod';
import { commandSchema, scopeRefSchema } from './commands.js';
import { projectionSchema } from './projection.js';

export const IPC_CHANNELS = {
  pickFile: 'rdlc:pickFile',
  pickSavePath: 'rdlc:pickSavePath',
  pendingOpen: 'rdlc:pendingOpen',
  registerDroppedFile: 'rdlc:registerDroppedFile',
  listFonts: 'rdlc:listFonts',
  openFile: 'rdlc:openFile',
  createNew: 'rdlc:createNew',
  save: 'rdlc:save',
  saveAs: 'rdlc:saveAs',
  reloadFile: 'rdlc:reloadFile',
  readProjection: 'rdlc:readProjection',
  lint: 'rdlc:lint',
  recentFiles: 'rdlc:recentFiles',
  confirmWindowClose: 'rdlc:confirmWindowClose',
  acknowledgeCloseRequest: 'rdlc:acknowledgeCloseRequest',
  listSessions: 'rdlc:listSessions',
  getLocale: 'rdlc:getLocale',
  setLocale: 'rdlc:setLocale',
  getUpdateState: 'rdlc:getUpdateState',
  checkForUpdates: 'rdlc:checkForUpdates',
  downloadUpdate: 'rdlc:downloadUpdate',
  installUpdate: 'rdlc:installUpdate',
  skipUpdateVersion: 'rdlc:skipUpdateVersion',
  openReleasePage: 'rdlc:openReleasePage',
  close: 'rdlc:close',
  executeCommand: 'rdlc:executeCommand',
  undo: 'rdlc:undo',
  redo: 'rdlc:redo',
  copy: 'rdlc:copy',
  cut: 'rdlc:cut',
  paste: 'rdlc:paste',
  copyCells: 'rdlc:copyCells',
  pasteCells: 'rdlc:pasteCells',
} as const;
export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export const IPC_EVENTS = {
  projectionReady: 'rdlc:evt:projectionReady',
  documentChanged: 'rdlc:evt:documentChanged',
  dirtyChanged: 'rdlc:evt:dirtyChanged',
  conflictDetected: 'rdlc:evt:conflictDetected',
  saved: 'rdlc:evt:saved',
  sessionClosed: 'rdlc:evt:sessionClosed',
  closeRequested: 'rdlc:evt:closeRequested',
  fileMissingChanged: 'rdlc:evt:fileMissingChanged',
  externalReloadFailed: 'rdlc:evt:externalReloadFailed',
  openRequested: 'rdlc:evt:openRequested',
  updateStateChanged: 'rdlc:evt:updateStateChanged',
} as const;
export type IpcEvent = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS];

export const LOCALES = ['en', 'es'] as const;
export const localeSchema = z.enum(LOCALES);
export type AppLocale = z.infer<typeof localeSchema>;

export const setLocaleRequestSchema = z.object({ locale: localeSchema }).strict();
export type SetLocaleRequest = z.infer<typeof setLocaleRequestSchema>;

export const localeResultSchema = z.object({
  ok: z.literal(true),
  locale: z.string().min(2),
  preferred: localeSchema,
  system: z.string(),
  locales: z.array(localeSchema),
});
export type LocaleResult = z.infer<typeof localeResultSchema>;

export const UPDATE_STATUSES = [
  'idle',
  'checking',
  'upToDate',
  'available',
  'downloading',
  'downloaded',
  'error',
] as const;
export const updateStatusSchema = z.enum(UPDATE_STATUSES);
export type UpdateStatus = z.infer<typeof updateStatusSchema>;

export const updateStateSchema = z.object({
  status: updateStatusSchema,
  currentVersion: z.string(),
  version: z.string().optional(),
  notes: z.string().nullable().optional(),
  percent: z.number().min(0).max(100).optional(),
  canInstall: z.boolean(),
  errorMessage: z.string().optional(),
});
export type UpdateState = z.infer<typeof updateStateSchema>;

export const updateStateResultSchema = z.object({
  ok: z.literal(true),
  state: updateStateSchema,
});
export type UpdateStateResult = z.infer<typeof updateStateResultSchema>;

export const ERROR_CODES = [
  'E_INVALID_COMMAND',
  'E_COMMAND_REJECTED',
  'E_CONFLICT',
  'E_VALIDATION',
  'E_NOT_FOUND',
  'E_INVALID_XML',
  'E_UNSUPPORTED_SCHEMA',
  'E_IO',
  'E_UNEXPECTED',
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const openFileRequestSchema = z.object({ path: z.string().min(1) }).strict();
export type OpenFileRequest = z.infer<typeof openFileRequestSchema>;

export const droppedFileRequestSchema = z.object({ path: z.string().min(1) }).strict();
export type DroppedFileRequest = z.infer<typeof droppedFileRequestSchema>;

export const createNewRequestSchema = z.object({ path: z.string().min(1).optional() }).strict();
export type CreateNewRequest = z.infer<typeof createNewRequestSchema>;

export const pickSavePathRequestSchema = z
  .object({ defaultPath: z.string().min(1).optional() })
  .strict();
export type PickSavePathRequest = z.infer<typeof pickSavePathRequestSchema>;

export const windowCloseConfirmationSchema = z.object({ proceed: z.boolean() }).strict();
export type WindowCloseConfirmation = z.infer<typeof windowCloseConfirmationSchema>;

export const sessionRequestSchema = z.object({ sessionId: z.string().min(1) }).strict();
export type SessionRequest = z.infer<typeof sessionRequestSchema>;

export const saveRequestSchema = sessionRequestSchema.extend({
  overwrite: z.boolean().optional(),
});
export type SaveRequest = z.infer<typeof saveRequestSchema>;

export const saveAsRequestSchema = z
  .object({ sessionId: z.string().min(1), path: z.string().min(1) })
  .strict();
export type SaveAsRequest = z.infer<typeof saveAsRequestSchema>;

export const closeRequestSchema = z
  .object({ sessionId: z.string().min(1), force: z.boolean().optional() })
  .strict();
export type CloseRequest = z.infer<typeof closeRequestSchema>;

export const executeCommandRequestSchema = z
  .object({ sessionId: z.string().min(1), command: commandSchema })
  .strict();
export type ExecuteCommandRequest = z.infer<typeof executeCommandRequestSchema>;

export const clipboardSourceRequestSchema = z
  .object({ sessionId: z.string().min(1), ids: z.array(z.string().min(1)).min(1) })
  .strict();
export type ClipboardSourceRequest = z.infer<typeof clipboardSourceRequestSchema>;

export const pasteRequestSchema = z
  .object({
    sessionId: z.string().min(1),
    scope: scopeRefSchema,
    index: z.number().int().nonnegative(),
  })
  .strict();
export type PasteRequest = z.infer<typeof pasteRequestSchema>;

export const tablixCellPositionSchema = z
  .object({ row: z.number().int().nonnegative(), col: z.number().int().nonnegative() })
  .strict();

export const copyCellsRequestSchema = z
  .object({
    sessionId: z.string().min(1),
    id: z.string().min(1),
    cells: z.array(tablixCellPositionSchema).min(1),
  })
  .strict();
export type CopyCellsRequest = z.infer<typeof copyCellsRequestSchema>;

export const pasteCellsRequestSchema = z
  .object({
    sessionId: z.string().min(1),
    id: z.string().min(1),
    row: z.number().int().nonnegative(),
    col: z.number().int().nonnegative(),
  })
  .strict();
export type PasteCellsRequest = z.infer<typeof pasteCellsRequestSchema>;

export const ipcErrorSchema = z.object({
  ok: z.literal(false),
  code: errorCodeSchema,
  reason: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});
export type IpcErrorDto = z.infer<typeof ipcErrorSchema>;

export const commandOkSchema = z.object({
  ok: z.literal(true),
  id: z.string().optional(),
  ids: z.array(z.string()).optional(),
  applied: z
    .array(z.object({ id: z.string(), values: z.record(z.string(), z.unknown()) }))
    .optional(),
  version: z.number().int().nonnegative().optional(),
  cells: z
    .object({
      done: z.number().int().nonnegative(),
      total: z.number().int(),
      source: z.enum(['cells', 'items']).optional(),
    })
    .optional(),
});

export const commandResultSchema = z.discriminatedUnion('ok', [commandOkSchema, ipcErrorSchema]);
export type CommandResult = z.infer<typeof commandResultSchema>;

export const pickFileResultSchema = z.object({
  ok: z.literal(true),
  path: z.string().nullable(),
});
export type PickFileResult = z.infer<typeof pickFileResultSchema>;

export const pickSavePathResultSchema = z.object({
  ok: z.literal(true),
  path: z.string().nullable(),
});
export type PickSavePathResult = z.infer<typeof pickSavePathResultSchema>;

export const recentFilesResultSchema = z.object({
  ok: z.literal(true),
  files: z.array(z.string()),
});
export type RecentFilesResult = z.infer<typeof recentFilesResultSchema>;

export const pendingOpenResultSchema = z.object({
  ok: z.literal(true),
  path: z.string().nullable(),
  paths: z.array(z.string()),
});
export type PendingOpenResult = z.infer<typeof pendingOpenResultSchema>;

export const fontListResultSchema = z.object({
  ok: z.literal(true),
  fonts: z.array(z.string()),
});
export type FontListResult = z.infer<typeof fontListResultSchema>;

export const openFileResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    sessionId: z.string(),
    projection: projectionSchema,
    warnings: z.array(z.string()).optional(),
  }),
  ipcErrorSchema,
]);
export type OpenFileResult = z.infer<typeof openFileResultSchema>;

export const readProjectionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), projection: projectionSchema }),
  ipcErrorSchema,
]);
export type ReadProjectionResult = z.infer<typeof readProjectionResultSchema>;

export const lintFindingSchema = z.object({
  rule: z.string(),
  severity: z.enum(['error', 'warning', 'hint']),
  itemId: z.string().optional(),
  location: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type LintFindingDto = z.infer<typeof lintFindingSchema>;

export const lintResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), findings: z.array(lintFindingSchema) }),
  ipcErrorSchema,
]);
export type LintResult = z.infer<typeof lintResultSchema>;

export const saveResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    path: z.string(),
    bytesIdentical: z.boolean(),
    warning: z.string().optional(),
  }),
  ipcErrorSchema,
]);
export type SaveResult = z.infer<typeof saveResultSchema>;

export const closeResultSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), needsConfirmation: z.literal(true), dirty: z.literal(true) }),
  ipcErrorSchema,
]);
export type CloseResult = z.infer<typeof closeResultSchema>;

export const projectionReadyEventSchema = z.object({
  sessionId: z.string(),
  projection: projectionSchema,
});
export type ProjectionReadyEvent = z.infer<typeof projectionReadyEventSchema>;

export const documentChangedEventSchema = z.object({
  sessionId: z.string(),
  projection: projectionSchema,
  reason: z.enum(['external', 'internal']).optional(),
});
export type DocumentChangedEvent = z.infer<typeof documentChangedEventSchema>;

export const dirtyChangedEventSchema = z.object({
  sessionId: z.string(),
  dirty: z.boolean(),
});
export type DirtyChangedEvent = z.infer<typeof dirtyChangedEventSchema>;

export const conflictDetectedEventSchema = z.object({
  sessionId: z.string(),
  filePath: z.string(),
});
export type ConflictDetectedEvent = z.infer<typeof conflictDetectedEventSchema>;

export const savedEventSchema = z.object({
  sessionId: z.string(),
  path: z.string(),
});
export type SavedEvent = z.infer<typeof savedEventSchema>;

export const openRequestedEventSchema = z.object({
  path: z.string(),
});
export type OpenRequestedEvent = z.infer<typeof openRequestedEventSchema>;

export const sessionClosedEventSchema = z.object({
  sessionId: z.string(),
});
export type SessionClosedEvent = z.infer<typeof sessionClosedEventSchema>;

export const fileMissingChangedEventSchema = z.object({
  sessionId: z.string(),
  filePath: z.string(),
  missing: z.boolean(),
});
export type FileMissingChangedEvent = z.infer<typeof fileMissingChangedEventSchema>;

export const externalReloadFailedEventSchema = z.object({
  sessionId: z.string(),
  filePath: z.string(),
  reason: z.enum(['unreadable', 'unsupportedSchema']),
});
export type ExternalReloadFailedEvent = z.infer<typeof externalReloadFailedEventSchema>;

export const listedSessionSchema = z.object({
  sessionId: z.string(),
  filePath: z.string(),
  dirty: z.boolean(),
  missing: z.boolean(),
  projection: projectionSchema,
});
export type ListedSession = z.infer<typeof listedSessionSchema>;

export const listedSessionsResultSchema = z.object({
  ok: z.literal(true),
  sessions: z.array(listedSessionSchema),
});
export type ListedSessionsResult = z.infer<typeof listedSessionsResultSchema>;
