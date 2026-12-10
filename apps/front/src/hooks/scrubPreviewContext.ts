import type { ItemDto, Length, StylePatch } from '@rdlc-designer/contracts';
import { createContext, useCallback, useContext } from 'react';
import {
  itemPreview,
  stylePreview,
  tablixTrackPreview,
  type ItemPreviewBuilder,
} from '@/lib/scrubPreview';

export type ScrubPreview = (build: ItemPreviewBuilder | null) => void;

export const ScrubPreviewContext = createContext<ScrubPreview>(() => undefined);

export function useScrubPreview(): ScrubPreview {
  return useContext(ScrubPreviewContext);
}

export function useItemPreview(id: string): (patch: Partial<ItemDto> | null) => void {
  const preview = useScrubPreview();
  return useCallback(
    (patch) => preview(patch === null ? null : itemPreview(id, patch)),
    [id, preview],
  );
}

export function useStylePreview(ids: readonly string[]): (patch: StylePatch | null) => void {
  const preview = useScrubPreview();
  const key = ids.join('\u0000');
  return useCallback(
    (patch) =>
      preview(patch === null ? null : stylePreview(key === '' ? [] : key.split('\u0000'), patch)),
    [key, preview],
  );
}

export function useTablixTrackPreview(
  tablixId: string,
): (axis: 'row' | 'column', index: number, size: Length | null) => void {
  const preview = useScrubPreview();
  return useCallback(
    (axis, index, size) =>
      preview(size === null ? null : tablixTrackPreview(tablixId, axis, index, size)),
    [tablixId, preview],
  );
}
