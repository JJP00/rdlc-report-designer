import type {
  BatchableCommand,
  Length,
  NewItemSpec,
  PageMarginsDto,
  ProjectionDto,
  ScopeRef,
} from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { useRef, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { Stage, Layer, Rect } from 'react-konva';
import type { Translator } from '@rdlc-designer/i18n';
import { useT } from '@rdlc-designer/i18n/react';
import type { DropInfo } from '@/lib/dragTypes';
import type { CanvasHit } from '@/lib/hit';
import { type SelectedCell } from '@/lib/tablix';
import { PageResizePreview, PageResizeZones, type PageRegion } from './PageResizeLayer';
import { Paper } from './Paper';
import { CanvasRulers } from './CanvasRulers';
import { ExtraSelectionFrames } from './ExtraSelectionFrames';
import { SelectionFrame } from './SelectionFrame';
import { TextEditContext } from './textEditContext';
import { useCanvasA11y } from './useCanvasA11y';
import { useCanvasPointerHandlers } from './useCanvasPointerHandlers';
import { useCanvasViewport } from './useCanvasViewport';
import { useMarqueeSelection } from './useMarqueeSelection';
import { useMoveEnd } from './useMoveEnd';
import { usePageResize } from './usePageResize';
import { useRevealItem } from './useRevealItem';
import { useSelectionFrame } from './useSelectionFrame';
import { useSelectionMeasure } from './useSelectionMeasure';
import { useStableCallback } from './useStableCallback';
import { useWheelZoom } from './useWheelZoom';
import { RULER_PX } from './geometry';

export interface CanvasPreviewProps {
  projection: ProjectionDto;
  zoom: number;
  selectedId?: string | null;
  /** Items adicionales de la multiselección (U3): se dibujan con marco discontinuo. */
  extraSelectedIds?: string[];
  onSelect?: (id: string | null, additive?: boolean) => void;
  /**
   * Marco de selección (arrastrar en vacío): ids de los items que intersectan
   * la caja. El padre los adopta como multiselección.
   */
  onSelectMany?: (ids: string[]) => void;
  /** Se llama al soltar un drag con la posición ya normalizada (cm). */
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void;
  /** Mueve varios items a la vez (multiselección arrastrada): un solo paso de undo. */
  onMoveMany?: (moves: { id: string; top: Length; left: Length }[]) => void;
  /** El drag terminó sobre otro contenedor: reparentar (`moveItem`). */
  onMoveItemToScope?: (
    id: string,
    scope: ScopeRef,
    index: number,
    top: Length,
    left: Length,
  ) => void;
  /** Se llama al soltar un tirador con la caja normalizada (cm). */
  onResizeItem?: (
    id: string,
    box: { top: Length; left: Length; width: Length; height: Length },
  ) => void;
  /**
   * Multiselección: los tiradores del bloque envían la escala de todos los
   * miembros en un `batch` (un solo paso de undo).
   */
  onResizeMany?: (commands: BatchableCommand[]) => void;
  /** Redimensionar una columna/fila de la rejilla (separadores internos). */
  onResizeColumn?: (id: string, column: number, width: Length) => void;
  onResizeRow?: (id: string, row: number, height: Length) => void;
  /** U10: alto de una banda de página al arrastrar su borde (cm). */
  onResizeRegion?: (region: PageRegion, cm: number) => void;
  /** U10: ancho de la sección del informe (`ReportSection > Width`, cm). */
  onResizeSectionWidth?: (cm: number) => void;
  /** U10: márgenes al arrastrar los marcadores de la regla. */
  onSetPageMargins?: (margins: PageMarginsDto) => void;
  /** Celda de Tablix seleccionada (F2 parte 3). */
  selectedCell?: SelectedCell | null;
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  /** Zoom con Ctrl/Cmd + rueda. */
  onZoomChange?: (zoom: number) => void;
  /**
   * Publica el zoom de «ajustar al ancho» calculado del hueco real del lienzo.
   * El padre lo guarda en un ref: no re-renderiza en cada resize.
   */
  onFitZoomChange?: (zoom: number) => void;
  /**
   * Click derecho sobre el lienzo: el item/contenedor bajo el cursor; `null`
   * si el punto cae fuera del papel o de las bandas (el menú muestra entonces
   * las acciones de la selección, sin Insertar/Pegar).
   */
  onContextMenuHit?: (hit: CanvasHit | null) => void;
  /** Un item de la toolbox soltado en el lienzo. */
  onDropItem?: (kind: NewItemSpec['kind'], hit: CanvasHit) => void;
  /** Abre el editor de texto de un textbox (doble clic, Enter, F2). */
  onEditText?: (id: string) => void;
  /** Petición de llevar un elemento a la vista (paleta Ctrl+K). */
  reveal?: { id: string; nonce: number } | null;
  /** Stage real del lienzo (benchmark/QA): permite mover nodos sin re-render. */
  stageRef?: RefObject<Konva.Stage | null>;
}

/**
 * Lienzo del diseñador. El escenario es el **papel** (A4 u otro): dentro se
 * dibujan el área imprimible (márgenes) y las bandas Encabezado/Cuerpo/Pie con
 * su tamaño real; el pie va pegado al margen inferior, como en el render.
 * Los items de cada banda (y los anidados) se seleccionan y arrastran.
 */
export function CanvasPreview({
  projection,
  zoom,
  selectedId,
  extraSelectedIds = [],
  onSelect,
  onSelectMany,
  onMoveTo,
  onMoveItemToScope,
  onResizeItem,
  onResizeMany,
  onResizeColumn,
  onResizeRow,
  onResizeRegion,
  onResizeSectionWidth,
  onSetPageMargins,
  selectedCell,
  onSelectCell,
  onZoomChange,
  onFitZoomChange,
  onContextMenuHit,
  onDropItem,
  onMoveMany,
  onEditText,
  reveal,
  stageRef: stageRefProp,
}: CanvasPreviewProps): ReactNode {
  const t = useT();
  const localStageRef = useRef<Konva.Stage | null>(null);
  const stageRef = stageRefProp ?? localStageRef;
  const scrollRef = useRef<HTMLDivElement | null>(null);

  /* ----------------------- marco de selección (U3) ------------------------ */
  const {
    marqueeRef,
    handlers: marqueeHandlers,
    suppressClickRef,
  } = useMarqueeSelection({ stageRef, projection, onSelectMany });

  // El marco se mide del nodo real (con anidados y celdas) y publica el QA.
  const selectionRect = useSelectionMeasure({
    stageRef,
    selectedId,
    selectedCell,
    projection,
    zoom,
  });

  // Antes que el viewport: al confirmar el zoom, su efecto corrige el scroll y el
  // del viewport (`useVisibleRect`) mide ya la posición final, sin parpadeo.
  const { paperRef, sheetRef, preview, handleWheel } = useWheelZoom({
    zoom,
    onZoomChange,
    scrollRef,
  });

  const { layout, visibleBands, cull, stageWindow } = useCanvasViewport({
    projection,
    zoom,
    scrollRef,
    stageRef,
    onFitZoomChange,
  });

  const { frameId, selectedFrame, frameProps } = useSelectionFrame({
    stageRef,
    projection,
    zoom,
    layout,
    rect: selectionRect,
    selectedId,
    selectedCell,
    extraSelectedIds,
    onResizeColumn,
    onResizeRow,
    onResizeItem,
    onResizeMany,
    onSelectCell,
  });

  /** Tamaño del papel en px de pantalla (el stage solo cubre la ventana). */
  const paperWidth = layout.sheetWidth * zoom;
  const paperHeight = layout.sheetHeight * zoom;

  /* --------------------- redimensionado de página (U10) ------------------- */

  const { pageResizeRef, rulerMarks, sectionMinCm, bandMinCm } = usePageResize({
    projection,
    onSetPageMargins,
  });

  /** Lo común a las zonas de página (bajo el papel) y sus asas (encima). */
  const pageZoneProps: Omit<ComponentProps<typeof PageResizeZones>, 'variant'> = {
    layout,
    zoom,
    onResizeRegion,
    onResizeSectionWidth,
    sectionMinCm,
    bandMinCm,
    onPreview: (orientation, position, label) =>
      pageResizeRef.current?.showPreview(orientation, position, label),
    onPreviewEnd: () => pageResizeRef.current?.hidePreview(),
    onHint: (orientation, position, label, along) =>
      pageResizeRef.current?.showHint(orientation, position, label, along),
    onHintEnd: () => pageResizeRef.current?.hideHint(),
  };

  /** Los marcos de los demás seleccionados se redibujan cuando cambia la lista. */
  const extraKey = extraSelectedIds.join('|');

  const handleMoveEnd = useMoveEnd({
    stageRef,
    projection,
    zoom,
    layout,
    selectedId,
    extraSelectedIds,
    onMoveTo,
    onMoveMany,
    onMoveItemToScope,
  });

  // Handlers estables hacia los `ItemView` (memo): ver `useStableCallback`.
  const stableSelect = useStableCallback(onSelect);
  const stableMoveEnd = useStableCallback(handleMoveEnd);
  const stableResizeColumn = useStableCallback(onResizeColumn);
  const stableResizeRow = useStableCallback(onResizeRow);
  const stableSelectCell = useStableCallback(onSelectCell);
  const stableEditText = useStableCallback(onEditText);

  const revealItem = useRevealItem({ scrollRef, bands: visibleBands, reveal, zoom });
  const { itemCount, descriptionId, liveMessage, handleKeyDown, handleFocus } = useCanvasA11y({
    projection,
    selectedId,
    onSelect,
    onEditText,
    revealItem,
  });

  const pointerHandlers = useCanvasPointerHandlers({
    stageRef,
    projection,
    zoom,
    layout,
    frameId,
    selectionRect,
    selectedFrame,
    onContextMenuHit,
    onDropItem,
  });

  return (
    <TextEditContext.Provider value={stableEditText ?? null}>
      <div
        ref={scrollRef}
        id="lienzo"
        // `justify-center-safe`: centrado mientras cabe; con zoom alto el papel
        // empieza en el borde (con `center` lo que sobraba por la izquierda
        // quedaba fuera del scroll, y con él el 0 de la regla).
        className="canvas-dots flex min-h-0 flex-1 items-start justify-center-safe overflow-auto p-6"
        tabIndex={0}
        role="group"
        aria-label={pageLabel(itemCount, t)}
        aria-describedby={descriptionId}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        {...pointerHandlers}
      >
        <span id={descriptionId} className="sr-only">
          {t('canvas.a11y.keyboardHelp')}
        </span>
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {liveMessage}
        </div>
        <div
          ref={paperRef}
          className="relative"
          style={{ width: RULER_PX + paperWidth, height: RULER_PX + paperHeight }}
        >
          <CanvasRulers
            projection={projection}
            zoom={zoom}
            widthPx={paperWidth}
            heightPx={paperHeight}
            rulerMarks={rulerMarks}
            preview={preview}
            viewportRef={scrollRef}
          />

          {/* Cámara (T4): el stage ocupa solo la ventana visible del papel y
              desplaza el contenido a su origen (`x`/`y`). El canvas, así, mide
              el hueco y no `papel × zoom`. Es lo único que escala el gesto de
              la rueda (las reglas se redibujan con el zoom provisional). */}
          <div
            ref={sheetRef}
            className="absolute"
            style={{
              left: RULER_PX + stageWindow.x * zoom,
              top: RULER_PX + stageWindow.y * zoom,
            }}
          >
            <Stage
              ref={stageRef}
              width={stageWindow.width * zoom}
              height={stageWindow.height * zoom}
              x={-stageWindow.x * zoom}
              y={-stageWindow.y * zoom}
              scaleX={zoom}
              scaleY={zoom}
              style={{ background: '#dcdce2' }}
              onMouseDown={marqueeHandlers.onMouseDown}
              onMouseMove={marqueeHandlers.onMouseMove}
              onMouseUp={marqueeHandlers.onMouseUp}
              onClick={(event) => {
                // Tras un marco, el click sintético no debe limpiar la selección.
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                // Click en vacío = deseleccionar (los items cortan la propagación).
                if (event.target === event.target.getStage()) onSelect?.(null);
              }}
              onWheel={handleWheel}
            >
              {/* Dos capas (cada `Layer` es un canvas del tamaño de la ventana):
                  contenido (zonas de página **bajo** el papel, para que el
                  contenido gane el clic, y el papel) y superposiciones. Las
                  superposiciones se redibujan sin tocar el contenido. */}
              <Layer>
                <PageResizeZones {...pageZoneProps} />

                <Paper
                  layout={layout}
                  selectedId={selectedId}
                  onSelect={stableSelect}
                  onMoveTo={stableMoveEnd}
                  onResizeColumn={stableResizeColumn}
                  onResizeRow={stableResizeRow}
                  selectedCell={selectedCell}
                  onSelectCell={stableSelectCell}
                  draggable={onMoveTo !== undefined}
                  cull={cull}
                />
              </Layer>

              <Layer>
                {/* Asas de los bordes de página: encima del contenido (van en el
                    margen, donde no hay items) y debajo del marco de selección,
                    cuyos tiradores ganan si coinciden. */}
                <PageResizeZones variant="grips" {...pageZoneProps} />
                <SelectionFrame {...frameProps} />
                <ExtraSelectionFrames stageRef={stageRef} ids={extraKey} revision={projection} />
                {/* Previsualización de página por encima del contenido. */}
                <PageResizePreview ref={pageResizeRef} layout={layout} zoom={zoom} />
                {/* Marco de selección (arrastrar en vacío). */}
                <Rect
                  ref={marqueeRef}
                  name="marquee-rect"
                  visible={false}
                  listening={false}
                  stroke="#2563eb"
                  fill="rgba(37,99,235,0.08)"
                  strokeWidth={1}
                  dash={[4, 3]}
                  strokeScaleEnabled={false}
                />
              </Layer>
            </Stage>
          </div>
        </div>
      </div>
    </TextEditContext.Provider>
  );
}

/* ------------------------------- helpers -------------------------------- */

/**
 * Etiqueta accesible del grupo: «Página del informe, 3 elementos» (plural ICU).
 * Helper puro: el traductor entra por parámetro, como en `canvasA11y`.
 */
function pageLabel(count: number, t: Translator['t']): string {
  return t('canvas.a11y.pageLabel', { count });
}
