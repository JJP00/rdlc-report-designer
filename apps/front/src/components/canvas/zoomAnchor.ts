import { RULER_PX } from './geometry';

export interface ZoomAnchor {
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  originX: number;
  originY: number;
}

interface PaperOrigin {
  left: number;
  top: number;
}

export function zoomAnchorAt(
  paper: PaperOrigin,
  pointer: { clientX: number; clientY: number },
  zoom: number,
): ZoomAnchor {
  const originX = pointer.clientX - paper.left;
  const originY = pointer.clientY - paper.top;
  return {
    x: (originX - RULER_PX) / zoom,
    y: (originY - RULER_PX) / zoom,
    clientX: pointer.clientX,
    clientY: pointer.clientY,
    originX,
    originY,
  };
}

export function scrollDeltaToKeepAnchor(
  paper: PaperOrigin,
  anchor: ZoomAnchor,
  zoom: number,
): { dx: number; dy: number } {
  return {
    dx: paper.left + RULER_PX + anchor.x * zoom - anchor.clientX,
    dy: paper.top + RULER_PX + anchor.y * zoom - anchor.clientY,
  };
}
