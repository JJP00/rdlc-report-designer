import type Konva from 'konva';
import { forwardRef, useEffect, useImperativeHandle, useRef, type ReactNode } from 'react';
import { Group, Line, Rect, Text as KonvaText } from 'react-konva';
import { useT } from '@rdlc-designer/i18n/react';
import { toCm } from '@/lib/projection';
import { bandHeightFrom, formatCm, sectionWidthFrom } from '@/lib/pageResize';
import { TEST_HOOKS_ENABLED } from '@/lib/testHooks';
import type { PaperLayout } from './bands';
import { PX_PER_CM, toPx } from './geometry';

export type PageRegion = 'pageHeader' | 'pageFooter' | 'body';

export interface PageResizeHandle {
  showPreview: (orientation: 'horizontal' | 'vertical', position: number, label: string) => void;
  showMarginPreview: (orientation: 'horizontal' | 'vertical', cm: number, label: string) => void;
  hidePreview: () => void;
  showHint: (
    orientation: 'horizontal' | 'vertical',
    position: number,
    label: string,
    along: number,
  ) => void;
  hideHint: () => void;
}

export interface PageResizeZonesProps {
  layout: PaperLayout;
  zoom: number;
  onResizeRegion?: (region: PageRegion, cm: number) => void;
  onResizeSectionWidth?: (cm: number) => void;
  sectionMinCm?: number;
  bandMinCm?: { header: number; body: number; footer: number };
  onPreview: (orientation: 'horizontal' | 'vertical', position: number, label: string) => void;
  onPreviewEnd: () => void;
  variant?: 'zones' | 'grips';
  onHint?: (
    orientation: 'horizontal' | 'vertical',
    position: number,
    label: string,
    along: number,
  ) => void;
  onHintEnd?: () => void;
}

const ZONE_PX = 8;
const GRIP_LONG_PX = 28;
const GRIP_MIN_PX = 14;
const GRIP_SHORT_PX = 6;
const GRIP_HIT_PAD_PX = 6;
const GRIP_FILL = '#64748b';
const GRIP_HOVER = '#2563eb';
const BADGE_PX = 74;
const BADGE_PADDING_PX = 16;
const NO_POINTS = [0, 0, 0, 0];
const LABEL_FONT_PX = 10;

export function PageResizeZones({
  layout,
  zoom,
  onResizeRegion,
  onResizeSectionWidth,
  sectionMinCm,
  bandMinCm,
  onPreview,
  onPreviewEnd,
  variant = 'zones',
  onHint,
  onHintEnd,
}: PageResizeZonesProps): ReactNode {
  const t = useT();
  const groupRef = useRef<Konva.Group | null>(null);

  const header = layout.bands.find((band) => band.key === 'header');
  const body = layout.bands.find((band) => band.key === 'body');
  const footer = layout.bands.find((band) => band.key === 'footer');

  useEffect(() => {
    if (!TEST_HOOKS_ENABLED || variant !== 'zones') return;
    const stage = groupRef.current?.getStage();
    const container = stage?.container().getBoundingClientRect();
    const offsetX = stage?.x() ?? 0;
    const offsetY = stage?.y() ?? 0;
    const headerBand = layout.bands.find((band) => band.key === 'header');
    const bodyBand = layout.bands.find((band) => band.key === 'body');
    const footerBand = layout.bands.find((band) => band.key === 'footer');
    if (!container || !headerBand || !bodyBand || !footerBand) return;
    const headerEnd = headerBand.y + toPx(headerBand.region.height);
    const bodyEnd = bodyBand.y + toPx(bodyBand.region.height);
    const footerEnd = footerBand.visible
      ? footerBand.y + toPx(footerBand.region.height)
      : headerEnd;
    const right = layout.marginLeft + layout.reportWidth;
    const bottom = Math.max(headerEnd, bodyEnd, footerBand.y, footerEnd);
    const at = (x: number, y: number): { x: number; y: number } => ({
      x: container.left + offsetX + x * zoom,
      y: container.top + offsetY + y * zoom,
    });
    const centerX = layout.marginLeft + layout.reportWidth / 2;
    (
      window as Window & {
        __rdlcPageResize?: Record<string, { x: number; y: number }>;
      }
    ).__rdlcPageResize = {
      header: at(centerX, headerEnd),
      body: at(centerX, bodyEnd),
      footer: at(centerX, footerBand.y),
      section: at(right, (layout.marginTop + bottom) / 2),
    };
  });

  if (!header || !body || !footer) return null;

  const headerBottom = header.y + toPx(header.region.height);
  const bodyBottom = body.y + toPx(body.region.height);
  const footerBase = footer.y + toPx(footer.region.height);
  const reportRight = layout.marginLeft + layout.reportWidth;
  const reportBottom = Math.max(headerBottom, bodyBottom, footer.visible ? footerBase : 0);

  const headerCm = toCm(header.region.height);
  const bodyCm = toCm(body.region.height);
  const footerCm = toCm(footer.region.height);
  const sectionCm = layout.reportWidth / PX_PER_CM;
  const sheetWidthCm = layout.sheetWidth / PX_PER_CM;

  const previewBand = (originY: number, heightCm: number): void =>
    onPreview('horizontal', originY + heightCm * PX_PER_CM, formatCm(heightCm));

  const previewSection = (widthCm: number): void =>
    onPreview('vertical', layout.marginLeft + widthCm * PX_PER_CM, formatCm(widthCm));

  const placeGrip = (
    strips: { start: number; size: number }[],
    fallback: number,
  ): { center: number; longPx: number } => {
    for (const strip of strips) {
      const roomPx = strip.size * zoom - 4;
      if (roomPx >= GRIP_MIN_PX) {
        return { center: strip.start + strip.size / 2, longPx: Math.min(GRIP_LONG_PX, roomPx) };
      }
    }
    return { center: fallback + (GRIP_LONG_PX / 2 + 4) / zoom, longPx: GRIP_LONG_PX };
  };
  const across = placeGrip(
    [
      { start: 0, size: layout.marginLeft },
      { start: reportRight, size: layout.sheetWidth - reportRight },
    ],
    layout.marginLeft,
  );
  const down = placeGrip(
    [
      { start: 0, size: layout.marginTop },
      { start: reportBottom, size: layout.sheetHeight - reportBottom },
    ],
    layout.marginTop,
  );
  const afterGrip = (grip: { center: number; longPx: number }): number =>
    grip.center + (grip.longPx / 2 + 6) / zoom;
  const hint = (key: 'header' | 'body' | 'footer' | 'section', cm: number): string =>
    t('canvas.pageResize.hint', { label: t(`canvas.pageResize.${key}`), size: formatCm(cm) });
  const zone = {
    zoom,
    variant,
    ...(onHint ? { onHint } : {}),
    ...(onHintEnd ? { onHintEnd } : {}),
    onPreviewEnd,
  };

  return (
    <Group ref={groupRef}>
      {onResizeRegion && (variant === 'zones' || header.visible) ? (
        <PageResizeZone
          {...zone}
          name="page-resize-header"
          x={0}
          y={headerBottom}
          length={layout.sheetWidth}
          grip={{ x: across.center, y: headerBottom }}
          gripLongPx={across.longPx}
          hint={hint('header', headerCm)}
          hintAlong={afterGrip(across)}
          onPreviewMove={(delta, shift) => {
            const heightCm = bandHeightFrom(
              headerCm,
              delta,
              bandMinCm?.header ?? 0,
              snapStep(shift),
            );
            previewBand(header.y, heightCm);
          }}
          onDragged={(delta, shift) =>
            onResizeRegion(
              'pageHeader',
              bandHeightFrom(headerCm, delta, bandMinCm?.header ?? 0, snapStep(shift)),
            )
          }
        />
      ) : null}

      {onResizeRegion ? (
        <PageResizeZone
          {...zone}
          name="page-resize-body"
          x={0}
          y={bodyBottom}
          length={layout.sheetWidth}
          grip={{ x: across.center, y: bodyBottom }}
          gripLongPx={across.longPx}
          hint={hint('body', bodyCm)}
          hintAlong={afterGrip(across)}
          onPreviewMove={(delta, shift) => {
            const heightCm = bandHeightFrom(bodyCm, delta, bandMinCm?.body ?? 0, snapStep(shift));
            previewBand(body.y, heightCm);
          }}
          onDragged={(delta, shift) =>
            onResizeRegion(
              'body',
              bandHeightFrom(bodyCm, delta, bandMinCm?.body ?? 0, snapStep(shift)),
            )
          }
        />
      ) : null}

      {onResizeRegion && (variant === 'zones' || footer.visible) ? (
        <PageResizeZone
          {...zone}
          name="page-resize-footer"
          x={0}
          y={footer.y}
          length={layout.sheetWidth}
          grip={{ x: across.center, y: footer.y }}
          gripLongPx={across.longPx}
          hint={hint('footer', footerCm)}
          hintAlong={afterGrip(across)}
          onPreviewMove={(delta, shift) => {
            const heightCm = bandHeightFrom(
              footerCm,
              -delta,
              bandMinCm?.footer ?? 0,
              snapStep(shift),
            );
            onPreview('horizontal', footerBase - heightCm * PX_PER_CM, formatCm(heightCm));
          }}
          onDragged={(delta, shift) =>
            onResizeRegion(
              'pageFooter',
              bandHeightFrom(footerCm, -delta, bandMinCm?.footer ?? 0, snapStep(shift)),
            )
          }
        />
      ) : null}

      {onResizeSectionWidth ? (
        <PageResizeZone
          {...zone}
          name="page-resize-section"
          vertical
          x={reportRight}
          y={layout.marginTop}
          length={Math.max(reportBottom - layout.marginTop, ZONE_PX)}
          grip={{ x: reportRight, y: down.center }}
          gripLongPx={down.longPx}
          hint={hint('section', sectionCm)}
          hintAlong={afterGrip(down)}
          onPreviewMove={(delta, shift) => {
            const widthCm = sectionWidthFrom(
              sectionCm,
              delta,
              sheetWidthCm,
              sectionMinCm,
              snapStep(shift),
            );
            previewSection(widthCm);
          }}
          onDragged={(delta, shift) =>
            onResizeSectionWidth(
              sectionWidthFrom(sectionCm, delta, sheetWidthCm, sectionMinCm, snapStep(shift)),
            )
          }
        />
      ) : null}
    </Group>
  );
}

interface GuideNodes {
  group: Konva.Group;
  line: Konva.Line;
  badge: Konva.Rect;
  text: Konva.Text;
}

export const PageResizePreview = forwardRef<
  PageResizeHandle,
  { layout: PaperLayout; zoom: number }
>(function PageResizePreview({ layout, zoom }, ref): ReactNode {
  const previewGroup = useRef<Konva.Group | null>(null);
  const previewLine = useRef<Konva.Line | null>(null);
  const previewBadge = useRef<Konva.Rect | null>(null);
  const previewText = useRef<Konva.Text | null>(null);
  const hintGroup = useRef<Konva.Group | null>(null);
  const hintLine = useRef<Konva.Line | null>(null);
  const hintBadge = useRef<Konva.Rect | null>(null);
  const hintText = useRef<Konva.Text | null>(null);

  const nodes = (kind: 'preview' | 'hint'): GuideNodes | null => {
    const group = (kind === 'preview' ? previewGroup : hintGroup).current;
    const line = (kind === 'preview' ? previewLine : hintLine).current;
    const badge = (kind === 'preview' ? previewBadge : hintBadge).current;
    const text = (kind === 'preview' ? previewText : hintText).current;
    return group && line && badge && text ? { group, line, badge, text } : null;
  };

  const draw = (
    guide: GuideNodes,
    orientation: 'horizontal' | 'vertical',
    position: number,
    label: string,
    along: number,
  ): void => {
    const { group, line, badge, text } = guide;
    const badgeHeight = 16 / zoom;
    const gap = 6 / zoom;
    text.fontSize(LABEL_FONT_PX / zoom);
    const textPx = text.measureSize(label).width * zoom;
    const badgeWidth = Math.max(BADGE_PX, textPx + BADGE_PADDING_PX) / zoom;
    const placeBadge = (x: number, y: number): void => {
      badge.setAttrs({ x, y, width: badgeWidth, height: badgeHeight });
      text.setAttrs({ x, y, width: badgeWidth, height: badgeHeight, text: label });
    };

    if (orientation === 'horizontal') {
      line.setAttrs({ points: [0, position, layout.sheetWidth, position] });
      const above = position - badgeHeight - gap;
      const x = Math.min(along, Math.max(gap, layout.sheetWidth - badgeWidth - gap));
      placeBadge(x, above < gap ? position + gap : above);
    } else {
      line.setAttrs({ points: [position, 0, position, layout.sheetHeight] });
      const right = position + gap;
      const badgeX =
        right + badgeWidth <= layout.sheetWidth - gap
          ? right
          : Math.max(gap, position - badgeWidth - gap);
      placeBadge(badgeX, Math.min(along, Math.max(gap, layout.sheetHeight - badgeHeight - gap)));
    }
    group.visible(true);
    group.getLayer()?.batchDraw();
  };

  const hide = (kind: 'preview' | 'hint'): void => {
    const group = (kind === 'preview' ? previewGroup : hintGroup).current;
    group?.visible(false);
    group?.getLayer()?.batchDraw();
  };

  const showPreview = (
    orientation: 'horizontal' | 'vertical',
    position: number,
    label: string,
  ): void => {
    const guide = nodes('preview');
    if (!guide) return;
    hide('hint');
    draw(guide, orientation, position, label, 6 / zoom);
  };

  useImperativeHandle(ref, () => ({
    showPreview,
    showMarginPreview: (orientation, cm, label) => showPreview(orientation, cm * PX_PER_CM, label),
    hidePreview: () => hide('preview'),
    showHint: (orientation, position, label, along) => {
      const guide = nodes('hint');
      if (guide) draw(guide, orientation, position, label, along);
    },
    hideHint: () => hide('hint'),
  }));

  return (
    <Group listening={false}>
      <Group ref={hintGroup} name="page-resize-hint" visible={false} listening={false}>
        <Line
          ref={hintLine}
          name="page-resize-hint-line"
          points={NO_POINTS}
          stroke="#2563eb"
          strokeWidth={2}
          opacity={0.7}
          strokeScaleEnabled={false}
        />
        <Rect
          ref={hintBadge}
          name="page-resize-hint-badge"
          width={BADGE_PX}
          height={16}
          fill="#1e293b"
          cornerRadius={3}
        />
        <KonvaText
          ref={hintText}
          name="page-resize-hint-label"
          width={BADGE_PX}
          height={16}
          align="center"
          verticalAlign="middle"
          fontSize={10}
          fill="#ffffff"
        />
      </Group>
      <Group ref={previewGroup} name="page-resize-preview" visible={false} listening={false}>
        <Line
          ref={previewLine}
          name="page-resize-line"
          points={NO_POINTS}
          stroke="#2563eb"
          strokeWidth={1.5}
          dash={[5, 4]}
          strokeScaleEnabled={false}
        />
        <Rect
          ref={previewBadge}
          name="page-resize-badge"
          width={BADGE_PX}
          height={16}
          fill="#2563eb"
          cornerRadius={3}
        />
        <KonvaText
          ref={previewText}
          name="page-resize-label"
          width={BADGE_PX}
          height={16}
          align="center"
          verticalAlign="middle"
          fontSize={10}
          fontStyle="bold"
          fill="#ffffff"
        />
      </Group>
    </Group>
  );
});

function snapStep(shift: boolean): number {
  return shift ? 0 : 0.1;
}

function lockToEdgeAxis(vertical: boolean) {
  return function (this: Konva.Node, pos: Konva.Vector2d): Konva.Vector2d {
    const current = this.absolutePosition();
    return vertical ? { x: pos.x, y: current.y } : { x: current.x, y: pos.y };
  };
}

function PageResizeZone({
  name,
  vertical = false,
  x,
  y,
  length,
  zoom,
  variant,
  grip,
  gripLongPx,
  hint,
  hintAlong,
  onHint,
  onHintEnd,
  onPreviewMove,
  onDragged,
  onPreviewEnd,
}: {
  name: string;
  vertical?: boolean;
  x: number;
  y: number;
  length: number;
  zoom: number;
  variant: 'zones' | 'grips';
  grip: { x: number; y: number };
  gripLongPx: number;
  hint: string;
  hintAlong: number;
  onHint?: PageResizeZonesProps['onHint'];
  onHintEnd?: () => void;
  onPreviewMove: (deltaCm: number, shift: boolean) => void;
  onDragged: (deltaCm: number, shift: boolean) => void;
  onPreviewEnd: () => void;
}): ReactNode {
  const thickness = ZONE_PX / zoom;
  const startPointer = useRef<{ x: number; y: number } | null>(null);
  const startLocal = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);

  const deltaCm = (event: Konva.KonvaEventObject<DragEvent>): number | null => {
    const pointer = event.target.getStage()?.getPointerPosition();
    const start = startPointer.current;
    if (!pointer || !start) return null;
    const scale = event.target.getStage()?.scaleX() ?? 1;
    const screenDelta = vertical ? pointer.x - start.x : pointer.y - start.y;
    return screenDelta / scale / PX_PER_CM;
  };

  const isGrip = variant === 'grips';
  const handlers = {
    onMouseEnter: (event: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = event.target.getStage();
      if (stage) stage.container().style.cursor = vertical ? 'ew-resize' : 'ns-resize';
      if (isGrip) {
        (event.target as Konva.Rect).fill(GRIP_HOVER);
        event.target.getLayer()?.batchDraw();
      }
      if (!draggingRef.current) {
        onHint?.(vertical ? 'vertical' : 'horizontal', vertical ? x : y, hint, hintAlong);
      }
    },
    onMouseLeave: (event: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = event.target.getStage();
      if (stage) stage.container().style.cursor = '';
      if (isGrip) {
        (event.target as Konva.Rect).fill(GRIP_FILL);
        event.target.getLayer()?.batchDraw();
      }
      if (!draggingRef.current) onHintEnd?.();
    },
    onMouseDown: (event: Konva.KonvaEventObject<MouseEvent>) => {
      startPointer.current = event.target.getStage()?.getPointerPosition() ?? null;
      startLocal.current = { x: event.target.x(), y: event.target.y() };
    },
    onDragStart: (event: Konva.KonvaEventObject<DragEvent>) => {
      event.cancelBubble = true;
      draggingRef.current = true;
      onHintEnd?.();
      if (!startPointer.current) {
        startPointer.current = event.target.getStage()?.getPointerPosition() ?? null;
        startLocal.current = { x: event.target.x(), y: event.target.y() };
      }
    },
    onDragMove: (event: Konva.KonvaEventObject<DragEvent>) => {
      event.cancelBubble = true;
      const delta = deltaCm(event);
      if (delta !== null) onPreviewMove(delta, event.evt.shiftKey);
    },
    onDragEnd: (event: Konva.KonvaEventObject<DragEvent>) => {
      event.cancelBubble = true;
      draggingRef.current = false;
      const delta = deltaCm(event);
      const local = startLocal.current;
      if (local) {
        event.target.x(local.x);
        event.target.y(local.y);
      }
      event.target.getLayer()?.batchDraw();
      startPointer.current = null;
      startLocal.current = null;
      onPreviewEnd();
      if (delta !== null) onDragged(delta, event.evt.shiftKey);
    },
  };

  if (isGrip) {
    const long = gripLongPx / zoom;
    const short = GRIP_SHORT_PX / zoom;
    const pad = GRIP_HIT_PAD_PX / zoom;
    const width = vertical ? short : long;
    const height = vertical ? long : short;
    return (
      <Rect
        name={`${name}-grip`}
        x={grip.x - width / 2}
        y={grip.y - height / 2}
        width={width}
        height={height}
        cornerRadius={short / 2}
        fill={GRIP_FILL}
        hitFunc={(context, shape) => {
          context.beginPath();
          context.rect(-pad, -pad, width + pad * 2, height + pad * 2);
          context.closePath();
          context.fillStrokeShape(shape);
        }}
        draggable
        dragBoundFunc={lockToEdgeAxis(vertical)}
        {...handlers}
      />
    );
  }

  return (
    <Rect
      name={name}
      x={vertical ? x - thickness / 2 : x}
      y={vertical ? y : y - thickness / 2}
      width={vertical ? thickness : length}
      height={vertical ? length : thickness}
      fill="rgba(0,0,0,0.001)"
      draggable
      {...handlers}
    />
  );
}
