import type { ProjectionDto } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { useEffect, useMemo, type RefObject } from 'react';
import { movingIds } from '@/lib/align';
import type { SelectedCell } from '@/lib/tablix';
import type { CanvasPreviewProps } from './CanvasPreview';
import { computeSelectedFrame, selectionFrameProps } from './canvasFrame';
import { useGroupSelection } from './useGroupSelection';

export interface SelectionFrameOptions extends Pick<
  CanvasPreviewProps,
  'onResizeColumn' | 'onResizeRow' | 'onResizeItem' | 'onResizeMany' | 'onSelectCell'
> {
  stageRef: RefObject<Konva.Stage | null>;
  projection: ProjectionDto;
  zoom: number;
  layout: Parameters<typeof computeSelectedFrame>[1];
  rect: Parameters<typeof selectionFrameProps>[0]['rect'];
  selectedId: string | null | undefined;
  selectedCell: SelectedCell | null | undefined;
  extraSelectedIds: string[];
}

export function useSelectionFrame({
  stageRef,
  projection,
  zoom,
  layout,
  rect: selectionRect,
  selectedId,
  selectedCell,
  extraSelectedIds,
  onResizeColumn,
  onResizeRow,
  onResizeItem,
  onResizeMany,
  onSelectCell,
}: SelectionFrameOptions): {
  frameId: string | null;
  selectedFrame: ReturnType<typeof computeSelectedFrame>;
  frameProps: ReturnType<typeof selectionFrameProps>;
} {
  const frameId = selectedId ?? selectedCell?.id ?? null;

  const selectedFrame = useMemo(
    () => computeSelectedFrame(projection, layout, frameId),
    [layout, projection, frameId],
  );

  const selectionForFrame = selectedCell && selectedCell.id === frameId ? selectedCell : null;

  const group = useGroupSelection({
    stageRef,
    projection,
    zoom,
    selectedId,
    extraSelectedIds,
  });

  const frameProps = selectionFrameProps({
    rect: selectionRect,
    zoom,
    frameId,
    selectedId,
    selectedFrame,
    selection: selectionForFrame,
    group,
    ...(onResizeColumn ? { onResizeColumn } : {}),
    ...(onResizeRow ? { onResizeRow } : {}),
    ...(onResizeItem ? { onResizeItem } : {}),
    ...(onResizeMany ? { onResizeMany } : {}),
    ...(onSelectCell ? { onSelectCell } : {}),
  });

  const extraKey = extraSelectedIds.join('|');
  useEffect(() => {
    const extra = extraKey === '' ? [] : extraKey.split('|');
    const selection = [selectedId, ...extra].filter((value): value is string => !!value);
    stageRef.current?.setAttr('rdlcSelection', selection);
    stageRef.current?.setAttr('rdlcMovers', movingIds(projection, selection));
  }, [selectedId, extraKey, projection, stageRef]);

  return { frameId, selectedFrame, frameProps };
}
