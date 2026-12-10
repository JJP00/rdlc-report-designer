import type { RefObject } from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { VisibleRect } from './culling';
import { CANVAS_PADDING_PX, RULER_PX } from './geometry';
import { canvasWindow, sameWindow } from './window';

interface CanvasViewport {
  scrollLeft: number;
  scrollTop: number;
  width: number;
  height: number;
}

interface PaperSize {
  sheetWidth: number;
  sheetHeight: number;
}

function windowOf(measure: CanvasViewport, zoom: number, sheet: PaperSize): VisibleRect {
  return canvasWindow({
    left: (measure.scrollLeft - CANVAS_PADDING_PX - RULER_PX) / zoom,
    top: (measure.scrollTop - CANVAS_PADDING_PX - RULER_PX) / zoom,
    viewportWidth: measure.width,
    viewportHeight: measure.height,
    sheetWidth: sheet.sheetWidth,
    sheetHeight: sheet.sheetHeight,
    zoom,
  });
}

export interface UseVisibleRectOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  zoom: number;
  sheetWidth: number;
  sheetHeight: number;
}

export function useVisibleRect({
  containerRef,
  zoom,
  sheetWidth,
  sheetHeight,
}: UseVisibleRectOptions): VisibleRect | null {
  const [viewport, setViewport] = useState<CanvasViewport | null>(null);
  const publishedRef = useRef<CanvasViewport | null>(null);

  const window = useMemo(
    () => (viewport ? windowOf(viewport, zoom, { sheetWidth, sheetHeight }) : null),
    [viewport, zoom, sheetWidth, sheetHeight],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let frame = 0;
    const read = (): CanvasViewport => ({
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
      width: container.clientWidth,
      height: container.clientHeight,
    });
    const sheet = { sheetWidth, sheetHeight };
    const publish = (next: CanvasViewport): void => {
      const previous = publishedRef.current;
      if (previous && sameWindow(windowOf(previous, zoom, sheet), windowOf(next, zoom, sheet))) {
        return;
      }
      publishedRef.current = next;
      setViewport(next);
    };
    const update = (): void => {
      frame = 0;
      publish(read());
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };

    update();
    container.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      container.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [containerRef, zoom, sheetWidth, sheetHeight]);

  return window;
}
