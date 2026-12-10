# RDLC Report Designer — Arquitectura

Documento técnico del proyecto: describe **cómo está hecho hoy** el código. Complementa al `README.md` (qué hace la app y cómo se usa).

> Revisado contra el código el 2026-11-28. Si algo de aquí no coincide con el código, manda el código y hay que corregir este documento. Los cambios de arquitectura previstos están en [docs/refactor/0001-plan-de-cambios-2026-11-28.md](./docs/refactor/0001-plan-de-cambios-2026-11-28.md).

# Visión general

Editor de escritorio (Electron) para layouts `.rdlc`/`.rdl` con el esquema RDL 2016/01. Tres ideas guían todo el diseño:

1. **El backend posee el documento.** El proceso main guarda el XML en memoria como un árbol _lossless_ (`xml-trueformat`). Lo que no se toca se escribe byte a byte igual que en el original: nunca se regenera el XML completo.
2. **El front solo envía comandos.** El renderer nunca toca el XML. Manda comandos tipados por IPC; el backend aplica cada uno como una transacción y responde con los valores normalizados o con una proyección nueva.
3. **La proyección solo sirve para pintar.** El JSON que recibe el front es un modelo de lectura con pérdida a propósito: geometría, estilos, texto, tablix y metadatos. No lleva comentarios, orden de atributos ni whitespace.

El mismo motor (sesiones, comandos y dominio) también corre sin Electron como servidor MCP.

## Paquetes del monorepo

| Paquete                                          | Qué contiene                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `apps/back` (`@rdlc-designer/back`)              | Proceso main de Electron con NestJS (solo DI), dominio, preload, servidor MCP (`src/mcp`) y E2E |
| `apps/front` (`@rdlc-designer/front`)            | Renderer: React 19, Konva, Monaco, Tailwind v4 y shadcn                                         |
| `packages/contracts`                             | Esquemas zod compartidos: comandos, proyección, IPC, estilos y fuentes de Business Central      |
| `packages/i18n`                                  | Catálogos ICU en/es con claves tipadas; los usan el main y el renderer                          |
| `packages/rdlc-mcp` (`@jjp00/rdlc-designer-mcp`) | Empaqueta para npm el servidor MCP de `apps/back/src/mcp`                                       |
| `fixtures/corpus`                                | 10 informes reales para los golden tests                                                        |

Orquestación con `turborepo` y workspaces de `pnpm`. Todo es TypeScript.

# Librerías

## Backend (`apps/back`)

- `electron` 44, `electron-vite` (build de main, preload y renderer; HMR en dev) y `electron-builder` (NSIS, MSI, portable y zip).
- `@nestjs/common` / `@nestjs/core` 12: solo inyección de dependencias por tokens; los módulos no tienen lógica.
- `xml-trueformat`: parser y serializer lossless (dependencia de npm).
- `zod` 4 (a través de `contracts`): valida los payloads que llegan por IPC y por MCP.
- `chokidar`: vigilancia de ficheros.
- `libxml2-wasm`: validación contra el XSD oficial RDL 2016/01 (`apps/back/resources/rdl2016`).
- `electron-log`, `electron-updater`, `@modelcontextprotocol/sdk`.
- `fast-xml-parser`: solo lo usa un test de diagnóstico (`test/golden/parser-comparison.diagnostic.spec.ts`), resto de la comparativa de parsers de la Fase 0.

## Frontend (`apps/front`)

- `react` 19, `konva` 10 y `react-konva` (lienzo).
- `monaco-editor`: editor de expresiones y del bloque `<Code>` con un lenguaje VB propio.
- `tailwindcss` v4, `shadcn` (sobre `radix-ui`), `cmdk` (paleta de comandos) y `lucide-react`.
- **Sin store externa**: no se usan `zustand` ni `zundo`. El estado vive en hooks de React que llaman a funciones puras (ver [Frontend](#frontend)).

## Calidad

- `vitest` para unit y golden tests; `@testing-library/react` con `jsdom` en el front.
- `@playwright/test` contra la app Electron real (`apps/back/e2e`).
- Stryker para mutation testing (`stryker/`) y SonarQube (`sonar/`, `sonar-project.properties`).
- ESLint (typescript-eslint y react-hooks), Prettier, Husky y lint-staged.
- CI en GitHub Actions (`.github/workflows/ci.yml`, en PR contra `main`): format, lint, typecheck, unit y E2E. Release (`release.yml`, en tags `v*`): instaladores de Windows y publicación del paquete MCP en npm.

# Backend

## Capas y carpetas

```
apps/back/src/
├── domain/                     # TS puro: no importa Nest, Electron ni Node
│   ├── document/
│   │   ├── tree/               # RdlcNode / RdlcDocument: interfaz propia del árbol + transacciones
│   │   ├── commands/           # un fichero por comando o familia; applyCommand hace el dispatch
│   │   ├── index/              # DocumentIndex: Name → nodo, región y límites de página
│   │   ├── geometry/           # leer/escribir Top/Left/Width/Height, clamp, inserción en orden XSD
│   │   ├── style/              # Length: parseo y formato de medidas; readStyle: lectura de <Style>
│   │   ├── tablix/             # lectura de la rejilla y la jerarquía del tablix (comandos y proyección)
│   │   └── templates/          # BLANK_REPORT_XML (plantilla de «Nuevo»)
│   └── lint/                   # lintDocument + reglas del panel de Problemas
├── application/
│   ├── ports/out/              # puertos de salida: interfaz + token Symbol
│   └── services/               # SessionService, CommandService, UpdateService, LocaleRuntime (+ ISessionService, ICommandService)
├── infrastructure/             # adaptadores de salida
│   ├── rdlc/                   # TrueFormatXmlAdapter, TrueFormatProjectionAdapter, trueformat/ (TrueFormatDocument, ChangeRecorder)
│   └── fs/ events/ validation/ fonts/ recent/ locale/ updates/
├── presentation/ipc/           # IpcController, UpdateController, ipcErrorMapper, PendingOpenQueue
├── mcp/                        # servidor MCP headless: createServer, tools, outline, headlessContext
├── modules/                    # módulos Nest: solo cableado
├── lifecycle/                  # argumentos de arranque y ciclo de la ventana
├── security/                   # endurecimiento de la navegación del renderer
├── shared/                     # Either, DomainError, ERROR_REASONS, describeError
├── main.ts                     # arranque de Electron + Nest, instancia única, modo QA
└── preload.ts                  # contextBridge: expone window.api (RdlcApi)
```

No hay carpeta `ports/in`: el puerto de entrada son las interfaces `ISessionService` e `ICommandService`, que usan tanto `IpcController` como las herramientas MCP.

## Cableado NestJS

`AppModule` importa `DomainModule` (vacío), `ApplicationModule`, `InfrastructureModule` y `PresentationModule`. Los módulos solo enlazan tokens con clases:

| Token                                        | Adaptador                                                | Para qué                                               |
| -------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| `FILE_SYSTEM_PORT`                           | `NodeFileSystemAdapter`                                  | leer, escribir, `stat`, `exists`                       |
| `FILE_WATCHER_PORT`                          | `ChokidarWatcherAdapter`                                 | cambios y borrados externos (`awaitWriteFinish` 80 ms) |
| `RDLC_PARSER_PORT` / `RDLC_SERIALIZER_PORT`  | `TrueFormatXmlAdapter`                                   | XML ↔ árbol lossless                                   |
| `RDLC_PROJECTION_PORT`                       | `TrueFormatProjectionAdapter`                            | árbol → `ProjectionDto`                                |
| `XML_SCHEMA_VALIDATOR_PORT`                  | `LibXml2SchemaValidatorAdapter`                          | XSD RDL 2016/01                                        |
| `AVAILABLE_FONTS_PORT`                       | `BusinessCentralFontsAdapter`                            | fuentes que admite Business Central                    |
| `RECENT_FILES_PORT`                          | `JsonRecentFilesAdapter`                                 | `userData/recent-files.json`                           |
| `LOCALE_PREFERENCE_PORT` (+ `LocaleRuntime`) | `JsonLocalePreferenceAdapter`                            | `userData/locale.json`; override con `RDLC_LOCALE`     |
| `UPDATER_PORT` / `UPDATE_PREFERENCE_PORT`    | `ElectronUpdaterAdapter` / `JsonUpdatePreferenceAdapter` | actualizaciones y versión omitida                      |
| `EVENT_BUS_PORT`                             | `ElectronEventBusAdapter`                                | eventos al renderer (`webContents.send`)               |
| `SESSION_SERVICE` / `COMMAND_SERVICE`        | `SessionService` / `CommandService`                      | casos de uso                                           |

El servidor MCP **no usa Nest**: `mcp/headlessContext.ts` crea a mano `SessionService` y `CommandService` con los mismos adaptadores (sin Electron) y un `HeadlessEventBus`. Si un servicio recibe una dependencia nueva, hay que añadirla en los dos sitios.

## Servicios de aplicación

### `SessionService`

Guarda `Map<sessionId, Session>`. Cada sesión tiene: `filePath`, `document`, `index`, `originalBytes`, `version`, `dirty`, `lastWriteMs`/`lastWriteSize`, `writing`, `missing`, `reportedConflict`, `clipboard` y `unwatch`.

- **Abrir** (`open`): lee, parsea, comprueba que la raíz es `Report` con el namespace RDL 2016/01, valida el XSD (solo avisa: `warnings`), construye el índice y empieza a vigilar el fichero.
- **Nuevo** (`createNew`): escribe `BLANK_REPORT_XML` en la ruta elegida y la abre.
- **Guardar** (`save`): si el fichero cambió en disco desde la última lectura o escritura, devuelve `E_CONFLICT` salvo que se pida `overwrite` sobre ese mismo cambio ya avisado. Después serializa, **valida el XSD (si falla no escribe: `E_VALIDATION`)**, escribe y marca limpio. `saveAs` hace lo mismo en otra ruta y mueve el watcher.
- **Recargar** (`reload`): vuelve a leer del disco y descarta los cambios.
- **Cerrar** (`close`): con cambios sin guardar devuelve `{ closed: false, reason: 'dirty' }` salvo `force`.
- `save`, `saveAs` y `reload` se ejecutan en serie por sesión (`enqueue`).
- **Portapapeles por sesión**: `items` (subárboles XML exactos) o `cells` (contenido de celdas con su desplazamiento).
- **Dirty**: `touch()` lo activa cuando el documento queda sucio; `refreshDirty()` (tras undo/redo) lo quita si el XML serializado vuelve a ser idéntico a `originalBytes`.
- **Cambio externo**: se ignora si `mtime` y tamaño coinciden con la última escritura propia o si los bytes no cambiaron. Si la sesión está limpia, re-parsea y emite `documentChanged` con `reason: 'external'`. Si está sucia, emite `conflictDetected` (una vez por contenido) y no toca nada. Si el fichero se borra, emite `fileMissingChanged`; guardar lo vuelve a crear.

### `CommandService`

Guarda un journal por sesión: `{ document, undoStack, redoStack }`. Si el documento de la sesión cambia (recarga o cambio externo), el journal se reinicia.

- `execute`: `getEditTarget` → `applyCommand` → apila el `DocumentChange`, vacía el redo → `rebuildIndex` → `touch` (con proyección completa si el comando la pide; ver [Catálogo de comandos](#catálogo-de-comandos)).
- `undo` / `redo`: `change.undo()` / `change.redo()` → `rebuildIndex` → `touch` con proyección completa → `refreshDirty`.
- `copy`, `cut` (copia + `deleteItems`), `paste`, `copyCells` y `pasteCells` usan el portapapeles de la sesión y los comandos internos `insertClones` / `insertCellClones`.
- `drop(sessionId)` borra el journal. **Lo tiene que llamar quien cierra la sesión**: hoy `IpcController` (canal `close`) y tres sitios de `mcp/tools.ts`.

### `UpdateService`

Busca, descarga e instala actualizaciones a través de `UpdaterPort`, y recuerda la versión omitida. Lo expone `UpdateController`.

## Dominio

### Árbol y transacciones

Los comandos trabajan sobre la interfaz `RdlcNode` (`domain/document/tree/RdlcNode.ts`): atributos, hijos, texto, crear, clonar, insertar, quitar y `beginTransaction()`. La implementa `TrueFormatNode` en infraestructura.

El undo es **genérico**: `ChangeRecorder` guarda una foto de cada elemento la primera vez que una transacción abierta lo modifica (hijos, textos, atributos, `selfClosing`, whitespace de atributos). Al confirmar, guarda también la foto final. Deshacer y rehacer restauran esas fotos, así que **ningún comando describe cómo invertirse** y el undo devuelve el XML byte a byte.

### Comandos

Todos tienen la misma forma:

```ts
applyX(ctx: CommandContext, command: XCommand): Either<DomainError, CommandOutcome>
// ctx = { root: RdlcNode, index: DocumentIndex }
```

`applyCommand` abre la transacción, despacha por `command.cmd`, hace rollback si el resultado es `Left` o si salta una excepción, y si no confirma y devuelve el outcome con el `change`. El outcome puede llevar:

- `applied`: valores normalizados por id, que el front aplica sobre su proyección.
- `createdId` / `createdIds`: ids de los items creados.
- `cells`: cuántas celdas se pegaron.
- `snapshotOut`: pide proyección completa aunque el comando normalmente no la mande.

Además de los comandos públicos hay **comandos internos** (`domain/document/commands/internal.ts`: `insertClone`, `insertClones`, `insertCellClones`). Llevan nodos `RdlcNode` y por eso no están en el contrato; los usa el pegado.

Los errores son `CommandRejectedError.of(reason, params)`, con `reason` dentro de `ERROR_REASONS` (`shared/errorReasons.ts`). El front los traduce con `packages/i18n`.

### Índice

`DocumentIndex.build(root)` mapea `Name` → nodo para los report items (`Line`, `Rectangle`, `Textbox`, `Image`, `Subreport`, `Chart`, `GaugePanel`, `Map`, `Tablix`, `CustomReportItem`), y guarda la región de cada uno, los nombres anidados y los límites de página. Se reconstruye entero tras cada comando, undo/redo, recarga y cambio externo.

### Lint (panel de Problemas)

`lintDocument(root)` aplica las reglas de `domain/lint/rules` (`unknownField`, `reportItemMissing`, `unbalancedBrackets`) y ordena por severidad y posición en el documento. Se pide por el canal IPC `lint` y desde MCP.

El catálogo de expresiones para el autocompletado y el resaltado (`Fields!`, `Parameters!`, `Globals!`, `User!`, funciones RDL y funciones del `<Code>`) **vive en el front**: `lib/expressionCatalog.ts` y `lib/monacoSetup.ts`.

## Proyección

`TrueFormatProjectionAdapter.project({ sessionId, filePath, document, version })` devuelve el `ProjectionDto`.

- **Lee el árbol por `RdlcNode`**, igual que los comandos: no depende de `xml-trueformat`. Medidas (`parseLength`), estilos (`readStyle`) y rejilla del tablix (`domain/document/tablix`) se leen con las mismas funciones que usan los comandos.
- **La salida no se valida con zod en ejecución**: el puerto está tipado como `ProjectionDto` y `test/projection/corpus.snapshot.spec.ts` valida y fija la proyección de los 10 informes del corpus.
- Los items desconocidos salen como `kind: 'unknown'` con su geometría. Su id es el `Name` o `<Tag>__N` si no tiene.

## Presentación (IPC)

`IpcController.register()` registra un `ipcMain.handle` por canal. Casi todos pasan por `handle(schema, payload, caso de uso, mapeo)`:

1. `schema.safeParse(payload)`; si falla devuelve `E_INVALID_COMMAND` con los problemas de zod.
2. Llama al caso de uso, que devuelve `Either<DomainError, T>`.
3. `Right` → DTO de respuesta. `Left` → `toIpcError` (`code`, `reason`, `params`, `message`, `data`). Una excepción → `E_UNEXPECTED`.

**Rutas de confianza**: el renderer solo puede abrir rutas que el usuario eligió en un diálogo, soltó en la ventana, pasó por línea de comandos o tiene en recientes. Para crear o guardar como, solo rutas elegidas en el diálogo de guardar.

**Canales** (`IPC_CHANNELS` en `packages/contracts/src/ipc.ts`):

| Grupo         | Canales                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| Ficheros      | `pickFile`, `pickSavePath`, `pendingOpen`, `registerDroppedFile`, `recentFiles`                                |
| Sesiones      | `openFile`, `createNew`, `save`, `saveAs`, `reloadFile`, `close`, `listSessions`, `readProjection`, `lint`     |
| Edición       | `executeCommand`, `undo`, `redo`, `copy`, `cut`, `paste`, `copyCells`, `pasteCells`                            |
| Ventana       | `confirmWindowClose`, `acknowledgeCloseRequest`                                                                |
| Varios        | `listFonts`, `getLocale`, `setLocale`                                                                          |
| Actualización | `getUpdateState`, `checkForUpdates`, `downloadUpdate`, `installUpdate`, `skipUpdateVersion`, `openReleasePage` |

**Eventos backend → front** (`IPC_EVENTS`): `documentChanged`, `dirtyChanged`, `conflictDetected`, `saved`, `sessionClosed`, `fileMissingChanged`, `externalReloadFailed`, `closeRequested`, `openRequested`, `updateStateChanged`. `projectionReady` está definido pero no se emite.

**Errores** (`ERROR_CODES`):

| Código                 | Cuándo                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `E_INVALID_COMMAND`    | el payload no pasa el esquema zod                                                               |
| `E_COMMAND_REJECTED`   | el dominio rechaza el comando (`reason` explica por qué); el front vuelve a pedir la proyección |
| `E_CONFLICT`           | el fichero cambió en disco y hay cambios sin guardar                                            |
| `E_VALIDATION`         | el XML no cumple el XSD al guardar; no se escribe nada                                          |
| `E_NOT_FOUND`          | el fichero o la sesión no existen                                                               |
| `E_INVALID_XML`        | el fichero no es XML válido                                                                     |
| `E_UNSUPPORTED_SCHEMA` | la raíz no es `Report` o el namespace no es RDL 2016/01                                         |
| `E_IO`                 | fallo de lectura, escritura o vigilancia                                                        |
| `E_UNEXPECTED`         | excepción no prevista                                                                           |

El front traduce primero por `reason` y, si no hay traducción, por `code` (`apps/front/src/lib/errors.ts`).

# Contrato (`packages/contracts`)

| Fichero         | Qué define                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------- |
| `commands.ts`   | `commandSchema` (unión discriminada por `cmd`), `ScopeRef`, `NewItemSpec`, `BatchableCommand` |
| `projection.ts` | `ProjectionDto` y todos los DTO de items, tablix y metadatos                                  |
| `style.ts`      | `StyleDto` y `StylePatch`                                                                     |
| `ipc.ts`        | canales, eventos, códigos de error, esquemas de petición y de respuesta                       |
| `api.ts`        | `RdlcApi`: la interfaz de `window.api` que implementa `preload.ts`                            |
| `fonts.ts`      | fuentes de Business Central                                                                   |
| `common.ts`     | `Length` (`{ value, unit: 'cm' \| 'mm' \| 'in' \| 'pt' }`)                                    |

Los tipos TS salen de los esquemas con `z.infer`. El servidor MCP genera su catálogo de comandos (`rdlc_list_commands`) a partir de `commandSchema.options`, así que **un comando nuevo aparece en MCP sin tocar nada más**.

# Frontend

## Carpetas

```
apps/front/src/
├── App.tsx, main.tsx     # composición raíz
├── hooks/                # useWorkspace (pestañas, IPC, eventos), useItemEditing (selección + comandos),
│                         # teclado (useGlobalKeys, useEditorKeys), paleta, tema, updater, lint...
├── lib/                  # funciones puras con tests: workspace, projection, tablix, hit, textEditor,
│                         # palette, monacoSetup, expressionCatalog, windowClose...
├── components/
│   ├── canvas/           # lienzo Konva: ItemView, SelectionFrame, PageResizeLayer, reglas y hooks de puntero/zoom/marquee
│   ├── panels/           # inspector, diálogos (texto, grupo, filtros, expresión), jerarquía, variables, paleta
│   └── ui/               # componentes shadcn
└── test/                 # utilidades de test
```

## Estado

No hay store externa. `useWorkspace()` guarda un `WorkspaceState` con `useState` (y un `stateRef` para los callbacks), y todas las transiciones son funciones puras de `lib/workspace.ts` (`openTab`, `removeTab`, `applyDocumentChanged`, `closeTargets`…), testeadas sin React.

```ts
interface WorkspaceState {
  tabs: Map<string, TabState>;
  order: string[];
  activeSessionId: string | null;
}

interface TabState {
  sessionId: string;
  path: string; // clave del anti-duplicados (comparación normalizada)
  projection: ProjectionDto;
  dirty: boolean;
  conflict: string | null;
  fileMissing: string | null;
  status: string;
  error: string | null;
  reloads: number;
  hasClipboard: boolean;
  ui: TabUiState; // sobrevive al cambio de pestaña
}

interface TabUiState {
  selectedId: string | null;
  selectedIds: string[];
  selectedCell: SelectedCell | null;
  zoom: number;
  showVariables: boolean;
  showHierarchy: boolean;
}
```

`TabUiState` se guarda en `sessionStorage` con un retardo de 300 ms (`lib/tabUiPersister.ts`, `lib/tabUiStorage.ts`).

`useWorkspace` devuelve `WorkspaceCore`: el documento activo, las pestañas, `sendCommand`, `updateProjection`, abrir/guardar/cerrar, undo/redo y la resolución de conflictos y del cierre de ventana (`lib/windowClose.ts`).

`useItemEditing(core)` construye `ItemEditing`: la selección (que se escribe en `tab.ui`) y una función por cada acción de edición. Son unas 75 propiedades.

## Componentes

```
App                                   # useWorkspace + useItemEditing + diálogos de nivel app
├── ReportTab                         # marco estable: EditorToolbar, FormatToolbar, TabStrip
│   └── ReportBody key={sessionId}    # se vuelve a montar al cambiar de pestaña
│       ├── EditorBanners
│       ├── LeftPanels                # Jerarquía y Variables
│       ├── CanvasColumn → CanvasArea # stage Konva
│       ├── InspectorColumn           # propiedades del item seleccionado
│       ├── ProblemsPanel
│       └── StatusBar
├── WorkspaceDialogs
└── CommandPalette
```

Solo la pestaña activa monta el editor: un stage Konva, un juego de paneles y un Monaco. Lo que debe sobrevivir al cambio de pestaña vive en `tab.ui`, no en los componentes.

`ItemEditing` y `WorkspaceCore` viajan **por props**: App → ReportTab → CanvasColumn → CanvasArea (`CanvasAreaProps` tiene unas 60 propiedades). Solo hay tres contextos de React: abrir el editor de texto (`canvas/textEditContext.ts`), el preview en vivo mientras se arrastra un valor del inspector (`hooks/scrubPreviewContext.ts`) y el updater (`hooks/updaterContext.ts`).

## Sincronización con el backend

1. Un componente llama a una acción de `ItemEditing` (p. ej. `moveTo`).
2. Muchas acciones aplican primero un parche local sobre la proyección (`updateProjection` + `patchItem`) para que la UI responda al instante.
3. `sendCommand` llama a `window.api.executeCommand(sessionId, command)`.
4. Respuesta `ok` con `applied` → el front aplica esos valores normalizados sobre su proyección.
5. Respuesta de error → muestra el error de la pestaña y **vuelve a pedir la proyección completa** (`readProjection`), que deshace el parche optimista.
6. Si el comando cambia la estructura, el backend emite además `documentChanged` (`reason: 'internal'`) con la proyección completa. `applyDocumentChanged` solo la acepta si su `version` no es anterior a la de la pestaña.

Undo y redo siempre devuelven la proyección completa por `documentChanged`.

# MCP

`apps/back/src/mcp` expone por stdio 16 herramientas: `rdlc_open`, `rdlc_create`, `rdlc_list_sessions`, `rdlc_get_report`, `rdlc_get_outline`, `rdlc_get_item`, `rdlc_find`, `rdlc_lint`, `rdlc_list_commands`, `rdlc_apply_commands`, `rdlc_undo`, `rdlc_redo`, `rdlc_save`, `rdlc_save_as`, `rdlc_reload` y `rdlc_close`. Usa los mismos `SessionService` y `CommandService` que la app (vía `createHeadlessContext`), así que tiene el mismo round-trip, el mismo undo y la misma validación del XSD al guardar. Los eventos que en la app son diálogos (conflicto, fichero borrado, recarga externa) llegan al agente como `notices` en la siguiente respuesta de la sesión. Más en [docs/features/0004-servidor-mcp.md](./docs/features/0004-servidor-mcp.md).

# i18n

`packages/i18n` tiene los catálogos ICU (en y es) con claves tipadas a partir del catálogo EN: una clave que no existe rompe `tsc`. El idioma se resuelve por preferencia guardada → idioma del sistema → EN, con override `RDLC_LOCALE`. El main traduce los diálogos nativos; el renderer usa `useT()`. Ver `packages/i18n/README.md`.

# Flujo completo de una edición

```
1. El usuario arrastra un textbox en Konva y suelta
2. useItemEditing.moveTo → parche local de top/left en la proyección
3. window.api.executeCommand(sessionId, { cmd: 'setLocation', id, top, left })
4. IpcController: zod valida → CommandService.execute
5. applyCommand abre transacción → applySetLocation → commit; el journal apila el cambio
6. SessionService.touch: version + 1; si el documento pasa a sucio → evento dirtyChanged
7. Respuesta { ok: true, version, applied } → el front aplica los valores normalizados
   (si ok: false → el front pide la proyección completa y deshace su parche)
8. El front pinta «*» en la pestaña al recibir dirtyChanged
9. Ctrl+S → api.save(sessionId) → conflicto en disco? → serializa → XSD → escribe
   → markClean → eventos dirtyChanged(false) y saved
```

# Catálogo de comandos

Envolvente común:

```ts
api.executeCommand(sessionId, command): Promise<CommandResult>

type CommandResult =
  | {
      ok: true;
      version?: number;
      id?: string; // primer item creado
      ids?: string[]; // todos los creados
      applied?: { id: string; values: Record<string, unknown> }[]; // valores normalizados
      cells?: { done: number; total: number; source?: 'cells' | 'items' };
    }
  | { ok: false; code: ErrorCode; reason?: string; params?: Record<string, string | number>; message?: string; data?: unknown };
```

- **Ids = `Name` del elemento** (la clave del índice). Al insertar, `name` es opcional: si falta, el backend elige el siguiente libre (`nextItemName`).
- **Un comando = una acción terminada** (soltar el ratón, salir del campo, «Aplicar»), no un frame. Un drag es un paso de undo.
- **Todo comando es una transacción**: se aplica entero o no se aplica, y el undo sale del registro de cambios del documento.
- La columna **Proy.** indica si el comando hace que el backend emita la proyección completa (`RESENDS_PROJECTION` en `CommandService.ts`). Un comando puede pedirla también caso a caso con `snapshotOut`.

## Items y geometría

| Comando            | Payload                                                                                                         | Proy. |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | ----- |
| `setLocation`      | `{ id, top, left }`                                                                                             | no    |
| `setSize`          | `{ id, width, height }`                                                                                         | no    |
| `setBounds`        | `{ id, top, left, width, height }`                                                                              | no    |
| `setZIndex`        | `{ id, zIndex }`                                                                                                | no    |
| `setName`          | `{ id, name }`                                                                                                  | sí    |
| `setVisibility`    | `{ id, hidden: boolean \| string \| null }` (`null` quita `Hidden`)                                             | no    |
| `setItemOptions`   | `{ id, canGrow?, keepTogether?, repeatColumnHeaders?, repeatRowHeaders?, noRowsMessage? }`                      | no    |
| `setItemPageBreak` | `{ id, breakLocation: 'None' \| 'Start' \| 'End' \| 'Between' \| null }`                                        | no    |
| `setStyle`         | `{ id, style: StylePatch }`; `textAlign`, `listStyle` y `format` se escriben donde los lee BC (párrafos y runs) | no    |
| `setImageOptions`  | `{ id, source?, value?, mimeType?, sizing? }` (`null` quita el valor)                                           | no    |
| `insertItem`       | `{ scope, index, item: NewItemSpec }`                                                                           | sí    |
| `deleteItem`       | `{ id }`                                                                                                        | sí    |
| `moveItem`         | `{ id, toScope, toIndex, top?, left? }`: cambia de contenedor u orden                                           | sí    |
| `duplicateItem`    | `{ id, name? }`: clona el subárbol XML exacto                                                                   | sí    |
| `batch`            | `{ commands: BatchableCommand[] }`: varios comandos en un paso de undo                                          | sí    |
| `moveItems`        | `{ ids, dx, dy }`: desplaza varios; omite el contenido de celda                                                 | no    |
| `deleteItems`      | `{ ids }`                                                                                                       | sí    |
| `duplicateItems`   | `{ ids }`                                                                                                       | sí    |

`BatchableCommand`: `moveItems`, `deleteItems`, `duplicateItems`, `setLocation`, `setSize`, `setBounds`, `resizeTable`, `setZIndex`, `setName`, `setVisibility`, `setItemOptions`, `setItemPageBreak`, `setStyle`, `setParagraphs`, `deleteItem`, `duplicateItem`.

**Comandos sobre un conjunto.** Una acción sobre la selección usa `moveItems`, `deleteItems`, `duplicateItems`, `copy` o `cut`, nunca un lote de comandos por elemento. El dominio reduce los `ids` a los de más arriba (`selection/selectionRoots.ts`): lo que va dentro de otro elemento listado no se toca por separado. Una operación nueva se añade a la tabla de `commands/itemsCommand.ts` y solo describe qué hacer con cada uno.

`NewItemSpec`: `textbox` (con `text?`), `rectangle`, `line`, `image` o `tablix`, con `name?`, `top`, `left`, `width`, `height` y `style?`.

```ts
type ScopeRef =
  | { kind: 'body' }
  | { kind: 'pageHeader' }
  | { kind: 'pageFooter' }
  | { kind: 'rectangle'; id: string }
  | { kind: 'tablixCell'; id: string; row: number; col: number }
  | { kind: 'tablixHeader'; id: string; axis: 'row' | 'column'; path: number[] }
  | { kind: 'tablixCorner'; id: string; row: number; col: number };
```

## Texto

| Comando         | Payload                                                                   | Proy. |
| --------------- | ------------------------------------------------------------------------- | ----- |
| `setText`       | `{ id, p, r, value }`: valor de **un** run (texto o `=expresión`)         | no    |
| `setParagraphs` | `{ id, paragraphs: ParagraphDto[] }`: reemplaza todos los párrafos y runs | no    |
| `setRunLabel`   | `{ id, p, r, label: string \| null }`: etiqueta de diseño del run         | no    |

`setText` es el cambio mínimo en el XML; `setParagraphs` es el commit del editor de texto y regenera ese subárbol.

## Página e informe

| Comando                  | Payload                                                                         | Proy. |
| ------------------------ | ------------------------------------------------------------------------------- | ----- |
| `setPageSize`            | `{ width, height }`                                                             | sí    |
| `setPageMargins`         | `{ top, bottom, left, right }`                                                  | sí    |
| `setRegionHeight`        | `{ region: 'pageHeader' \| 'pageFooter' \| 'body', height }`                    | sí    |
| `setSectionWidth`        | `{ width }`                                                                     | sí    |
| `setHeaderFooterOptions` | `{ region: 'pageHeader' \| 'pageFooter', printOnFirstPage?, printOnLastPage? }` | no    |
| `setRegionPresent`       | `{ region: 'pageHeader' \| 'pageFooter', present }`                             | sí    |
| `setReportCode`          | `{ code }`                                                                      | sí    |

## Tablix: cuerpo

| Comando                                                    | Payload                                               | Proy. |
| ---------------------------------------------------------- | ----------------------------------------------------- | ----- |
| `resizeTable`                                              | `{ id, top, left, width, height }`                    | no    |
| `resizeColumn`                                             | `{ id, column, width }`                               | no    |
| `resizeRow`                                                | `{ id, row, height }`                                 | no    |
| `addRow`                                                   | `{ id, row, where?: 'above' \| 'below', height? }`    | sí    |
| `addRowOutsideGroup` / `addRowInsideGroup` / `addTotalRow` | `{ id, row, where: 'above' \| 'below', height? }`     | sí    |
| `deleteRow` / `deleteRows`                                 | `{ id, row }` / `{ id, rows: number[] }`              | sí    |
| `addColumn`                                                | `{ id, column, where?: 'left' \| 'right', width? }`   | sí    |
| `deleteColumn` / `deleteColumns`                           | `{ id, column }` / `{ id, columns: number[] }`        | sí    |
| `mergeCells`                                               | `{ id, row, col, rowSpan, colSpan }`                  | sí    |
| `unmergeCells`                                             | `{ id, row, col }`                                    | sí    |
| `setTablixFilters`                                         | `{ id, filters: { expression, operator, values }[] }` | no    |

## Tablix: grupos y miembros

`axis` es `'row'` o `'column'`; `path` es la posición del miembro en su jerarquía (la misma que `TablixMemberDto.path`).

| Comando                              | Payload                                                               | Proy. |
| ------------------------------------ | --------------------------------------------------------------------- | ----- |
| `addRowGroup` / `addColumnGroup`     | `{ id, row, expression }` / `{ id, column, expression }`              | sí    |
| `addRowToGroup` / `addColumnToGroup` | `{ id, row, groupPath }` / `{ id, column, groupPath }`                | sí    |
| `deleteRowGroup`                     | `{ id, axis, path }`                                                  | sí    |
| `setGroupName`                       | `{ id, axis, path, name }`                                            | sí    |
| `setGroupExpression`                 | `{ id, axis, path, expression }`                                      | no    |
| `setGroupExpressions`                | `{ id, axis, path, expressions: string[] }`                           | no    |
| `setGroupSorting`                    | `{ id, axis, path, sorts: { expression, direction? }[] }`             | no    |
| `setGroupPageBreaks`                 | `{ id, axis, path, between, start, end, resetPageNumber? }`           | no    |
| `setGroupPageName`                   | `{ id, axis, path, pageName }`                                        | no    |
| `setMemberVisibility`                | `{ id, axis, path, hidden: boolean \| string \| null }`               | no    |
| `setMemberToggleItem`                | `{ id, axis, path, item: string \| null }`                            | no    |
| `setMemberOptions`                   | `{ id, axis, path, repeatOnNewPage?, keepWithGroup?, keepTogether? }` | no    |

## Lo que no son comandos

- `undo`, `redo`, `copy`, `cut`, `paste`, `copyCells` y `pasteCells` son métodos de la API, no comandos: no van en `commandSchema` (copiar no cambia el documento).
- Selección, zoom y paneles son estado de UI del front (`TabUiState`).

## Añadir un comando hoy

1. Esquema zod en `packages/contracts/src/commands.ts` y entrada en `commandSchema` (y en `batchableCommandSchema` si se puede agrupar).
2. `applyX` en `apps/back/src/domain/document/commands/` y su `case` en `applyCommand.ts`.
3. Entrada en `RESENDS_PROJECTION` (`CommandService.ts`); si falta, `tsc` falla.
4. Si la proyección debe mostrar un dato nuevo: campo en `projection.ts` y lectura en `TrueFormatProjectionAdapter.ts`.
5. Nuevos `reason` de error en `shared/errorReasons.ts` y su texto en `packages/i18n`.
6. Acción en `useItemEditing.ts` (interfaz `ItemEditing`, implementación y objeto devuelto) con su parche optimista si hace falta.
7. UI: panel, menú o paleta, y las props que haga falta pasar hasta el componente.
8. Tests: dominio (`apps/back/test/domain`), front y, si es interacción, E2E.

Undo/redo, validación del payload y MCP salen gratis.

# Esquema de proyección

El JSON de renderizado tiene **pérdida a propósito**: solo lo que necesitan el lienzo y los paneles. Los esquemas están en `packages/contracts/src/projection.ts` y `style.ts`.

## Raíz, página y metadatos

```ts
type ProjectionDto = {
  sessionId: string;
  version: number; // sube con cada cambio; el front descarta snapshots más antiguos
  reportName: string; // nombre del fichero sin extensión
  meta: ReportMetaDto;
  page: PageDto;
};

type PageDto = {
  width: Length;
  height: Length;
  margins: { top: Length; bottom: Length; left: Length; right: Length };
  header: RegionDto;
  body: RegionDto;
  footer: RegionDto;
};

type RegionDto = {
  width: Length; // ancho de la sección
  height: Length;
  items: ItemDto[];
  printOnFirstPage?: boolean;
  printOnLastPage?: boolean;
  present?: boolean; // si la cabecera/pie existe en el XML
};

type ReportMetaDto = {
  code: { text: string; functions: { name: string; parameters?: string[] }[] }; // bloque <Code> VB
  fields: { name: string; dataType?: string }[];
  parameters: { name: string; dataType?: string; default?: string; prompt?: string }[];
  embeddedImages?: { name: string; mimeType?: string }[];
};
```

## Items

```ts
type ItemDto = TextboxDto | RectangleDto | LineDto | ImageDto | TablixDto | UnknownItemDto;

type ItemBaseDto = {
  id: string; // = Name
  top: Length;
  left: Length;
  width: Length;
  height: Length;
  zIndex?: number;
  hidden?: boolean | string; // literal o expresión
  pageBreak?: 'None' | 'Start' | 'End' | 'StartAndEnd' | 'Between';
  style?: StyleDto;
};

type TextboxDto = ItemBaseDto & {
  kind: 'textbox';
  paragraphs: ParagraphDto[];
  canGrow?: boolean;
  keepTogether?: boolean;
};
type RectangleDto = ItemBaseDto & {
  kind: 'rectangle';
  children: ItemDto[];
  keepTogether?: boolean;
};
type LineDto = ItemBaseDto & { kind: 'line' };
type ImageDto = ItemBaseDto & {
  kind: 'image';
  source?: 'External' | 'Embedded' | 'Database';
  value?: string;
  mimeType?: string;
  sizing?: string;
};
type UnknownItemDto = ItemBaseDto & { kind: 'unknown'; tagName: string; path: string };

type ParagraphDto = { runs: TextRunDto[]; style?: StyleDto };
type TextRunDto = { value: string; label?: string; style?: StyleDto }; // value: literal o '=expresión'
```

## Tablix

```ts
type TablixDto = ItemBaseDto & {
  kind: 'tablix';
  body: { columns: Length[]; rows: { height: Length; cells: TablixCellDto[] }[] };
  rowHierarchy: TablixMemberDto[];
  columnHierarchy: TablixMemberDto[];
  headers?: TablixHeadersDto; // cabeceras de grupo (TablixHeader) por bandas + esquina
  filters?: { expression: string; operator: TablixFilterOperator; values: string[] }[];
  keepTogether?: boolean;
  repeatColumnHeaders?: boolean;
  repeatRowHeaders?: boolean;
  noRowsMessage?: string;
};

type TablixCellDto = { colSpan?: number; rowSpan?: number; content: ItemDto | null };

type TablixMemberDto = {
  path: number[];
  name?: string; // Group/@Name
  expression?: string; // con valor = grupo dinámico; sin valor = miembro estático
  total: 'none' | 'before' | 'after';
  hidden?: boolean | string;
  sortExpressions?: { value: string; direction?: 'Ascending' | 'Descending' }[];
  pageBreaks?: ('Start' | 'End' | 'Between')[];
  resetPageNumber?: boolean;
  pageName?: string;
  toggleItem?: string;
  repeatOnNewPage?: boolean;
  keepWithGroup?: 'None' | 'Before' | 'After';
  keepTogether?: boolean;
  children: TablixMemberDto[];
};

type TablixHeadersDto = {
  offset: { top: Length; left: Length };
  columns: TablixHeaderBandDto[];
  rows: TablixHeaderBandDto[];
  corner: (ItemDto | null)[][];
};
type TablixHeaderBandDto = {
  size: Length;
  cells: (ItemDto | null)[];
  members?: { path: number[]; start: number; span: number }[];
};
```

## Estilo

```ts
type Length = { value: number; unit: 'cm' | 'mm' | 'in' | 'pt' };

type StyleDto = {
  // el mismo bag en item, párrafo y run; el backend solo emite lo que aplica a cada nivel
  fontFamily?: string;
  fontSize?: Length;
  fontWeight?: 'Normal' | 'Bold';
  fontStyle?: 'Normal' | 'Italic';
  textDecoration?: 'None' | 'Underline' | 'LineThrough' | 'Overline';
  color?: string;
  backgroundColor?: string;
  textAlign?: 'Left' | 'Center' | 'Right' | 'Justify';
  verticalAlign?: 'Top' | 'Middle' | 'Bottom';
  writingMode?: 'Default' | 'Horizontal' | 'Vertical' | 'Rotate270';
  padding?: { top?: Length; left?: Length; bottom?: Length; right?: Length };
  border?: {
    top?: BorderSideDto;
    left?: BorderSideDto;
    bottom?: BorderSideDto;
    right?: BorderSideDto;
  };
  format?: string;
  listStyle?: 'None' | 'Bulleted' | 'Numbered';
};
type BorderSideDto = {
  style: 'None' | 'Solid' | 'Dashed' | 'Dotted' | 'Double';
  color?: string;
  width?: Length;
};
```

`StylePatch` (en los comandos) tiene la misma forma, con `null` para quitar un valor.

## Normalización al proyectar

| En el XML                                       | En la proyección                                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `"18.738cm"`                                    | `{ value: 18.738, unit: 'cm' }`                                                              |
| `<Border>` genérico + `<TopBorder>`… por lado   | `border` **resuelto por lado** (el front no calcula herencia)                                |
| `<Hidden>true</Hidden>` o una expresión         | `boolean` o `string`                                                                         |
| Estilos en tres niveles (item, párrafo, run)    | el mismo `StyleDto` en los tres                                                              |
| Report item desconocido dentro de `ReportItems` | `UnknownItemDto` con su geometría                                                            |
| Página o márgenes que faltan                    | valores por defecto: A4 (21 × 29,7 cm), márgenes de 2,5 cm arriba/abajo y 1,9 cm a los lados |

## Lo que no viaja

Comentarios XML, orden de atributos, whitespace, `rd:DefaultName`, el árbol XML crudo y los nodos no visuales. Todo eso se queda en el árbol del backend y se escribe tal cual al guardar.

# Calidad y pruebas

| Dónde                            | Qué                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/back/test/golden`          | round-trip byte a byte del corpus real                                                    |
| `apps/back/test/domain`          | comandos, índice y lint (`domain/lint`)                                                   |
| `apps/back/test/…`               | aplicación, infraestructura, presentación, proyección, esquema, MCP, seguridad            |
| `apps/front/src/**/*.spec.ts(x)` | funciones de `lib/`, hooks y componentes                                                  |
| `apps/back/e2e`                  | Playwright contra Electron: lienzo, tablix, pestañas, ciclo de vida de ficheros, formato… |
| `stryker/`                       | mutation testing de back, front e i18n (`pnpm test:mutation`)                             |

En dev y en el build `--mode e2e`, el renderer expone ganchos para scripts (`__rdlcSelection`, `__rdlcCell`, `__rdlcMenuHit`, `__rdlcResizeHandle`, `__rdlcStage`, `__rdlcProjection`); ver el README (modo QA).

# Puntos débiles conocidos

Están descritos, con su plan, en [docs/refactor/0001-plan-de-cambios-2026-11-28.md](./docs/refactor/0001-plan-de-cambios-2026-11-28.md):

- `useItemEditing.ts` (≈1.360 líneas) y `useWorkspace.ts` (≈1.090) concentran casi toda la lógica del front, y `CanvasAreaProps` tiene unas 60 props.
- `applied.values` viaja como `Record<string, unknown>` y el front lo convierte con un cast.
- El journal de undo se borra a mano (`commands.drop`) en cada sitio que cierra una sesión.
- Añadir un tipo de report item nuevo toca muchos `switch` repartidos, sin un registro central.
