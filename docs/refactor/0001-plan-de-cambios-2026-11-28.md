# Plan de cambios de arquitectura — 2026-11-28

**Estado:** fases 1 y 4 hechas (2026-12-10); el resto, sin empezar.
**Origen:** revisión del código del 2026-11-28. La arquitectura actual está en [RDLC Report Designer - arquitectura.md](../../RDLC%20Report%20Designer%20-%20arquitectura.md).

## Objetivo

Que añadir funcionalidades cueste menos, **sin cambiar el comportamiento**. El backend ya es fácil de extender: cada comando es una función pequeña y el undo es genérico. El coste está en el front (dos hooks enormes y props pasadas a mano por cuatro niveles) y en el backend, que lee la estructura del RDL en dos sitios distintos.

## Lo que no se toca

Cada fase se entrega con todo esto intacto:

- **Round-trip byte a byte** y undo byte a byte: golden tests de `apps/back/test/golden` en verde.
- **Comportamiento visible**: `pnpm test` y `pnpm e2e` en verde, sin cambiar los tests salvo para moverlos de sitio.
- **Rendimiento del lienzo**: `pnpm --filter @rdlc-designer/back bench` sigue en ≈60 fps p50 con 972 textboxes (hoy 59,5–59,9).
- **Contrato público**: comandos y herramientas MCP sin cambios incompatibles. Las fases que tocan `packages/contracts` solo estrechan tipos.
- La guarda `sameRect` de `apps/front/src/components/canvas/useSelectionMeasure.ts` y su comentario (BUG-47) se quedan como están, aunque se mueva código a su alrededor.

## Resumen

| Fase | Qué                                                        | Por qué                                             | Esfuerzo | Riesgo | Depende de |
| ---- | ---------------------------------------------------------- | --------------------------------------------------- | -------- | ------ | ---------- |
| 1    | Red de seguridad: snapshots de la proyección del corpus    | Las fases 4 y 5 cambian cómo se lee el XML          | S        | Bajo   | —          |
| 2    | Dividir `useItemEditing` por áreas                         | 1.362 líneas y ≈75 funciones en un hook             | M        | Bajo   | —          |
| 3    | Contexto de React en vez de pasar props por cuatro niveles | `CanvasAreaProps` tiene ≈60 props                   | M        | Medio  | 2          |
| 4    | Una sola lectura de la estructura RDL en el backend        | Tablix, estilos y medidas se leen dos veces         | L        | Medio  | 1          |
| 5    | Tipar `applied` en el contrato                             | Hoy es `Record<string, unknown>` + cast en el front | S        | Bajo   | —          |
| 6    | Journal de undo dentro de la sesión                        | Hay que acordarse de llamar a `drop()` en 4 sitios  | S        | Bajo   | —          |
| 7    | Registro de tipos de report item                           | Un tipo nuevo toca ≈8 `switch` repartidos           | M        | Bajo   | 3, 4       |
| 8    | Índice incremental (solo si se mide un problema)           | El índice se reconstruye entero tras cada comando   | M        | Medio  | 4          |
| —    | Arreglos pequeños                                          | Descripciones y código que no se usa                | XS       | Bajo   | —          |

Orden recomendado: **1 → 2 → 3**, con **5** y **6** cuando haya un hueco (son independientes), después **4**. **7** cuando toque añadir el primer tipo de item nuevo y **8** solo si las medidas lo piden.

---

## Fase 1 — Red de seguridad para la proyección

**Hecha el 2026-12-10.**

**Problema.** `apps/back/test/projection` prueba casos sueltos (celdas, cabeceras, visibilidad…), pero no hay una foto de la proyección completa de los informes reales. Además, la salida de la proyección no se valida con zod en ningún sitio (`SessionService.project` hace un cast a `ProjectionDto`).

**Cambio.**

1. Un test nuevo, `apps/back/test/projection/corpus.snapshot.spec.ts`, que proyecte cada fichero de `fixtures/corpus` y lo compare con `toMatchFileSnapshot` (un `.json` por informe).
2. En el mismo test, `projectionSchema.parse(proyeccion)`: si la proyección no cumple su propio contrato, falla.
3. Una prueba de `parseLength` y de la lectura de medidas de la proyección con `.5cm`, `2pc`, `-1in` y valores sin unidad (ver fase 4).

**Hecho cuando** los 10 informes del corpus tengan su snapshot, el test valide el esquema y esté en CI.

---

## Fase 2 — Dividir `useItemEditing` por áreas

**Problema.** `apps/front/src/hooks/useItemEditing.ts` tiene 1.362 líneas y devuelve unas 75 funciones. Muchas son envoltorios iguales:

```ts
const addRow = useCallback(
  (id: string, row: number, where?: 'above' | 'below'): void => {
    void sendCommand({ cmd: 'addRow', id, row, where });
  },
  [sendCommand],
);
```

Cada acción nueva obliga a tocar tres sitios del mismo fichero (la interfaz `ItemEditing`, la implementación y el objeto devuelto) y a leer más de mil líneas para encontrarlos.

**Cambio.** Partirlo en hooks por área, todos en `apps/front/src/hooks/editing/`:

| Hook                  | Contiene                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useSelection`        | `selectedId(s)`, `selectedItems`, `selectedItem`, `movableIds`, `selectedCell`, `selectCell`, `toggleItemSelection`, `selectParent`, `selectAndReveal`, `reveal`, `menuHit` / `showContextMenu` |
| `useGeometryEditing`  | `nudge` / `flushNudge`, `moveTo`, `moveMany`, `moveItemToScope`, `setItemLocation`, `setItemSize`, `resizeItem`, `resizeMany`, `zOrder`, `previewItems`                                         |
| `useItemProperties`   | `setItemStyle`, `setItemOptions`, `setItemPageBreak`, `setItemName`, `setVisibility`, `setImageOptions`, `batchEdit`                                                                            |
| `useTextEditing`      | `setRunText`, `setRunLabel`, `setParagraphs`                                                                                                                                                    |
| `useTablixEditing`    | filas, columnas, combinar, grupos, `applyGroupProperties`, `setMemberVisibility`, `setTablixFilters`, `pasteCells`                                                                              |
| `usePageEditing`      | `setPageSize`, `setPageMargins`, `setRegionHeight`, `setSectionWidth`, `setHeaderFooterOptions`, `setRegionPresent`, `setReportCode`                                                            |
| `useClipboardEditing` | `insertItem`, `insertAt`, `duplicateSelected`, `deleteSelected`, `copySelected`, `cutSelected`, `pasteAt`, `hasClipboard`                                                                       |

Pasos:

1. Mover la selección a `useSelection`. El resto de hooks la reciben como argumento: casi todas las acciones dependen de `selectedItem`.
2. Mover el resto, un área cada vez, con su parte de la interfaz `ItemEditing`.
3. `useItemEditing` queda **solo como fachada**: llama a los siete hooks y devuelve el mismo `ItemEditing`. Así no cambia ningún componente en esta fase y los tests de hoy siguen valiendo.
4. Las acciones que solo envían un comando sin parche optimista dejan de necesitar envoltorio: se expone un `send(command)` tipado y en la fase 3 los componentes lo llaman directamente. Una acción nueva de ese tipo pasa de tres cambios en el hook a ninguno.

**Hecho cuando** ningún fichero de `hooks/` pase de ≈400 líneas, `useItemEditing.ts` solo componga y estén en verde unit y E2E.

**Riesgos.** Las dependencias de los `useCallback` (el lint de `react-hooks/exhaustive-deps` ya avisa). El parche optimista y el envío deben seguir en el mismo orden.

---

## Fase 3 — Contexto en vez de props por cuatro niveles

**Problema.** `ItemEditing` y `WorkspaceCore` se pasan a mano: App → ReportTab → CanvasColumn → CanvasArea. `CanvasAreaProps` (`apps/front/src/components/CanvasArea.tsx:51-111`) tiene unas 60 props, casi todas callbacks. Una acción de lienzo nueva toca cuatro listas de props.

**Cambio.**

1. `ReportBody` (que ya se monta con `key={sessionId}`) provee dos contextos separados por frecuencia de cambio:
   - `EditorActionsContext`: las acciones y `send`. Valor estable (con `useMemo` sobre callbacks estables; el lienzo ya tiene `canvas/useStableCallback.ts`).
   - `SelectionContext`: la selección, que cambia a menudo.
2. Migrar primero `CanvasArea`: los callbacks salen de `useEditorActions()`; los datos (`projection`, `zoom`, la selección) se quedan como props o salen de `useSelection()`.
3. Después `InspectorColumn` / `PropertiesPanel`, `LeftPanels`, `usePaletteActions` y `useEditorKeys`.
4. `ItemView` **no** lee contextos: sigue recibiendo props y conserva su `memo` con comparador propio (`sameItemViewProps`). Si leyera la selección del contexto, se volvería a pintar cada item en cada cambio de selección.

**Hecho cuando** `CanvasAreaProps` tenga como mucho ≈10 props, `ReportTab` y `CanvasColumn` no reenvíen acciones, el benchmark siga igual (medir antes y después) y unit y E2E estén en verde.

**Riesgos.** Más renders en el lienzo si el valor del contexto no es estable. Se detecta con el benchmark y con React DevTools.

---

## Fase 4 — Una sola lectura de la estructura RDL

**Hecha el 2026-12-10.** El adaptador sigue en `infrastructure/rdlc`; moverlo a `application/` queda como paso opcional.

**Problema.** `TrueFormatProjectionAdapter.ts` (942 líneas) lee el XML crudo (`XmlElement`) y exige un `TrueFormatDocument`. Los comandos leen lo mismo a través de `RdlcNode`. El resultado es lógica duplicada que puede divergir:

| Qué               | Lectura de los comandos                                             | Lectura de la proyección                                   |
| ----------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Spans de celdas   | `tablixParts.ts` (`cellSpan`, `positionedCells`, `rowSpanCoverage`) | `tablix()` / `tablixCell()` (`ColSpan` / `RowSpan` a mano) |
| Árbol de miembros | `tablixParts.ts` (`memberAt`, `leafCount`, `memberLeafRange`)       | `tablixMembers()`, `rawHeaderBands()`                      |
| Estilos           | `setStyle.ts` → `readStyle()` (para `applied`)                      | `style()` / `border()`                                     |
| Medidas           | `style/Length.ts` → `parseLength()`                                 | `maybeLength()` con su propia expresión regular            |

Los dos lectores de medidas ya no coinciden. El de la proyección acepta picas (`2pc`, que convierte a puntos) y valores con el punto delante (`.5cm`); `parseLength` devuelve `undefined` para los dos. Un item así se pinta en su sitio, pero un comando que lea su geometría no la ve. Lo mismo puede pasar con el estilo: el valor que el front recibe en `applied` tras un `setStyle` sale de `readStyle`, no del mismo código que la proyección.

**Cambio.**

1. Requisito: la fase 1 hecha (snapshots del corpus).
2. Unificar las medidas: un solo `parseLength` en `domain/document/style/Length.ts` que acepte lo que hoy acepta la proyección. Tests de la fase 1 para `pc` y `.5cm`.
3. Pasar los lectores de la proyección a `RdlcNode`, empezando por página, regiones, items y estilos. El estilo usa un único lector compartido con `setStyle` (`readStyle` pasa a devolver `StyleDto`).
4. Pasar el tablix (cuerpo, jerarquías, cabeceras, esquina) a las funciones de `tablixParts.ts`. Mover esas funciones de lectura de `commands/` a `domain/document/tablix/`, porque ya no son solo de los comandos.
5. Quitar el `instanceof TrueFormatDocument` y el import de `xml-trueformat` del adaptador. Opcional: moverlo a `application/` como modelo de lectura, ya que no dependería de infraestructura.
6. Comprobar que los snapshots del corpus no cambian ni un byte.

**Hecho cuando** la proyección no importe `xml-trueformat`, cada regla de lectura (span, miembros, estilo, medida) exista una sola vez y los snapshots sean idénticos.

**Riesgos.** Rendimiento: `RdlcNode` envuelve elementos y puede crear más objetos que el XML crudo. Medir el tiempo de proyección del informe más grande del corpus antes y después, y pasar el benchmark.

---

## Fase 5 — Tipar `applied`

**Problema.** `CommandOutcome.applied` y `commandOkSchema.applied` usan `values: Record<string, unknown>`, y el front lo convierte con `entry.values as Partial<ItemDto>` (`apps/front/src/hooks/useWorkspace.ts:933`). Un nombre de campo mal escrito no lo detecta nadie.

Hoy los comandos devuelven estas claves: `top`, `left`, `width`, `height`, `zIndex`, `hidden`, `pageBreak`, `style`, los campos de imagen (`source`, `value`, `mimeType`, `sizing`) e `id` (renombrar con `setName`).

**Cambio.**

1. En `packages/contracts/src/ipc.ts`, un `appliedValuesSchema` estricto con esas claves (todas opcionales, con sus tipos de `projection.ts`).
2. `AppliedEntry.values` (`apps/back/src/domain/document/commands/CommandContext.ts`) pasa a ese tipo. Los `Record<string, unknown>` de `cloneInsert.ts`, `duplicateItem.ts` y `setImageOptions.ts` se tipan.
3. Quitar el cast del front.

**Hecho cuando** no quede ningún `Record<string, unknown>` en `applied` ni cast en `useWorkspace.ts`, y `tsc` falle con una clave inventada.

---

## Fase 6 — Journal de undo dentro de la sesión

**Problema.** `CommandService` guarda su propio `Map<sessionId, journal>`, así que quien cierra una sesión tiene que acordarse de llamar a `commands.drop()`: `IpcController.ts:266` y tres sitios de `mcp/tools.ts`. Además, por cada comando `CommandService` llama a cuatro métodos de `SessionService` (`getEditTarget`, `rebuildIndex`, `touch`, `refreshDirty`).

**Cambio.**

1. Las pilas de undo y redo pasan a la `Session` de `SessionService`. Cerrar, recargar o recibir un cambio externo las limpia en el mismo sitio donde ya se cambia el documento.
2. `ISessionService` ofrece dos operaciones en vez de cuatro: `commit(sessionId, change, { snapshotOut })` (apila, vacía el redo, reconstruye el índice y hace `touch`) y `replay(sessionId, 'undo' | 'redo')`.
3. `CommandService` se queda con la orquestación: aplicar el comando y construir el `CommandResult`.
4. Quitar `drop()` de `ICommandService` y sus cuatro llamadas.

**Hecho cuando** no exista `drop()`, `rebuildIndex` / `touch` / `refreshDirty` no sean públicos y estén en verde los tests de aplicación, MCP y E2E de pestañas.

---

## Fase 7 — Registro de tipos de report item

**Cuándo.** Con el primer tipo nuevo (`Subreport`, `Chart`…), no antes.

**Problema.** Lo que sabe la app de cada tipo de item está repartido: `itemFactory.ts`, `TrueFormatProjectionAdapter.item()`, la unión `itemSchema` de `contracts`, `ItemView.renderContent()`, `ItemPanels.tsx`, `lib/palette.ts`, `lib/insert.ts` y `mcp/outline.ts`.

**Cambio.**

- Front: un `itemKinds: Record<ItemDto['kind'], ItemKindSpec>` con cómo se pinta, su panel, su entrada en la paleta, su icono y su etiqueta en la jerarquía. Al ser un `Record`, un tipo sin entrada no compila.
- Back: un registro por etiqueta XML con la factoría (`insertItem`), el lector de la proyección (ya sobre `RdlcNode` tras la fase 4) y la línea del outline de MCP.

**Hecho cuando** añadir un tipo sea añadir una entrada en cada registro y su esquema en `contracts`.

---

## Fase 8 — Índice incremental (solo si se mide un problema)

**Problema posible.** `DocumentIndex.build` recorre todo el documento después de cada comando, también en cada drag. Undo y redo además serializan el documento entero para recalcular `dirty` (`refreshDirty`). Con los informes del corpus no se nota.

**Primero medir.** Un informe sintético grande (p. ej. con `apps/back/scripts/bench.mjs` y 5.000 textboxes): tiempo de `CommandService.execute` para `setLocation` y de `undo`. Solo si pasa de ≈16 ms (un frame):

- Actualizar el índice a partir de los elementos que tocó la transacción (el `ChangeRecorder` ya los conoce).
- Calcular `dirty` comparando la posición en la pila de undo con la del último guardado, en vez de serializar.

---

## Arreglos pequeños (independientes)

- **La descripción de `rdlc_lint` promete reglas que no existen** (`apps/back/src/mcp/tools.ts:537`): cabeceras de tablix que no se repiten y fuentes e imágenes que BC no admite. `lintDocument` solo tiene `unbalancedBracket`, `unknownField` y `reportItemMissing`. Los agentes se fían de esa descripción: o se implementan las reglas o se recorta el texto.
- **`projectionReady`** está en `IPC_EVENTS` pero no se emite: quitarlo.
- **`FastXmlAdapter`** solo lo usa `test/golden/parser-comparison.diagnostic.spec.ts`: si ya no hace falta la comparativa de la Fase 0, borrar los dos y la dependencia `fast-xml-parser`.
- **Comentarios del «porqué» (opcional).** Tras `a58d9ad` el código casi no tiene comentarios. La estructura se entiende sola, pero algunas reglas del esquema RDL o de BC no: por qué `Hidden` va antes que `ToggleItem` (`setVisibility.ts:50`) o por qué se reescribe `rd:DefaultName` al renombrar (`setName.ts:29`). Una línea en esos casos ahorra ir al historial. Decisión del autor.

---

## Cómo medimos el avance

| Medida                                                          | Hoy                                                      | Objetivo                                               |
| --------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| Líneas de `useItemEditing.ts`                                   | 1.362                                                    | composición, < 150                                     |
| Fichero más grande de `hooks/`                                  | 1.362                                                    | < 400                                                  |
| Props de `CanvasAreaProps`                                      | ≈60                                                      | ≤ 10                                                   |
| Sitios que se tocan para un comando simple sin parche optimista | 8 pasos (ver «Añadir un comando hoy» en la arquitectura) | 5: esquema, `applyX`, `case`, `RESENDS_PROJECTION`, UI |
| Lectores de la estructura RDL en el backend                     | 2                                                        | 1                                                      |
| Lectores de medidas (`Length`)                                  | 2                                                        | 1                                                      |
| Casts en `applied`                                              | 1                                                        | 0                                                      |
| Llamadas a `commands.drop()`                                    | 4                                                        | 0                                                      |

## Verificación de cada fase

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm e2e
pnpm --filter @rdlc-designer/back bench   # fases 3 y 4: antes y después
pnpm test:mutation                         # opcional, al cerrar las fases 2 y 4
```

Al cerrar cada fase, actualizar [RDLC Report Designer - arquitectura.md](../../RDLC%20Report%20Designer%20-%20arquitectura.md) (sobre todo «Puntos débiles conocidos» y «Añadir un comando hoy») y el estado de este documento.
