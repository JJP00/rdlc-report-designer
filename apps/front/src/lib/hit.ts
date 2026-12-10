import type { ItemDto, ScopeRef } from '@rdlc-designer/contracts';
import { sortByZIndex, tablixHeaderItems, toCm } from './projection';
import {
  findCellAt,
  tablixHeaderSlots,
  tablixLayout,
  type CellRef,
  type TablixCornerSlotBox,
  type TablixHeaderSlotBox,
  type TablixLayout,
} from './tablix';

export interface PointCm {
  x: number;
  y: number;
}

export interface HitOptions {
  tablixBorder?: boolean;
}

export interface CanvasHit {
  item?: ItemDto;
  scope: ScopeRef;
  index: number;
  point: PointCm;
  cells?: CellRef[];
  slot?: { width: number; height: number };
}

const TABLIX_BORDER_OUTSIDE_CM = 4 / (96 / 2.54);
const TABLIX_BORDER_INSIDE_CM = 1 / (96 / 2.54);

export function hitTestItems(
  items: ItemDto[],
  point: PointCm,
  fallback: ScopeRef,
  options?: HitOptions,
): CanvasHit {
  const ordered = sortByZIndex(items);
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const candidate = ordered[index];
    if (!candidate) continue;

    const relX = point.x - toCm(candidate.left);
    const relY = point.y - toCm(candidate.top);

    if (candidate.kind === 'tablix') {
      const layout = tablixLayout(candidate);
      const onBorder = options?.tablixBorder === true && withinTablixBorder(layout, relX, relY);
      if (!onBorder && !contains(candidate, point, layout)) continue;
      if (onBorder) return { item: candidate, scope: fallback, index: items.length, point };

      const header = tablixHeaderItems(candidate).find((entry) =>
        contains(entry, { x: relX, y: relY }),
      );
      if (header) {
        const slot = slotOfContent(candidate, header.id);
        if (slot) {
          return {
            item: header,
            scope: slotScope(candidate.id, slot),
            index: 0,
            point: { x: relX - slot.x, y: relY - slot.y },
            slot: { width: slot.width, height: slot.height },
          };
        }
        return { item: header, scope: fallback, index: items.length, point };
      }

      const empty = emptySlotAt(candidate, relX, relY);
      if (empty) {
        return {
          scope: slotScope(candidate.id, empty),
          index: 0,
          point: { x: relX - empty.x, y: relY - empty.y },
          slot: { width: empty.width, height: empty.height },
        };
      }

      const cell = findCellAt(candidate, relX, relY);
      if (!cell) return { item: candidate, scope: fallback, index: items.length, point };
      const cellRef: CellRef = { id: candidate.id, row: cell.row, col: cell.col };
      const scope: ScopeRef = {
        kind: 'tablixCell',
        id: candidate.id,
        row: cell.row,
        col: cell.col,
      };
      const local = { x: relX - cell.x, y: relY - cell.y };
      if (!cell.content) {
        return { scope, index: 0, point: local, cells: [cellRef] };
      }
      const inner = hitTestItems([cell.content], local, scope, options);
      return { ...inner, cells: [cellRef, ...(inner.cells ?? [])] };
    }

    if (!contains(candidate, point)) continue;

    if (candidate.kind !== 'rectangle') {
      return { item: candidate, scope: fallback, index: items.length, point };
    }

    const inner = hitTestItems(
      candidate.children,
      { x: relX, y: relY },
      { kind: 'rectangle', id: candidate.id },
      options,
    );
    return {
      item: inner.item ?? candidate,
      scope: inner.scope,
      index: inner.index,
      point: inner.point,
      ...(inner.cells ? { cells: inner.cells } : {}),
    };
  }

  return { scope: fallback, index: items.length, point };
}

type AnySlot = TablixHeaderSlotBox | TablixCornerSlotBox;

function slotOfContent(
  tablix: Extract<ItemDto, { kind: 'tablix' }>,
  id: string,
): AnySlot | undefined {
  const { headers, corners } = tablixHeaderSlots(tablix);
  return [...headers, ...corners].find((slot) => slot.content?.id === id);
}

function emptySlotAt(
  tablix: Extract<ItemDto, { kind: 'tablix' }>,
  x: number,
  y: number,
): AnySlot | undefined {
  const { headers, corners } = tablixHeaderSlots(tablix);
  return [...headers, ...corners].find((slot) => !slot.content && containsPoint(slot, x, y));
}

function containsPoint(slot: AnySlot, x: number, y: number): boolean {
  return x >= slot.x && x <= slot.x + slot.width && y >= slot.y && y <= slot.y + slot.height;
}

function slotScope(id: string, slot: AnySlot): ScopeRef {
  if ('path' in slot) {
    return { kind: 'tablixHeader', id, axis: slot.axis, path: slot.path };
  }
  return { kind: 'tablixCorner', id, row: slot.row, col: slot.col };
}

function contains(item: ItemDto, point: PointCm, layout?: TablixLayout): boolean {
  const left = toCm(item.left);
  const top = toCm(item.top);
  const size = layout ?? { width: toCm(item.width), height: toCm(item.height) };
  return (
    point.x >= left &&
    point.x <= left + size.width &&
    point.y >= top &&
    point.y <= top + size.height
  );
}

function withinTablixBorder(layout: TablixLayout, x: number, y: number): boolean {
  if (
    x < -TABLIX_BORDER_OUTSIDE_CM ||
    x > layout.width + TABLIX_BORDER_OUTSIDE_CM ||
    y < -TABLIX_BORDER_OUTSIDE_CM ||
    y > layout.height + TABLIX_BORDER_OUTSIDE_CM
  ) {
    return false;
  }
  return (
    x <= TABLIX_BORDER_INSIDE_CM ||
    y <= TABLIX_BORDER_INSIDE_CM ||
    x >= layout.width - TABLIX_BORDER_INSIDE_CM ||
    y >= layout.height - TABLIX_BORDER_INSIDE_CM
  );
}
