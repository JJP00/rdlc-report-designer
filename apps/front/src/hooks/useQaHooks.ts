import type { ProjectionDto } from '@rdlc-designer/contracts';
import { useEffect } from 'react';
import type { CanvasHit } from '@/lib/hit';
import { TEST_HOOKS_ENABLED } from '@/lib/testHooks';

export function useQaHooks(
  projection: ProjectionDto | null,
  menuHit: CanvasHit | null,
  selectedIds: string[],
): void {
  useEffect(() => {
    if (!TEST_HOOKS_ENABLED) return;
    (window as Window & { __rdlcProjection?: ProjectionDto | null }).__rdlcProjection = projection;
  }, [projection]);

  useEffect(() => {
    if (!TEST_HOOKS_ENABLED) return;
    (window as Window & { __rdlcMenuHit?: CanvasHit | null }).__rdlcMenuHit = menuHit;
  }, [menuHit]);

  useEffect(() => {
    if (!TEST_HOOKS_ENABLED) return;
    (window as Window & { __rdlcSelectionIds?: string[] }).__rdlcSelectionIds = selectedIds;
  }, [selectedIds]);
}
