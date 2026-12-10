export const ITEM_DRAG_TYPE = 'application/x-rdlc-item';

export interface DropInfo {
  clientX: number;
  clientY: number;
  grabCm: { x: number; y: number };
}
