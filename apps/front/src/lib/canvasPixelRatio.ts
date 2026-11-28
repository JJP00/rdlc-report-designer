import Konva from 'konva';

export const MAX_CANVAS_PIXEL_RATIO = 1.5;

export function cappedPixelRatio(devicePixelRatio: number): number {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return 1;
  return Math.min(devicePixelRatio, MAX_CANVAS_PIXEL_RATIO);
}

export function limitKonvaPixelRatio(): void {
  Konva.pixelRatio = cappedPixelRatio(window.devicePixelRatio);
}
