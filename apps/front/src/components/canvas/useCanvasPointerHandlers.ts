import type { NewItemSpec, ProjectionDto } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import type { DragEvent, MouseEvent, RefObject } from 'react';
import { ITEM_DRAG_TYPE } from '@/lib/dragTypes';
import type { CanvasHit } from '@/lib/hit';
import { tablixChromeHitAt } from './canvasFrame';
import { hitAtEvent } from './canvasHit';

type ChromeHitInput = Parameters<typeof tablixChromeHitAt>[0];

export interface CanvasPointerOptions {
  stageRef: RefObject<Konva.Stage | null>;
  projection: ProjectionDto;
  zoom: number;
  layout: Parameters<typeof hitAtEvent>[2];
  /** Elemento que mide el marco de selección (item o Tablix de la celda). */
  frameId: ChromeHitInput['frameId'];
  selectionRect: ChromeHitInput['rect'];
  selectedFrame: ChromeHitInput['selectedFrame'];
  onContextMenuHit?: (hit: CanvasHit | null) => void;
  onDropItem?: (kind: NewItemSpec['kind'], hit: CanvasHit) => void;
}

export interface CanvasPointerHandlers {
  onContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}

/** Click derecho y arrastre desde la toolbox sobre el hueco del lienzo. */
export function useCanvasPointerHandlers({
  stageRef,
  projection,
  zoom,
  layout,
  frameId,
  selectionRect,
  selectedFrame,
  onContextMenuHit,
  onDropItem,
}: CanvasPointerOptions): CanvasPointerHandlers {
  return {
    onContextMenu: (event) => {
      const stage = stageRef.current;
      if (!stage) return;
      // El «chrome» del marco (cabeceras/esquina) y el borde de la tabla
      // mandan sobre celdas y contenido: así el click derecho ofrece las
      // acciones de la tabla, como el click izquierdo la selecciona. Fuera
      // del papel no hay hit (`null`): el menú queda con la selección.
      const hit =
        tablixChromeHitAt({
          stage,
          projection,
          zoom,
          frameId,
          rect: selectionRect,
          selectedFrame,
          event,
        }) ?? hitAtEvent(stage, zoom, layout, event, { tablixBorder: true });
      onContextMenuHit?.(hit ?? null);
    },
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      // Sin preventDefault el navegador no permite soltar aquí.
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDrop: (event) => {
      const kind = event.dataTransfer.getData(ITEM_DRAG_TYPE);
      if (!kind || !onDropItem) return;
      event.preventDefault();
      const stage = stageRef.current;
      const hit = stage ? hitAtEvent(stage, zoom, layout, event) : undefined;
      if (hit) onDropItem(kind as NewItemSpec['kind'], hit);
    },
  };
}
