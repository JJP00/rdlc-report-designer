export const HIDDEN_ITEM_OPACITY = 0.4;

export function itemOpacity(hidden?: boolean | string): number {
  return hidden === true ? HIDDEN_ITEM_OPACITY : 1;
}

export type VisibilityMode = 'visible' | 'hidden' | 'expression';

export function visibilityMode(hidden?: boolean | string): VisibilityMode {
  if (hidden === true) return 'hidden';
  if (typeof hidden === 'string') return 'expression';
  return 'visible';
}
