import type Konva from 'konva';
import { useEffect, useRef, type ReactNode } from 'react';
import { Group, Line, Rect, Text as KonvaText } from 'react-konva';
import type { Length } from '@rdlc-designer/contracts';
import {
  computeResize,
  resizeBoundary,
  RESIZE_HANDLES,
  type BoxCm,
  type ResizeHandle,
} from '@/lib/resize';
import { selectionCols, selectionRows, type SelectedCell } from '@/lib/tablix';
import { TEST_HOOKS_ENABLED } from '@/lib/testHooks';
import { PX_PER_CM, toPx } from './geometry';
import { HEADER_PX } from './tablixChrome';

export interface SelectionFrameProps {
  rect: { x: number; y: number; width: number; height: number } | null;
  zoom: number;
  box?: BoxCm;
  bounds?: { width: number; height: number };
  onResize?: (box: BoxCm) => void;
  grid?: { columns: Length[]; rows: Length[]; offset?: { x: number; y: number } } | null;
  onResizeColumn?: (column: number, width: Length) => void;
  onResizeRow?: (row: number, height: Length) => void;
  showHandles?: boolean;
  selection?: SelectedCell | null;
  onSelectColumn?: (index: number, extend: boolean, toggle: boolean) => void;
  onSelectRow?: (index: number, extend: boolean, toggle: boolean) => void;
}

const CURSORS: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  n: 'ns-resize',
  ne: 'nesw-resize',
  e: 'ew-resize',
  se: 'nwse-resize',
  s: 'ns-resize',
  sw: 'nesw-resize',
  w: 'ew-resize',
};

export function SelectionFrame({
  rect,
  zoom,
  box,
  bounds,
  onResize,
  grid,
  onResizeColumn,
  onResizeRow,
  showHandles = true,
  selection,
  onSelectColumn,
  onSelectRow,
}: SelectionFrameProps): ReactNode {
  const dragStart = useRef<{ pointer: { x: number; y: number }; box: BoxCm } | null>(null);
  const frameRef = useRef<Konva.Rect | null>(null);
  const previewRef = useRef<Konva.Rect | null>(null);
  const groupRef = useRef<Konva.Group | null>(null);

  useEffect(() => {
    if (!TEST_HOOKS_ENABLED) return;
    const group = groupRef.current;
    const container = group?.getStage()?.container().getBoundingClientRect();
    if (!group || !container) return;

    const handle = group.findOne('.handle-se') as Konva.Node | undefined;
    if (handle && box) {
      const position = handle.getAbsolutePosition();
      (window as Window & { __rdlcResizeHandle?: { x: number; y: number } }).__rdlcResizeHandle = {
        x: container.left + position.x,
        y: container.top + position.y,
      };
    }
  });

  if (!rect) return null;

  const size = 8 / zoom;
  const resizable = showHandles && box !== undefined && onResize !== undefined;

  const resizeFrom = (
    handle: ResizeHandle,
    pointer: { x: number; y: number },
    shift: boolean,
  ): BoxCm | null => {
    const start = dragStart.current;
    if (!start) return null;
    return computeResize({
      handle,
      start: start.box,
      dxCm: (pointer.x - start.pointer.x) / zoom / PX_PER_CM,
      dyCm: (pointer.y - start.pointer.y) / zoom / PX_PER_CM,
      ...(bounds ? { bounds } : {}),
      snap: !shift,
      snapCm: 0.1,
    });
  };

  const showPreview = (handle: ResizeHandle, node: Konva.Node, next: BoxCm): void => {
    const start = dragStart.current;
    if (!start) return;
    const preview = {
      x: rect.x + (next.left - start.box.left) * PX_PER_CM,
      y: rect.y + (next.top - start.box.top) * PX_PER_CM,
      width: next.width * PX_PER_CM,
      height: next.height * PX_PER_CM,
    };
    previewRef.current?.setAttrs({ ...preview, visible: true });
    frameRef.current?.visible(false);
    placeHandle(node, handle, preview);
    previewRef.current?.getLayer()?.batchDraw();
  };

  const placeHandle = (
    node: Konva.Node,
    handle: ResizeHandle,
    on: { x: number; y: number; width: number; height: number },
  ): void => {
    const [x, y] = handlePosition(handle, on);
    node.position({ x: x - size / 2, y: y - size / 2 });
  };

  const hidePreview = (): void => {
    previewRef.current?.visible(false);
    frameRef.current?.visible(true);
    previewRef.current?.getLayer()?.batchDraw();
  };

  return (
    <Group ref={groupRef}>
      <Rect
        ref={frameRef}
        x={rect.x}
        y={rect.y}
        width={rect.width}
        height={rect.height}
        stroke="#2563eb"
        strokeWidth={2}
        dash={[6, 3]}
        strokeScaleEnabled={false}
        fillEnabled={false}
        listening={false}
      />

      <Rect
        ref={previewRef}
        visible={false}
        stroke="#2563eb"
        strokeWidth={2}
        dash={[6, 3]}
        strokeScaleEnabled={false}
        fillEnabled={false}
        listening={false}
      />

      {grid && (onSelectColumn || onSelectRow || onResizeColumn || onResizeRow) ? (
        <TablixHeaders
          rect={rect}
          zoom={zoom}
          columns={grid.columns}
          rows={grid.rows}
          offset={grid.offset}
          selection={selection ?? null}
          onSelectColumn={onSelectColumn}
          onSelectRow={onSelectRow}
          onResizeColumn={onResizeColumn}
          onResizeRow={onResizeRow}
        />
      ) : null}

      {resizable
        ? RESIZE_HANDLES.map((handle) => {
            const [x, y] = handlePosition(handle, rect);
            return (
              <Rect
                key={handle}
                name={`handle-${handle}`}
                x={x - size / 2}
                y={y - size / 2}
                width={size}
                height={size}
                fill="#2563eb"
                stroke="#ffffff"
                strokeWidth={1 / zoom}
                draggable
                onMouseEnter={(event) => {
                  event.target.getStage()!.container().style.cursor = CURSORS[handle];
                }}
                onMouseLeave={(event) => {
                  event.target.getStage()!.container().style.cursor = '';
                }}
                onDragStart={(event) => {
                  event.cancelBubble = true;
                  const pointer = event.target.getStage()?.getPointerPosition();
                  if (!pointer || !box) return;
                  dragStart.current = { pointer, box };
                }}
                onDragMove={(event) => {
                  event.cancelBubble = true;
                  const pointer = event.target.getStage()?.getPointerPosition();
                  if (!pointer) return;
                  const next = resizeFrom(handle, pointer, event.evt.shiftKey);
                  if (next) showPreview(handle, event.target, next);
                }}
                onDragEnd={(event) => {
                  event.cancelBubble = true;
                  placeHandle(event.target, handle, rect);
                  const pointer = event.target.getStage()?.getPointerPosition();
                  const next = pointer ? resizeFrom(handle, pointer, event.evt.shiftKey) : null;
                  dragStart.current = null;
                  hidePreview();
                  if (next && onResize) onResize(next);
                }}
              />
            );
          })
        : cornerPoints(rect).map(([x, y]) => (
            <Rect
              key={`${x}-${y}`}
              x={x - size / 2}
              y={y - size / 2}
              width={size}
              height={size}
              fill="#2563eb"
              stroke="#ffffff"
              strokeWidth={1 / zoom}
              listening={false}
            />
          ))}
    </Group>
  );
}

function cumulative(lengths: Length[]): number[] {
  const result: number[] = [];
  let total = 0;
  for (const length of lengths) {
    total += toPx(length);
    result.push(total);
  }
  return result;
}

function TablixHeaders({
  rect,
  zoom,
  columns,
  rows,
  offset,
  selection,
  onSelectColumn,
  onSelectRow,
  onResizeColumn,
  onResizeRow,
}: {
  rect: { x: number; y: number; width: number; height: number };
  zoom: number;
  columns: Length[];
  rows: Length[];
  offset?: { x: number; y: number } | undefined;
  selection: SelectedCell | null;
  onSelectColumn?: (index: number, extend: boolean, toggle: boolean) => void;
  onSelectRow?: (index: number, extend: boolean, toggle: boolean) => void;
  onResizeColumn?: (column: number, width: Length) => void;
  onResizeRow?: (row: number, height: Length) => void;
}): ReactNode {
  const offsetX = offset?.x ?? 0;
  const offsetY = offset?.y ?? 0;
  const columnEdges = cumulative(columns);
  const rowEdges = cumulative(rows);
  const selectedColumns = new Set(selection ? selectionCols(selection) : []);
  const selectedRows = new Set(selection ? selectionRows(selection) : []);
  const inColumns = (index: number): boolean => selectedColumns.has(index);
  const inRows = (index: number): boolean => selectedRows.has(index);

  const previewGroup = useRef<Konva.Group | null>(null);
  const previewLine = useRef<Konva.Line | null>(null);
  const previewBadge = useRef<Konva.Rect | null>(null);
  const previewText = useRef<Konva.Text | null>(null);

  const showEdgePreview = (vertical: boolean, edgePx: number, label: string): void => {
    const group = previewGroup.current;
    const line = previewLine.current;
    const badge = previewBadge.current;
    const text = previewText.current;
    if (!group || !line || !badge || !text) return;
    const badgeWidth = 54 / zoom;
    const badgeHeight = 16 / zoom;
    const gap = 6 / zoom;
    if (vertical) {
      line.setAttrs({
        x: edgePx,
        y: 0,
        points: [0, rect.y + offsetY, 0, rect.y + offsetY + (rowEdges[rowEdges.length - 1] ?? 0)],
      });
      const fitsRight =
        edgePx + gap + badgeWidth <= rect.x + offsetX + (columnEdges[columnEdges.length - 1] ?? 0);
      const badgeX = fitsRight ? edgePx + gap : edgePx - gap - badgeWidth;
      badge.setAttrs({
        x: badgeX,
        y: rect.y + offsetY + 2 / zoom,
        width: badgeWidth,
        height: badgeHeight,
      });
      text.setAttrs({
        x: badgeX,
        y: rect.y + offsetY + 2 / zoom,
        width: badgeWidth,
        height: badgeHeight,
        text: label,
      });
    } else {
      line.setAttrs({
        x: 0,
        y: edgePx,
        points: [
          rect.x + offsetX,
          0,
          rect.x + offsetX + (columnEdges[columnEdges.length - 1] ?? 0),
          0,
        ],
      });
      const fitsBelow =
        edgePx + gap + badgeHeight <= rect.y + offsetY + (rowEdges[rowEdges.length - 1] ?? 0);
      const badgeY = fitsBelow ? edgePx + gap : edgePx - gap - badgeHeight;
      badge.setAttrs({
        x: rect.x + offsetX + 2 / zoom,
        y: badgeY,
        width: badgeWidth,
        height: badgeHeight,
      });
      text.setAttrs({
        x: rect.x + offsetX + 2 / zoom,
        y: badgeY,
        width: badgeWidth,
        height: badgeHeight,
        text: label,
      });
    }
    group.visible(true);
    group.getLayer()?.batchDraw();
  };

  const hideEdgePreview = (): void => {
    previewGroup.current?.visible(false);
    previewGroup.current?.getLayer()?.batchDraw();
  };

  const showColumnPreview = (index: number, deltaCm: number): void => {
    const width = resizeBoundary(columns[index]!, deltaCm, 0.1);
    const left = index === 0 ? 0 : (columnEdges[index - 1] ?? 0);
    showEdgePreview(true, rect.x + offsetX + left + toPx(width), formatLength(width));
  };

  const showRowPreview = (index: number, deltaCm: number): void => {
    const height = resizeBoundary(rows[index]!, deltaCm, 0.1);
    const top = index === 0 ? 0 : (rowEdges[index - 1] ?? 0);
    showEdgePreview(false, rect.y + offsetY + top + toPx(height), formatLength(height));
  };

  return (
    <>
      {columns.map((_, index) => {
        const left = index === 0 ? 0 : (columnEdges[index - 1] ?? 0);
        const width = (columnEdges[index] ?? 0) - left;
        const edge = columnEdges[index] ?? 0;
        return (
          <Group key={`column-header-${edge}`}>
            <Rect
              name="tablix-column-header"
              x={rect.x + offsetX + left}
              y={rect.y - HEADER_PX}
              width={width}
              height={HEADER_PX}
              fill={inColumns(index) ? '#bfdbfe' : '#d4d4d8'}
              stroke="#9ca3af"
              strokeWidth={0.5}
              strokeScaleEnabled={false}
              onClick={(event) => {
                event.cancelBubble = true;
                const evt = event.evt as MouseEvent;
                onSelectColumn?.(index, evt.shiftKey, evt.ctrlKey || evt.metaKey);
              }}
            />
            <KonvaText
              text={String(index + 1)}
              x={rect.x + offsetX + left}
              y={rect.y - HEADER_PX + 3}
              width={width}
              align="center"
              fontSize={10}
              fill="#374151"
              listening={false}
            />
          </Group>
        );
      })}

      {rows.map((_, index) => {
        const top = index === 0 ? 0 : (rowEdges[index - 1] ?? 0);
        const height = (rowEdges[index] ?? 0) - top;
        const edge = rowEdges[index] ?? 0;
        return (
          <Group key={`row-header-${edge}`}>
            <Rect
              name="tablix-row-header"
              x={rect.x - HEADER_PX}
              y={rect.y + offsetY + top}
              width={HEADER_PX}
              height={height}
              fill={inRows(index) ? '#bfdbfe' : '#d4d4d8'}
              stroke="#9ca3af"
              strokeWidth={0.5}
              strokeScaleEnabled={false}
              onClick={(event) => {
                event.cancelBubble = true;
                const evt = event.evt as MouseEvent;
                onSelectRow?.(index, evt.shiftKey, evt.ctrlKey || evt.metaKey);
              }}
            />
            <KonvaText
              text={String(index + 1)}
              x={rect.x - HEADER_PX}
              y={rect.y + offsetY + top + Math.max((height - 10) / 2, 1)}
              width={HEADER_PX}
              align="center"
              fontSize={10}
              fill="#374151"
              listening={false}
            />
          </Group>
        );
      })}

      <Rect
        name="tablix-corner"
        x={rect.x - HEADER_PX}
        y={rect.y - HEADER_PX}
        width={HEADER_PX}
        height={HEADER_PX}
        fill="#d4d4d8"
        stroke="#9ca3af"
        strokeWidth={0.5}
        strokeScaleEnabled={false}
        listening={false}
      />

      <Group ref={previewGroup} name="edge-preview" visible={false} listening={false}>
        <Line
          ref={previewLine}
          points={[0, 0, 0, 0]}
          stroke="#2563eb"
          strokeWidth={1.5}
          dash={[5, 4]}
          strokeScaleEnabled={false}
        />
        <Rect ref={previewBadge} width={54} height={16} fill="#2563eb" cornerRadius={3} />
        <KonvaText
          ref={previewText}
          name="edge-preview-label"
          width={54}
          height={16}
          align="center"
          verticalAlign="middle"
          fontSize={10}
          fontStyle="bold"
          fill="#ffffff"
        />
      </Group>

      {onResizeColumn
        ? columnEdges.map((edge, index) => (
            <HeaderResizeZone
              key={`column-resize-${edge}`}
              vertical
              x={rect.x + offsetX + edge}
              y={rect.y - HEADER_PX}
              length={HEADER_PX}
              zoom={zoom}
              onDragged={(deltaCm) =>
                onResizeColumn(index, resizeBoundary(columns[index]!, deltaCm, 0.1))
              }
              onPreviewMove={(deltaCm) => showColumnPreview(index, deltaCm)}
              onPreviewEnd={hideEdgePreview}
            />
          ))
        : null}
      {onResizeRow
        ? rowEdges.map((edge, index) => (
            <HeaderResizeZone
              key={`row-resize-${edge}`}
              x={rect.x - HEADER_PX}
              y={rect.y + offsetY + edge}
              length={HEADER_PX}
              zoom={zoom}
              onDragged={(deltaCm) =>
                onResizeRow(index, resizeBoundary(rows[index]!, deltaCm, 0.1))
              }
              onPreviewMove={(deltaCm) => showRowPreview(index, deltaCm)}
              onPreviewEnd={hideEdgePreview}
            />
          ))
        : null}
    </>
  );
}

function HeaderResizeZone({
  vertical,
  x,
  y,
  length,
  zoom,
  onDragged,
  onPreviewMove,
  onPreviewEnd,
}: {
  vertical?: boolean;
  x: number;
  y: number;
  length: number;
  zoom: number;
  onDragged: (deltaCm: number) => void;
  onPreviewMove?: (deltaCm: number) => void;
  onPreviewEnd?: () => void;
}): ReactNode {
  const thickness = 8 / zoom;
  const startPointer = useRef<{ x: number; y: number } | null>(null);
  const startLocal = useRef<{ x: number; y: number } | null>(null);

  const deltaCm = (event: Konva.KonvaEventObject<DragEvent>): number | null => {
    const pointer = event.target.getStage()?.getPointerPosition();
    const start = startPointer.current;
    if (!pointer || !start) return null;
    const scale = event.target.getStage()?.scaleX() ?? 1;
    const screenDelta = vertical ? pointer.x - start.x : pointer.y - start.y;
    return screenDelta / scale / PX_PER_CM;
  };

  return (
    <Rect
      name="tablix-header-resize"
      x={vertical ? x - thickness / 2 : x}
      y={vertical ? y : y - thickness / 2}
      width={vertical ? thickness : length}
      height={vertical ? length : thickness}
      fill="rgba(0,0,0,0.001)"
      draggable
      onMouseEnter={(event) => {
        const stage = event.target.getStage();
        if (stage) stage.container().style.cursor = vertical ? 'ew-resize' : 'ns-resize';
      }}
      onMouseLeave={(event) => {
        const stage = event.target.getStage();
        if (stage) stage.container().style.cursor = '';
      }}
      onMouseDown={(event) => {
        startPointer.current = event.target.getStage()?.getPointerPosition() ?? null;
        startLocal.current = { x: event.target.x(), y: event.target.y() };
      }}
      onDragStart={(event) => {
        event.cancelBubble = true;
        if (!startPointer.current) {
          startPointer.current = event.target.getStage()?.getPointerPosition() ?? null;
          startLocal.current = { x: event.target.x(), y: event.target.y() };
        }
      }}
      onDragMove={(event) => {
        event.cancelBubble = true;
        const delta = deltaCm(event);
        if (delta !== null) onPreviewMove?.(delta);
      }}
      onDragEnd={(event) => {
        event.cancelBubble = true;
        const delta = deltaCm(event);
        const local = startLocal.current;
        if (local) {
          event.target.x(local.x);
          event.target.y(local.y);
        }
        event.target.getLayer()?.batchDraw();
        startPointer.current = null;
        startLocal.current = null;
        onPreviewEnd?.();
        if (delta !== null) onDragged(delta);
      }}
    />
  );
}

function formatLength(length: Length): string {
  return `${Number(length.value.toFixed(2))} ${length.unit}`;
}

function handlePosition(
  handle: ResizeHandle,
  rect: { x: number; y: number; width: number; height: number },
): [number, number] {
  const midX = rect.x + rect.width / 2;
  const midY = rect.y + rect.height / 2;
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;

  switch (handle) {
    case 'nw':
      return [rect.x, rect.y];
    case 'n':
      return [midX, rect.y];
    case 'ne':
      return [right, rect.y];
    case 'e':
      return [right, midY];
    case 'se':
      return [right, bottom];
    case 's':
      return [midX, bottom];
    case 'sw':
      return [rect.x, bottom];
    case 'w':
      return [rect.x, midY];
  }
}

function cornerPoints(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): [number, number][] {
  return [
    [rect.x, rect.y],
    [rect.x + rect.width, rect.y],
    [rect.x, rect.y + rect.height],
    [rect.x + rect.width, rect.y + rect.height],
  ];
}
