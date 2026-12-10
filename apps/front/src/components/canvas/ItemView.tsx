import type {
  ItemDto,
  Length,
  RectangleDto,
  StyleDto,
  TablixDto,
  TextboxDto,
} from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { Group, Line, Rect, Text as KonvaText } from 'react-konva';
import { useT } from '@rdlc-designer/i18n/react';
import { computeDragEnd } from '@/lib/drag';
import type { DropInfo } from '@/lib/dragTypes';
import { tablixGrid } from '@/lib/grid';
import { sortByZIndex, tablixHeaderItems } from '@/lib/projection';
import { paintColor } from '@/lib/style';
import { tablixLayout, cellRange, isCellInRange, type SelectedCell } from '@/lib/tablix';
import { browserTextMeasurer, layoutTextbox, textFrame } from '@/lib/textLayout';
import { itemOpacity } from '@/lib/visibility';
import { intersectsBox, itemExtent, type VisibleRect } from './culling';
import { PX_PER_CM, SNAP_CM, toPx } from './geometry';
import { useTextEdit } from './textEditContext';

const GRID_CACHE_MIN_SEGMENTS = 120;

interface MovableNode {
  x(): number;
  x(value: number): void;
  y(): number;
  y(value: number): void;
}

interface NestedContentProps {
  onSelect?: (id: string | null, additive?: boolean) => void;
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void;
  onResizeColumn?: (id: string, column: number, width: Length) => void;
  onResizeRow?: (id: string, row: number, height: Length) => void;
  selectedCell?: SelectedCell | null;
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  originX: number;
  originY: number;
  cull: VisibleRect | null;
}

interface NodeGroupProps {
  itemId: string;
  x: number;
  y: number;
  visible?: boolean;
  opacity?: number;
  draggable?: boolean;
  onSelect?: (id: string | null, additive?: boolean) => void;
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void;
  bounds?: { width: number; height: number };
  itemSize?: { width: number; height: number };
  shiftCell?: { id: string; row: number; col: number } | null;
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  onEditText?: () => void;
  children: ReactNode;
}

function isSecondaryClick(event: Konva.KonvaEventObject<MouseEvent | TouchEvent>): boolean {
  return (event.evt as MouseEvent).button === 2;
}

function NodeGroup({
  itemId,
  x,
  y,
  visible,
  opacity,
  draggable,
  onSelect,
  onMoveTo,
  bounds,
  itemSize,
  shiftCell,
  onSelectCell,
  onEditText,
  children,
}: NodeGroupProps): ReactNode {
  const dragState = useRef<{
    pointerX: number;
    pointerY: number;
    nodeX: number;
    nodeY: number;
    grabCmX: number;
    grabCmY: number;
    followers: { node: Konva.Node; x: number; y: number }[];
    lead: { node: Konva.Node; x: number; y: number } | undefined;
  } | null>(null);

  const clampToBounds = (node: MovableNode): void => {
    const x = Math.max(node.x(), 0);
    const y = Math.max(node.y(), 0);

    if (!bounds || !itemSize) {
      node.x(x);
      node.y(y);
      return;
    }

    const maxX = bounds.width - itemSize.width;
    const maxY = bounds.height - itemSize.height;
    node.x(maxX > 0 ? Math.min(x, maxX) : x);
    node.y(maxY > 0 ? Math.min(y, maxY) : y);
  };

  return (
    <Group
      id={itemId}
      x={x}
      y={y}
      visible={visible}
      opacity={opacity}
      draggable={draggable}
      onClick={(event) => {
        if (isSecondaryClick(event)) return;
        const evt = event.evt as MouseEvent;
        if (shiftCell && (evt.shiftKey || evt.ctrlKey || evt.metaKey)) {
          event.cancelBubble = true;
          onSelectCell?.(shiftCell, evt.shiftKey, evt.ctrlKey || evt.metaKey);
          return;
        }
        event.cancelBubble = true;
        onSelect?.(itemId, evt.shiftKey || evt.ctrlKey || evt.metaKey);
      }}
      onTap={(event) => {
        event.cancelBubble = true;
        onSelect?.(itemId);
      }}
      onDblClick={(event) => {
        if (!onEditText) return;
        if (event.evt instanceof MouseEvent && event.evt.button !== 0) return;
        event.cancelBubble = true;
        onEditText();
      }}
      onDblTap={(event) => {
        if (!onEditText) return;
        event.cancelBubble = true;
        onEditText();
      }}
      onDragStart={(event) => {
        if (event.target !== event.currentTarget) return;
        event.cancelBubble = true;
        const node = event.target;
        const stage = node.getStage();
        const selection = stage?.getAttr('rdlcSelection') as string[] | undefined;
        const group = selection && selection.length > 1 && selection.includes(itemId);
        if (!group) onSelect?.(itemId);
        const movers = (stage?.getAttr('rdlcMovers') as string[] | undefined) ?? [];
        const followers =
          group && stage
            ? movers
                .filter((id) => id !== itemId)
                .flatMap((id) => {
                  const other = stage.findOne((candidate: Konva.Node) => candidate.id() === id);
                  return other ? [{ node: other, x: other.x(), y: other.y() }] : [];
                })
            : [];
        const zoom = stage?.scaleX() ?? 1;
        const containerRect = stage?.container().getBoundingClientRect();
        const box = stage ? node.getClientRect({ relativeTo: stage }) : { x: 0, y: 0 };
        dragState.current = {
          pointerX: event.evt.clientX,
          pointerY: event.evt.clientY,
          nodeX: node.x(),
          nodeY: node.y(),
          grabCmX: containerRect
            ? (event.evt.clientX - (containerRect.left + box.x * zoom)) / zoom / PX_PER_CM
            : 0,
          grabCmY: containerRect
            ? (event.evt.clientY - (containerRect.top + box.y * zoom)) / zoom / PX_PER_CM
            : 0,
          followers,
          lead:
            group && !movers.includes(itemId)
              ? followers.find((follower) => (follower.node as Konva.Group).isAncestorOf(node))
              : undefined,
        };
      }}
      onDragMove={(event) => {
        if (event.target !== event.currentTarget) return;
        const state = dragState.current;
        if (!state) return;

        const node = event.target;
        const zoom = node.getStage()?.scaleX() ?? 1;
        let dx = (event.evt.clientX - state.pointerX) / zoom;
        let dy = (event.evt.clientY - state.pointerY) / zoom;
        if (state.lead) {
          node.position({ x: state.nodeX, y: state.nodeY });
        } else {
          node.x(state.nodeX + dx);
          node.y(state.nodeY + dy);
          clampToBounds(node);
          dx = node.x() - state.nodeX;
          dy = node.y() - state.nodeY;
        }
        for (const follower of state.followers) {
          follower.node.x(Math.max(0, follower.x + dx));
          follower.node.y(Math.max(0, follower.y + dy));
        }
        node.getLayer()?.batchDraw();
      }}
      onDragEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        const node = event.target;
        const state = dragState.current;
        dragState.current = null;

        const lead = state?.lead;
        const dragged = lead?.node ?? node;
        const dragBounds = lead ? undefined : bounds;
        const { top, left } = computeDragEnd({
          x: dragged.x(),
          y: dragged.y(),
          itemSize: (lead ? undefined : itemSize) ?? { width: 0, height: 0 },
          ...(dragBounds ? { bounds: dragBounds } : {}),
          snap: !event.evt.shiftKey,
          pxPerCm: PX_PER_CM,
          snapCm: SNAP_CM,
        });

        if (state) {
          const origin = lead ?? { x: state.nodeX, y: state.nodeY };
          const dx = left * PX_PER_CM - origin.x;
          const dy = top * PX_PER_CM - origin.y;
          node.position(
            lead ? { x: state.nodeX, y: state.nodeY } : { x: left * PX_PER_CM, y: top * PX_PER_CM },
          );
          for (const follower of state.followers) {
            follower.node.x(Math.max(0, follower.x + dx));
            follower.node.y(Math.max(0, follower.y + dy));
          }
        }
        const drop: DropInfo = {
          clientX: event.evt.clientX,
          clientY: event.evt.clientY,
          grabCm: state ? { x: state.grabCmX, y: state.grabCmY } : { x: 0, y: 0 },
        };
        onMoveTo?.(
          lead ? dragged.id() : itemId,
          { value: top, unit: 'cm' },
          { value: left, unit: 'cm' },
          drop,
        );
      }}
    >
      {children}
    </Group>
  );
}

interface ItemViewProps {
  item: ItemDto;
  selected?: boolean;
  draggable?: boolean;
  onSelect?: (id: string | null, additive?: boolean) => void;
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void;
  onResizeColumn?: (id: string, column: number, width: Length) => void;
  onResizeRow?: (id: string, row: number, height: Length) => void;
  selectedCell?: SelectedCell | null;
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  cellOwner?: { id: string; row: number; col: number } | null;
  bounds?: { width: number; height: number };
  originX?: number;
  originY?: number;
  cull?: VisibleRect | null;
}

function ItemViewBase({
  item,
  selected,
  draggable,
  onSelect,
  onMoveTo,
  onResizeColumn,
  onResizeRow,
  selectedCell,
  onSelectCell,
  cellOwner,
  bounds,
  originX = 0,
  originY = 0,
  cull,
}: ItemViewProps): ReactNode {
  const x = toPx(item.left);
  const y = toPx(item.top);
  const width = toPx(item.width);
  const height = toPx(item.height);
  const absoluteX = originX + x;
  const absoluteY = originY + y;
  const visible = cull ? intersectsBox(itemExtent(item, originX, originY), cull) : true;

  const style = item.style;

  const editText = useTextEdit();
  const editTextId = item.kind === 'textbox' ? item.id : null;
  const handleEditText = editText && editTextId ? (): void => editText(editTextId) : undefined;

  return (
    <NodeGroup
      itemId={item.id}
      x={x}
      y={y}
      visible={visible}
      opacity={itemOpacity(item.hidden)}
      draggable={draggable}
      onSelect={onSelect}
      onMoveTo={onMoveTo}
      bounds={draggable ? bounds : undefined}
      itemSize={{ width, height }}
      shiftCell={cellOwner ?? null}
      onSelectCell={onSelectCell}
      onEditText={handleEditText}
    >
      {renderContent(
        item,
        style,
        width,
        height,
        selected,
        onSelect,
        onMoveTo,
        onResizeColumn,
        onResizeRow,
        selectedCell,
        onSelectCell,
        absoluteX,
        absoluteY,
        cull,
      )}
    </NodeGroup>
  );
}

function sameBox(
  a: { width: number; height: number } | undefined,
  b: { width: number; height: number } | undefined,
): boolean {
  return (
    a === b || (a !== undefined && b !== undefined && a.width === b.width && a.height === b.height)
  );
}

function sameCellOwner(a: ItemViewProps['cellOwner'], b: ItemViewProps['cellOwner']): boolean {
  return a === b || (!!a && !!b && a.id === b.id && a.row === b.row && a.col === b.col);
}

function sameItemViewProps(prev: ItemViewProps, next: ItemViewProps): boolean {
  return (
    prev.item === next.item &&
    prev.selected === next.selected &&
    prev.draggable === next.draggable &&
    prev.onSelect === next.onSelect &&
    prev.onMoveTo === next.onMoveTo &&
    prev.onResizeColumn === next.onResizeColumn &&
    prev.onResizeRow === next.onResizeRow &&
    prev.selectedCell === next.selectedCell &&
    prev.onSelectCell === next.onSelectCell &&
    prev.cull === next.cull &&
    sameCellOwner(prev.cellOwner, next.cellOwner) &&
    sameBox(prev.bounds, next.bounds) &&
    (!next.cull || (prev.originX === next.originX && prev.originY === next.originY))
  );
}

export const ItemView = memo(ItemViewBase, sameItemViewProps);

function renderContent(
  item: ItemDto,
  style: StyleDto | undefined,
  width: number,
  height: number,
  selected?: boolean,
  onSelect?: (id: string | null) => void,
  onMoveTo?: (id: string, top: Length, left: Length, drop?: DropInfo) => void,
  onResizeColumn?: (id: string, column: number, width: Length) => void,
  onResizeRow?: (id: string, row: number, height: Length) => void,
  selectedCell?: SelectedCell | null,
  onSelectCell?: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void,
  originX?: number,
  originY?: number,
  cull?: VisibleRect | null,
): ReactNode {
  switch (item.kind) {
    case 'textbox':
      return <TextboxContent item={item} style={style} width={width} height={height} />;
    case 'rectangle':
      return (
        <RectangleContent
          item={item}
          onSelect={onSelect}
          onMoveTo={onMoveTo}
          onResizeColumn={onResizeColumn}
          onResizeRow={onResizeRow}
          selectedCell={selectedCell}
          onSelectCell={onSelectCell}
          width={width}
          height={height}
          originX={originX ?? 0}
          originY={originY ?? 0}
          cull={cull ?? null}
        />
      );
    case 'line':
      return <LineContent width={width} height={height} />;
    case 'image':
      return (
        <ImagePlaceholder
          width={width}
          height={height}
          source={item.source}
          border={item.style?.border}
        />
      );
    case 'tablix':
      return (
        <TablixContent
          item={item}
          selected={selected}
          onSelect={onSelect}
          onMoveTo={onMoveTo}
          onResizeColumn={onResizeColumn}
          onResizeRow={onResizeRow}
          selectedCell={selectedCell}
          onSelectCell={onSelectCell}
          originX={originX ?? 0}
          originY={originY ?? 0}
          cull={cull ?? null}
        />
      );
    default:
      return <UnknownContent width={width} height={height} />;
  }
}

function TextboxContentBase({
  item,
  style,
  width,
  height,
}: {
  item: TextboxDto;
  style: StyleDto | undefined;
  width: number;
  height: number;
}): ReactNode {
  const padding = style?.padding;
  const padLeft = padding?.left ? toPx(padding.left) : 0;
  const padRight = padding?.right ? toPx(padding.right) : 0;
  const padTop = padding?.top ? toPx(padding.top) : 0;
  const padBottom = padding?.bottom ? toPx(padding.bottom) : 0;

  const frame = textFrame(style?.writingMode, {
    left: padLeft,
    top: padTop,
    width: Math.max(width - padLeft - padRight, 0),
    height: Math.max(height - padTop - padBottom, 0),
  });
  const layout = layoutTextbox(item, frame.box, style, {
    toPx,
    measure: browserTextMeasurer(),
  });

  return (
    <>
      <Group clip={{ x: 0, y: 0, width, height }}>
        <Rect
          name="item-box"
          width={width}
          height={height}
          fill={paintColor(style?.backgroundColor, '#ffffff')}
          stroke="#d4d4d8"
          strokeWidth={0.75}
          strokeScaleEnabled={false}
          perfectDrawEnabled={false}
        />
        <ItemBorder border={style?.border} width={width} height={height} />
        <Group x={frame.x} y={frame.y} rotation={frame.rotation}>
          {layout.runs.map((run) => (
            <KonvaText
              key={`${run.paragraph}-${Math.round(run.x)}-${run.y}-${run.text}`}
              name="textbox-run"
              text={run.text}
              x={run.x}
              y={run.y}
              fontSize={run.fontSize}
              fontFamily={run.fontFamily}
              fontStyle={run.fontStyle || 'normal'}
              fill={run.fill}
              wrap="none"
              perfectDrawEnabled={false}
              {...(run.textDecoration !== undefined ? { textDecoration: run.textDecoration } : {})}
            />
          ))}
        </Group>
      </Group>
    </>
  );
}

const TextboxContent = memo(
  TextboxContentBase,
  (prev, next) =>
    prev.item.paragraphs === next.item.paragraphs &&
    prev.style === next.style &&
    prev.width === next.width &&
    prev.height === next.height,
);

function RectangleContent({
  item,
  width,
  height,
  onSelect,
  onMoveTo,
  onResizeColumn,
  onResizeRow,
  selectedCell,
  onSelectCell,
  originX,
  originY,
  cull,
}: {
  item: RectangleDto;
  width: number;
  height: number;
} & NestedContentProps): ReactNode {
  return (
    <>
      <Rect
        name="item-box"
        width={width}
        height={height}
        fill={paintColor(item.style?.backgroundColor, 'rgba(0,0,0,0)')}
        stroke="#9ca3af"
        strokeWidth={0.5}
        perfectDrawEnabled={false}
      />
      <ItemBorder border={item.style?.border} width={width} height={height} />
      {sortByZIndex(item.children).map((child) => (
        <ItemView
          key={child.id}
          item={child}
          onSelect={onSelect}
          onMoveTo={onMoveTo}
          onResizeColumn={onResizeColumn}
          onResizeRow={onResizeRow}
          selectedCell={selectedCell}
          onSelectCell={onSelectCell}
          draggable={onMoveTo !== undefined}
          originX={originX}
          originY={originY}
          cull={cull}
          bounds={{ width, height }}
        />
      ))}
    </>
  );
}

function LineContent({ width, height }: { width: number; height: number }): ReactNode {
  return (
    <Line
      points={[0, 0, width, height]}
      stroke="#111827"
      hitStrokeWidth={8}
      perfectDrawEnabled={false}
    />
  );
}

function UnknownContent({ width, height }: { width: number; height: number }): ReactNode {
  return (
    <Rect
      name="item-box"
      width={width}
      height={height}
      fill="rgba(0,0,0,0)"
      stroke="#f59e0b"
      dash={[6, 3]}
    />
  );
}

function ItemBorder({
  border,
  width,
  height,
}: {
  border?: StyleDto['border'];
  width: number;
  height: number;
}): ReactNode {
  if (!border) return null;

  const lines: ReactNode[] = [];
  for (const side of ['top', 'left', 'bottom', 'right'] as const) {
    const value = border[side];
    if (!value || value.style === 'None') continue;

    const stroke = paintColor(value.color, '#111827');
    const thickness = value.width ? Math.max(toPx(value.width), 0.75) : 1.4;
    const dash = value.style === 'Dashed' ? [4, 3] : value.style === 'Dotted' ? [1, 2] : undefined;
    const insets = value.style === 'Double' ? [thickness, thickness * 3] : [thickness / 2];

    insets.forEach((inset) => {
      lines.push(
        <Line
          key={`${side}-${inset}`}
          name="item-border"
          listening={false}
          perfectDrawEnabled={false}
          points={sidePoints(side, inset, width, height)}
          stroke={stroke}
          strokeWidth={thickness}
          {...(dash ? { dash } : {})}
        />,
      );
    });
  }

  return <>{lines}</>;
}

function sidePoints(
  side: 'top' | 'left' | 'bottom' | 'right',
  inset: number,
  width: number,
  height: number,
): number[] {
  switch (side) {
    case 'top':
      return [0, inset, width, inset];
    case 'bottom':
      return [0, height - inset, width, height - inset];
    case 'left':
      return [inset, 0, inset, height];
    case 'right':
      return [width - inset, 0, width - inset, height];
  }
}

function ImagePlaceholder({
  width,
  height,
  source,
  border,
}: {
  width: number;
  height: number;
  source?: string;
  border?: StyleDto['border'];
}): ReactNode {
  const t = useT();
  const inset = Math.min(width, height) * 0.15;
  const frame = {
    x: inset,
    y: inset,
    width: Math.max(width - inset * 2, 0),
    height: Math.max(height - inset * 2, 0),
  };
  const iconSize = Math.min(frame.width, frame.height) * 0.55;
  const iconX = frame.x + (frame.width - iconSize) / 2;
  const iconY = frame.y + (frame.height - iconSize) / 2;

  const showLabel = width > 90 && height > 26;

  return (
    <>
      <Rect
        name="item-box"
        width={width}
        height={height}
        fill="#f9fafb"
        stroke="#9ca3af"
        dash={[4, 3]}
      />
      <ItemBorder border={border} width={width} height={height} />
      <Line
        points={[
          iconX,
          iconY + iconSize,
          iconX + iconSize * 0.38,
          iconY + iconSize * 0.35,
          iconX + iconSize * 0.6,
          iconY + iconSize * 0.68,
          iconX + iconSize * 0.78,
          iconY + iconSize * 0.5,
          iconX + iconSize,
          iconY + iconSize,
        ]}
        stroke="#9ca3af"
        strokeWidth={1}
        closed
        fill="#e5e7eb"
        listening={false}
      />
      <Rect
        x={iconX + iconSize * 0.68}
        y={iconY + iconSize * 0.08}
        width={iconSize * 0.22}
        height={iconSize * 0.22}
        cornerRadius={iconSize * 0.11}
        fill="#9ca3af"
        listening={false}
      />
      {showLabel ? (
        <KonvaText
          text={source ?? t('canvas.image.placeholder')}
          x={frame.x + 2}
          y={frame.y + frame.height - 11}
          width={Math.max(frame.width - 4, 0)}
          fontSize={9}
          fill="#9ca3af"
          align="center"
          wrap="none"
          ellipsis
          listening={false}
        />
      ) : null}
    </>
  );
}

function TablixContent({
  item,
  onSelect,
  onMoveTo,
  onResizeColumn,
  onResizeRow,
  selectedCell,
  onSelectCell,
  originX,
  originY,
  cull,
}: {
  item: TablixDto;
  selected?: boolean;
} & NestedContentProps): ReactNode {
  const layout = tablixLayout(item);
  const totalWidth = layout.width * PX_PER_CM;
  const totalHeight = layout.height * PX_PER_CM;

  const selectCell =
    (row: number, col: number) =>
    (event: Konva.KonvaEventObject<MouseEvent | TouchEvent>): void => {
      if (isSecondaryClick(event)) return;
      event.cancelBubble = true;
      const evt = event.evt as MouseEvent;
      onSelectCell?.(
        { id: item.id, row, col },
        evt.shiftKey === true,
        evt.ctrlKey === true || evt.metaKey === true,
      );
    };

  const cells: ReactNode[] = layout.cells.map((cell) => {
    const cellWidth = cell.width * PX_PER_CM;
    const cellHeight = cell.height * PX_PER_CM;
    const cellX = originX + cell.x * PX_PER_CM;
    const cellY = originY + cell.y * PX_PER_CM;
    const cellVisible =
      !cull || intersectsBox({ x: cellX, y: cellY, width: cellWidth, height: cellHeight }, cull);

    return (
      <Group
        key={`c${cell.row}-${cell.col}`}
        x={cell.x * PX_PER_CM}
        y={cell.y * PX_PER_CM}
        visible={cellVisible}
      >
        <Rect
          name="tablix-cell"
          width={cellWidth}
          height={cellHeight}
          fill="rgba(0,0,0,0)"
          perfectDrawEnabled={false}
          onClick={selectCell(cell.row, cell.col)}
          onTap={selectCell(cell.row, cell.col)}
        />
        {cell.content ? (
          <Group
            name="tablix-cell-clip"
            clip={{ x: 0, y: 0, width: cellWidth, height: cellHeight }}
          >
            <ItemView
              item={cell.content}
              onSelect={onSelect}
              onMoveTo={onMoveTo}
              onResizeColumn={onResizeColumn}
              onResizeRow={onResizeRow}
              selectedCell={selectedCell}
              onSelectCell={onSelectCell}
              cellOwner={{ id: item.id, row: cell.row, col: cell.col }}
              draggable={false}
              originX={cellX}
              originY={cellY}
              cull={cull}
            />
          </Group>
        ) : null}
      </Group>
    );
  });

  const columnEdges = [layout.offset.x];
  layout.columns.forEach((width) =>
    columnEdges.push((columnEdges[columnEdges.length - 1] ?? 0) + width),
  );
  const rowEdges = [layout.offset.y];
  layout.rows.forEach((height) => rowEdges.push((rowEdges[rowEdges.length - 1] ?? 0) + height));
  const range = selectedCell?.id === item.id ? cellRange(selectedCell) : null;
  const highlight = range
    ? {
        x: (columnEdges[range.col0] ?? 0) * PX_PER_CM,
        y: (rowEdges[range.row0] ?? 0) * PX_PER_CM,
        width:
          ((columnEdges[Math.min(range.col1 + 1, layout.columns.length)] ?? 0) -
            (columnEdges[range.col0] ?? 0)) *
          PX_PER_CM,
        height:
          ((rowEdges[Math.min(range.row1 + 1, layout.rows.length)] ?? 0) -
            (rowEdges[range.row0] ?? 0)) *
          PX_PER_CM,
      }
    : null;

  const extraHighlights =
    selectedCell?.id === item.id
      ? (selectedCell.extra ?? [])
          .filter((entry) => !isCellInRange(entry, selectedCell))
          .map((entry) => {
            const box = layout.cells.find(
              (cell) => cell.row === entry.row && cell.col === entry.col,
            );
            return box ? { entry, box } : null;
          })
          .filter(
            (
              value,
            ): value is {
              entry: { row: number; col: number };
              box: (typeof layout.cells)[number];
            } => value !== null,
          )
      : [];

  const gridSegments = tablixGrid(item);
  const gridSegmentCount = gridSegments.vertical.length + gridSegments.horizontal.length;
  const gridRef = useRef<Konva.Group | null>(null);
  useEffect(() => {
    const group = gridRef.current;
    if (!group) return;
    if (gridSegmentCount < GRID_CACHE_MIN_SEGMENTS) {
      group.clearCache();
      return;
    }
    group.cache({ pixelRatio: 2 });
    group.getLayer()?.batchDraw();
  }, [item.id, gridSegmentCount, totalWidth, totalHeight]);
  const grid: ReactNode[] = [
    ...gridSegments.vertical.map((segment) => (
      <Line
        key={`v-${segment.fixed}-${segment.from}-${segment.to}`}
        name="tablix-grid"
        points={[
          segment.fixed * PX_PER_CM,
          segment.from * PX_PER_CM,
          segment.fixed * PX_PER_CM,
          segment.to * PX_PER_CM,
        ]}
        stroke="#a1a1aa"
        strokeWidth={0.75}
        strokeScaleEnabled={false}
        perfectDrawEnabled={false}
        listening={false}
      />
    )),
    ...gridSegments.horizontal.map((segment) => (
      <Line
        key={`h-${segment.fixed}-${segment.from}-${segment.to}`}
        name="tablix-grid"
        points={[
          segment.from * PX_PER_CM,
          segment.fixed * PX_PER_CM,
          segment.to * PX_PER_CM,
          segment.fixed * PX_PER_CM,
        ]}
        stroke="#a1a1aa"
        strokeWidth={0.75}
        strokeScaleEnabled={false}
        perfectDrawEnabled={false}
        listening={false}
      />
    )),
  ];

  return (
    <>
      {tablixHeaderItems(item).map((header) => (
        <ItemView
          key={header.id}
          item={header}
          onSelect={onSelect}
          draggable={false}
          originX={originX}
          originY={originY}
          cull={cull}
        />
      ))}
      {cells}
      <Group ref={gridRef}>{grid}</Group>
      {highlight ? (
        <Rect
          name="tablix-cell-highlight"
          x={highlight.x}
          y={highlight.y}
          width={highlight.width}
          height={highlight.height}
          fill="rgba(37,99,235,0.10)"
          stroke="#2563eb"
          strokeWidth={1}
          strokeScaleEnabled={false}
          listening={false}
        />
      ) : null}
      {extraHighlights.map(({ entry, box }) => (
        <Rect
          key={`extra-${entry.row}-${entry.col}`}
          name="tablix-cell-highlight"
          x={box.x * PX_PER_CM}
          y={box.y * PX_PER_CM}
          width={box.width * PX_PER_CM}
          height={box.height * PX_PER_CM}
          fill="rgba(37,99,235,0.10)"
          stroke="#2563eb"
          strokeWidth={1}
          strokeScaleEnabled={false}
          listening={false}
        />
      ))}
      <Rect
        name="tablix-border"
        width={totalWidth}
        height={totalHeight}
        fill="rgba(0,0,0,0)"
        stroke="#9ca3af"
        strokeWidth={0.5}
        perfectDrawEnabled={false}
        hitFunc={tablixBorderHit}
        onClick={(event) => {
          if (isSecondaryClick(event)) return;
          event.cancelBubble = true;
          onSelect?.(item.id);
        }}
        onTap={(event) => {
          if (isSecondaryClick(event)) return;
          event.cancelBubble = true;
          onSelect?.(item.id);
        }}
      />
    </>
  );
}

function tablixBorderHit(context: Konva.Context, shape: Konva.Shape): void {
  const width = shape.width();
  const height = shape.height();
  const outside = 4;
  const inside = 1;
  context.beginPath();
  context.rect(-outside, -outside, width + outside * 2, outside + inside);
  context.rect(-outside, height - inside, width + outside * 2, outside + inside);
  context.rect(-outside, 0, outside + inside, height);
  context.rect(width - inside, 0, outside + inside, height);
  context.closePath();
  context.fillStrokeShape(shape);
}
