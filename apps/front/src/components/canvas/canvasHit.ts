import type { ScopeRef } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import type { CanvasHit, HitOptions } from '@/lib/hit';
import { hitTestItems } from '@/lib/hit';
import { findItemInList, toCm } from '@/lib/projection';
import { bandAt, type PaperLayout } from './bands';
import { clamp, PX_PER_CM, RULER_PX, toPx } from './geometry';

function scopeOfBand(key: string): ScopeRef {
  if (key === 'header') return { kind: 'pageHeader' };
  if (key === 'footer') return { kind: 'pageFooter' };
  return { kind: 'body' };
}

export function hitAtEvent(
  stage: Konva.Stage,
  zoom: number,
  layout: PaperLayout,
  event: { clientX: number; clientY: number },
  options?: HitOptions,
): CanvasHit | undefined {
  const rect = stage.container().getBoundingClientRect();
  const contentX = (event.clientX - rect.left - stage.x()) / zoom;
  const contentY = (event.clientY - rect.top - stage.y()) / zoom;
  if (
    contentX < 0 ||
    contentY < 0 ||
    contentX > layout.sheetWidth ||
    contentY > layout.sheetHeight
  ) {
    return undefined;
  }

  const band = bandAt(layout, contentX, contentY);
  if (!band) return undefined;

  const point = {
    x: clamp((contentX - band.x) / PX_PER_CM, 0, toCm(band.region.width)),
    y: clamp((contentY - band.y) / PX_PER_CM, 0, toCm(band.region.height)),
  };
  return hitTestItems(band.region.items, point, scopeOfBand(band.key), options);
}

export function scrollToItem(
  container: HTMLDivElement,
  bands: PaperLayout['bands'],
  id: string,
  zoom: number,
): void {
  for (const band of bands) {
    const item = findItemInList(band.region.items, id);
    if (!item) continue;

    const x = RULER_PX + (band.x + toPx(item.left)) * zoom;
    const y = RULER_PX + (band.y + toPx(item.top)) * zoom;
    container.scrollTo({
      left: Math.max(0, x - 120),
      top: Math.max(0, y - 120),
      behavior: 'smooth',
    });
    return;
  }
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sameScope(a: ScopeRef, b: ScopeRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'rectangle' && b.kind === 'rectangle') return a.id === b.id;
  if (a.kind === 'tablixCell' && b.kind === 'tablixCell') {
    return a.id === b.id && a.row === b.row && a.col === b.col;
  }
  return true;
}
