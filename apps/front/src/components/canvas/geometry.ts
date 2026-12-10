import type { Length } from '@rdlc-designer/contracts';

export const PX_PER_CM = 96 / 2.54;
export const SNAP_CM = 0.1;
export const RULER_PX = 20;
export const CANVAS_PADDING_PX = 24;

export function toPx(length: Length): number {
  switch (length.unit) {
    case 'cm':
      return length.value * PX_PER_CM;
    case 'mm':
      return (length.value / 10) * PX_PER_CM;
    case 'in':
      return length.value * 96;
    case 'pt':
      return length.value * (96 / 72);
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
