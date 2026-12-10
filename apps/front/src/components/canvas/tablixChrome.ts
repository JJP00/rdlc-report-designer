export const HEADER_PX = 16;

export function tablixChromeAt(
  rect: { x: number; y: number; width: number; height: number },
  offset: { x: number; y: number } | undefined,
  x: number,
  y: number,
): boolean {
  const offsetX = offset?.x ?? 0;
  const offsetY = offset?.y ?? 0;
  const inColumnStrip =
    y >= rect.y - HEADER_PX && y <= rect.y && x >= rect.x + offsetX && x <= rect.x + rect.width;
  const inRowStrip =
    x >= rect.x - HEADER_PX && x <= rect.x && y >= rect.y + offsetY && y <= rect.y + rect.height;
  const inCorner = x >= rect.x - HEADER_PX && x <= rect.x && y >= rect.y - HEADER_PX && y <= rect.y;
  return inColumnStrip || inRowStrip || inCorner;
}
