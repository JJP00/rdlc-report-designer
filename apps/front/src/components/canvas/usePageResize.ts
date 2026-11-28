import type { PageMarginsDto, ProjectionDto } from '@rdlc-designer/contracts';
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import {
  bandContentMinCm,
  clampMargin,
  formatCm,
  marginFromPointer,
  sectionContentMinCm,
} from '@/lib/pageResize';
import { cm, toCm } from '@/lib/projection';
import type { PageResizeHandle } from './PageResizeLayer';
import type { RulerMark } from './Ruler';

const MARGIN_LABEL_KEYS = {
  left: 'canvas.margins.left',
  right: 'canvas.margins.right',
  top: 'canvas.margins.top',
  bottom: 'canvas.margins.bottom',
} as const;

type MarginSide = keyof typeof MARGIN_LABEL_KEYS;

export function usePageResize({
  projection,
  onSetPageMargins,
}: {
  projection: ProjectionDto;
  onSetPageMargins?: (margins: PageMarginsDto) => void;
}): {
  pageResizeRef: RefObject<PageResizeHandle | null>;
  rulerMarks: (axis: 'x' | 'y') => RulerMark[];
  sectionMinCm: number;
  bandMinCm: { header: number; body: number; footer: number };
} {
  const t = useT();
  const pageResizeRef = useRef<PageResizeHandle | null>(null);
  const margins = projection.page.margins;
  const sheetWidthCm = toCm(projection.page.width);
  const sheetHeightCm = toCm(projection.page.height);
  const sectionMinCm = useMemo(() => sectionContentMinCm(projection.page), [projection]);
  const bandMinCm = useMemo(
    () => ({
      header: bandContentMinCm(projection.page, 'header'),
      body: bandContentMinCm(projection.page, 'body'),
      footer: bandContentMinCm(projection.page, 'footer'),
    }),
    [projection],
  );

  const resolveMargin = useCallback(
    (side: MarginSide, pointerCm: number, shift: boolean): { margin: number; position: number } => {
      const horizontal = side === 'left' || side === 'right';
      const sheet = horizontal ? sheetWidthCm : sheetHeightCm;
      const opposite =
        side === 'left'
          ? toCm(margins.right)
          : side === 'right'
            ? toCm(margins.left)
            : side === 'top'
              ? toCm(margins.bottom)
              : toCm(margins.top);
      const start = side === 'left' || side === 'top';
      const raw = marginFromPointer(start ? 'start' : 'end', pointerCm, sheet, shift ? 0 : 0.1);
      const margin = clampMargin(raw, opposite, sheet);
      return { margin, position: start ? margin : sheet - margin };
    },
    [margins, sheetHeightCm, sheetWidthCm],
  );

  const commitMargin = useCallback(
    (side: MarginSide, pointerCm: number, shift: boolean): void => {
      if (!onSetPageMargins) return;
      const { margin } = resolveMargin(side, pointerCm, shift);
      onSetPageMargins({ ...margins, [side]: cm(margin) });
      pageResizeRef.current?.hidePreview();
    },
    [margins, onSetPageMargins, resolveMargin],
  );

  const rulerMarks = useCallback(
    (axis: 'x' | 'y'): RulerMark[] => {
      if (!onSetPageMargins) return [];
      const horizontal = axis === 'x';
      const sheet = horizontal ? sheetWidthCm : sheetHeightCm;
      const sides: MarginSide[] = horizontal ? ['left', 'right'] : ['top', 'bottom'];
      return sides.map((side) => ({
        key: `margin-${side}`,
        cm: side === 'left' || side === 'top' ? toCm(margins[side]) : sheet - toCm(margins[side]),
        label: t(MARGIN_LABEL_KEYS[side]),
        onPreview: (value, shift) => {
          const { margin, position } = resolveMargin(side, value, shift);
          pageResizeRef.current?.showMarginPreview(
            horizontal ? 'vertical' : 'horizontal',
            position,
            formatCm(margin),
          );
        },
        onCommit: (value, shift) => commitMargin(side, value, shift),
        onCancel: () => pageResizeRef.current?.hidePreview(),
      }));
    },
    [commitMargin, margins, onSetPageMargins, resolveMargin, sheetHeightCm, sheetWidthCm, t],
  );

  return { pageResizeRef, rulerMarks, sectionMinCm, bandMinCm };
}
