import type { ProjectionDto } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { useEffect, useMemo, type RefObject } from 'react';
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
  /** Caja medida del nodo seleccionado. */
  rect: Parameters<typeof selectionFrameProps>[0]['rect'];
  selectedId: string | null | undefined;
  selectedCell: SelectedCell | null | undefined;
  extraSelectedIds: string[];
}

/**
 * Marco de selección: qué elemento mide, sus tiradores (o los del bloque en
 * multiselección) y la publicación de la selección en el stage.
 */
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
  /** Qué elemento mide el marco: el item seleccionado o el Tablix de la celda. */
  const frameId = selectedId ?? selectedCell?.id ?? null;

  const selectedFrame = useMemo(
    () => computeSelectedFrame(projection, layout, frameId),
    [layout, projection, frameId],
  );

  // Selección de celdas del Tablix medido (para cabeceras y resaltado).
  const selectionForFrame = selectedCell && selectedCell.id === frameId ? selectedCell : null;

  // Multiselección: redimensionar el bloque entero.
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
  // El arrastre de un miembro de la multiselección mueve a todos: los nodos lo
  // consultan en el stage (sin pasar la lista por todo el árbol de items).
  // `extraKey` y no la lista: la identidad de la lista cambia en cada render.
  useEffect(() => {
    const extra = extraKey === '' ? [] : extraKey.split('|');
    stageRef.current?.setAttr(
      'rdlcSelection',
      [selectedId, ...extra].filter((value): value is string => !!value),
    );
  }, [selectedId, extraKey, stageRef]);

  return { frameId, selectedFrame, frameProps };
}
