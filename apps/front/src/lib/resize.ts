import type { Length } from '@rdlc-designer/contracts';

export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type ResizeHandle = (typeof RESIZE_HANDLES)[number];

export const MIN_SIZE_CM = 0.05;

function toCm(length: Length): number {
  switch (length.unit) {
    case 'cm':
      return length.value;
    case 'mm':
      return length.value / 10;
    case 'in':
      return length.value * 2.54;
    case 'pt':
      return (length.value * 2.54) / 72;
  }
}

export interface BoxCm {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ResizeInput {
  handle: ResizeHandle;
  start: BoxCm;
  dxCm: number;
  dyCm: number;
  bounds?: { width: number; height: number };
  snap: boolean;
  snapCm: number;
}

export function computeResize(input: ResizeInput): BoxCm {
  const { handle, start } = input;
  const movesWest = handle.includes('w');
  const movesEast = handle.includes('e');
  const movesNorth = handle.startsWith('n');
  const movesSouth = handle.startsWith('s');

  let { top, left, width, height } = start;

  if (movesEast) width = start.width + input.dxCm;
  if (movesWest) {
    width = start.width - input.dxCm;
    left = start.left + input.dxCm;
  }
  if (movesSouth) height = start.height + input.dyCm;
  if (movesNorth) {
    height = start.height - input.dyCm;
    top = start.top + input.dyCm;
  }

  if (width < MIN_SIZE_CM) {
    if (movesWest) left = start.left + start.width - MIN_SIZE_CM;
    width = MIN_SIZE_CM;
  }
  if (height < MIN_SIZE_CM) {
    if (movesNorth) top = start.top + start.height - MIN_SIZE_CM;
    height = MIN_SIZE_CM;
  }

  if (input.snap) {
    width = snapValue(width, input.snapCm);
    height = snapValue(height, input.snapCm);
    if (movesWest) left = snapValue(left, input.snapCm);
    if (movesNorth) top = snapValue(top, input.snapCm);
  }

  const bounds = input.bounds;
  const movesHorizontal = movesEast || movesWest;
  const movesVertical = movesSouth || movesNorth;
  if (bounds) {
    if (movesHorizontal) {
      const overflowRight = left + width - bounds.width;
      if (overflowRight > 0) {
        if (movesWest) left = Math.max(0, left - overflowRight);
        width = Math.max(MIN_SIZE_CM, Math.min(width, bounds.width - left));
      }
      if (left < 0) {
        if (movesWest) width = Math.max(MIN_SIZE_CM, width + left);
        left = 0;
      }
    }
    if (movesVertical) {
      const overflowBottom = top + height - bounds.height;
      if (overflowBottom > 0) {
        if (movesNorth) top = Math.max(0, top - overflowBottom);
        height = Math.max(MIN_SIZE_CM, Math.min(height, bounds.height - top));
      }
      if (top < 0) {
        if (movesNorth) height = Math.max(MIN_SIZE_CM, height + top);
        top = 0;
      }
    }
  } else {
    if (movesHorizontal && left < 0) {
      if (movesWest) width = Math.max(MIN_SIZE_CM, width + left);
      left = 0;
    }
    if (movesVertical && top < 0) {
      if (movesNorth) height = Math.max(MIN_SIZE_CM, height + top);
      top = 0;
    }
  }

  return {
    top: round4(top),
    left: round4(left),
    width: round4(width),
    height: round4(height),
  };
}

export function resizeBoundary(
  current: Length,
  deltaCm: number,
  snapCm: number | null = 0.1,
): Length {
  let cm = toCm(current) + deltaCm;
  if (snapCm !== null && snapCm > 0) cm = Math.round(cm / snapCm) * snapCm;
  cm = Math.max(cm, MIN_SIZE_CM);

  return resizeBoundaryTo(current, cm);
}

export function resizeBoundaryTo(current: Length, cm: number): Length {
  const value = fromCm(Math.max(cm, MIN_SIZE_CM), current.unit);
  return { value: Math.round(value * 10000) / 10000, unit: current.unit };
}

function fromCm(cm: number, unit: Length['unit']): number {
  switch (unit) {
    case 'cm':
      return cm;
    case 'mm':
      return cm * 10;
    case 'in':
      return cm / 2.54;
    case 'pt':
      return (cm / 2.54) * 72;
  }
}

function snapValue(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
