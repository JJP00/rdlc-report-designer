import type { VisibleRect } from './culling';

export const WINDOW_STEP_PX = 300;
export const WINDOW_MARGIN_PX = 300;

export interface CanvasWindowInput {
  left: number;
  top: number;
  viewportWidth: number;
  viewportHeight: number;
  sheetWidth: number;
  sheetHeight: number;
  zoom: number;
}

export function canvasWindow(input: CanvasWindowInput): VisibleRect {
  const { viewportWidth, viewportHeight, sheetWidth, sheetHeight, zoom } = input;
  const visibleWidth = Math.max(viewportWidth, 0) / zoom;
  const visibleHeight = Math.max(viewportHeight, 0) / zoom;
  const left = Math.min(Math.max(input.left, 0), Math.max(sheetWidth - visibleWidth, 0));
  const top = Math.min(Math.max(input.top, 0), Math.max(sheetHeight - visibleHeight, 0));

  const leftPx = left * zoom;
  const topPx = top * zoom;
  const widthPx = sheetWidth * zoom;
  const heightPx = sheetHeight * zoom;
  const x0 = Math.max(0, Math.floor(leftPx / WINDOW_STEP_PX) * WINDOW_STEP_PX - WINDOW_MARGIN_PX);
  const y0 = Math.max(0, Math.floor(topPx / WINDOW_STEP_PX) * WINDOW_STEP_PX - WINDOW_MARGIN_PX);
  const x1 = Math.min(
    widthPx,
    Math.ceil((leftPx + Math.max(viewportWidth, 0)) / WINDOW_STEP_PX) * WINDOW_STEP_PX +
      WINDOW_MARGIN_PX,
  );
  const y1 = Math.min(
    heightPx,
    Math.ceil((topPx + Math.max(viewportHeight, 0)) / WINDOW_STEP_PX) * WINDOW_STEP_PX +
      WINDOW_MARGIN_PX,
  );

  return {
    x: x0 / zoom,
    y: y0 / zoom,
    width: Math.max(x1 - x0, 0) / zoom,
    height: Math.max(y1 - y0, 0) / zoom,
  };
}

export function sameWindow(a: VisibleRect | null, b: VisibleRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export const WINDOW_FALLBACK_PX = { width: 1600, height: 1000 };

export function fallbackWindow(input: {
  sheetWidth: number;
  sheetHeight: number;
  zoom: number;
}): VisibleRect {
  const { sheetWidth, sheetHeight, zoom } = input;
  return {
    x: 0,
    y: 0,
    width: Math.min(sheetWidth, WINDOW_FALLBACK_PX.width / zoom),
    height: Math.min(sheetHeight, WINDOW_FALLBACK_PX.height / zoom),
  };
}
