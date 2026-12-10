export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 4;

export const ZOOM_PRESETS = [0.5, 0.75, 1.25, 1.5, 2, 3, 4] as const;

export function roundZoom(value: number): number {
  return Number(value.toFixed(3));
}

export function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}

export function fitWidthZoom(availableWidth: number, sheetWidth: number): number | null {
  if (!(availableWidth > 0) || !(sheetWidth > 0)) return null;
  return roundZoom(clampZoom(availableWidth / sheetWidth));
}
