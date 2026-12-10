import type { ProjectionDto } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { useEffect, useMemo, type RefObject } from 'react';
import { TEST_HOOKS_ENABLED } from '@/lib/testHooks';
import { fitWidthZoom } from '@/lib/zoom';
import { paperLayout, type PaperLayout } from './bands';
import { CULL_MIN_ITEMS, countProjectionItems, type VisibleRect } from './culling';
import { CANVAS_PADDING_PX, RULER_PX } from './geometry';
import { useVisibleRect } from './useVisibleRect';
import { fallbackWindow } from './window';

export function useCanvasViewport({
  projection,
  zoom,
  scrollRef,
  stageRef,
  onFitZoomChange,
}: {
  projection: ProjectionDto;
  zoom: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  stageRef: RefObject<Konva.Stage | null>;
  onFitZoomChange: ((zoom: number) => void) | undefined;
}): {
  layout: PaperLayout;
  visibleBands: PaperLayout['bands'];
  cull: VisibleRect | null;
  stageWindow: VisibleRect;
} {
  const layout = paperLayout(projection);
  const visibleBands = layout.bands.filter((band) => band.visible);

  const visibleRect = useVisibleRect({
    containerRef: scrollRef,
    zoom,
    sheetWidth: layout.sheetWidth,
    sheetHeight: layout.sheetHeight,
  });
  const itemCount = useMemo(() => countProjectionItems(projection), [projection]);
  const cull = itemCount >= CULL_MIN_ITEMS ? visibleRect : null;
  const stageWindow = useMemo<VisibleRect>(
    () =>
      visibleRect ??
      fallbackWindow({ sheetWidth: layout.sheetWidth, sheetHeight: layout.sheetHeight, zoom }),
    [visibleRect, layout.sheetWidth, layout.sheetHeight, zoom],
  );

  useEffect(() => {
    if (TEST_HOOKS_ENABLED) {
      (window as Window & { __rdlcStage?: Konva.Stage | null }).__rdlcStage = stageRef.current;
    }
  }, [visibleRect, stageRef]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !onFitZoomChange) return;
    const update = (): void => {
      const available = container.clientWidth - CANVAS_PADDING_PX * 2 - RULER_PX;
      const fit = fitWidthZoom(available, layout.sheetWidth);
      if (fit !== null) onFitZoomChange(fit);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [layout.sheetWidth, onFitZoomChange, scrollRef]);

  return { layout, visibleBands, cull, stageWindow };
}
