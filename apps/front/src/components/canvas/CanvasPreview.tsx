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
  extraSelectedIds?: string[];
  onSelect?: (id: string | null, additive?: boolean) => void;
  onSelectMany?: (ids: string[]) => void;
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void;
  onMoveMany?: (moves: { id: string; top: Length; left: Length }[]) => void;
  onMoveItemToScope?: (
    id: string,
    scope: ScopeRef,
    index: number,
    top: Length,
    left: Length,
  ) => void;
  onResizeItem?: (
    id: string,
    box: { top: Length; left: Length; width: Length; height: Length },
  ) => void;
  onResizeMany?: (commands: BatchableCommand[]) => void;
  onResizeColumn?: (id: string, column: number, width: Length) => void;
  onResizeRow?: (id: string, row: number, height: Length) => void;
  onResizeRegion?: (region: PageRegion, cm: number) => void;
  onResizeSectionWidth?: (cm: number) => void;
  onSetPageMargins?: (margins: PageMarginsDto) => void;
  selectedCell?: SelectedCell | null;
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  onZoomChange?: (zoom: number) => void;
  onFitZoomChange?: (zoom: number) => void;
  onContextMenuHit?: (hit: CanvasHit | null) => void;
  onDropItem?: (kind: NewItemSpec['kind'], hit: CanvasHit) => void;
  onEditText?: (id: string) => void;
  reveal?: { id: string; nonce: number } | null;
  stageRef?: RefObject<Konva.Stage | null>;
}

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

  const {
    marqueeRef,
    handlers: marqueeHandlers,
    suppressClickRef,
  } = useMarqueeSelection({ stageRef, projection, onSelectMany });

  const selectionRect = useSelectionMeasure({
    stageRef,
    selectedId,
    selectedCell,
    projection,
    zoom,
  });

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

  const paperWidth = layout.sheetWidth * zoom;
  const paperHeight = layout.sheetHeight * zoom;

  const { pageResizeRef, rulerMarks, sectionMinCm, bandMinCm } = usePageResize({
    projection,
    onSetPageMargins,
  });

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
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                if (event.target === event.target.getStage()) onSelect?.(null);
              }}
              onWheel={handleWheel}
            >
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
                <PageResizeZones variant="grips" {...pageZoneProps} />
                <SelectionFrame {...frameProps} />
                <ExtraSelectionFrames stageRef={stageRef} ids={extraKey} revision={projection} />
                <PageResizePreview ref={pageResizeRef} layout={layout} zoom={zoom} />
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

function pageLabel(count: number, t: Translator['t']): string {
  return t('canvas.a11y.pageLabel', { count });
}
