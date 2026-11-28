import type { ItemDto, Length, ProjectionDto, StylePatch } from '@rdlc-designer/contracts';
import { findItem, patchItem } from './projection';
import { optimisticStylePatch } from './stylePatch';

export interface ItemPreview {
  id: string;
  patch: Partial<ItemDto>;
}

export type ItemPreviewBuilder = (projection: ProjectionDto) => ItemPreview[];

export interface ProjectionPreview {
  apply: (projection: ProjectionDto, build: ItemPreviewBuilder) => ProjectionDto;
  revert: (projection: ProjectionDto) => ProjectionDto;
}

interface Touched {
  original: unknown;
  shown: unknown;
}

export function createProjectionPreview(): ProjectionPreview {
  let session = new Map<string, Map<string, Touched>>();

  const read = (item: ItemDto, key: string): unknown =>
    (item as unknown as Record<string, unknown>)[key];

  const isStale = (projection: ProjectionDto): boolean => {
    for (const [id, keys] of session) {
      const item = findItem(projection, id);
      if (!item) continue;
      for (const [key, touched] of keys) {
        if (read(item, key) !== touched.shown) return true;
      }
    }
    return false;
  };

  return {
    apply(projection, build) {
      if (isStale(projection)) session = new Map();
      let next = projection;
      for (const { id, patch } of build(projection)) {
        const item = findItem(next, id);
        if (!item) continue;
        const keys = session.get(id) ?? new Map<string, Touched>();
        for (const key of Object.keys(patch)) {
          const shown = (patch as Record<string, unknown>)[key];
          const original = keys.has(key) ? keys.get(key)!.original : read(item, key);
          keys.set(key, { original, shown });
        }
        session.set(id, keys);
        next = patchItem(next, id, patch);
      }
      return next;
    },

    revert(projection) {
      const stale = isStale(projection);
      const touchedSession = session;
      session = new Map();
      if (stale) return projection;
      let next = projection;
      for (const [id, keys] of touchedSession) {
        const original: Record<string, unknown> = {};
        for (const [key, touched] of keys) original[key] = touched.original;
        next = patchItem(next, id, original as Partial<ItemDto>);
      }
      return next;
    },
  };
}

export function itemPreview(id: string, patch: Partial<ItemDto>): ItemPreviewBuilder {
  return () => [{ id, patch }];
}

export function stylePreview(ids: readonly string[], patch: StylePatch): ItemPreviewBuilder {
  return (projection) =>
    ids.flatMap((id) => {
      const item = findItem(projection, id);
      return item ? [{ id, patch: optimisticStylePatch(item, patch) }] : [];
    });
}

export function tablixTrackPreview(
  id: string,
  axis: 'row' | 'column',
  index: number,
  size: Length,
): ItemPreviewBuilder {
  return (projection) => {
    const item = findItem(projection, id);
    if (item?.kind !== 'tablix') return [];
    if (axis === 'column') {
      if (index < 0 || index >= item.body.columns.length) return [];
      const columns = item.body.columns.map((column, i) => (i === index ? size : column));
      return [{ id, patch: { body: { ...item.body, columns } } as Partial<ItemDto> }];
    }
    if (index < 0 || index >= item.body.rows.length) return [];
    const rows = item.body.rows.map((row, i) => (i === index ? { ...row, height: size } : row));
    return [{ id, patch: { body: { ...item.body, rows } } as Partial<ItemDto> }];
  };
}
