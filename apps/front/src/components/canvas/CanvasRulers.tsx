import type { ProjectionDto } from '@rdlc-designer/contracts';
import { useT } from '@rdlc-designer/i18n/react';
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { pageRulerSegments } from '@/lib/pageResize';
import { Ruler, type RulerMark } from './Ruler';
import type { ZoomPreviewSource } from './useWheelZoom';
import { CANVAS_PADDING_PX, RULER_PX } from './geometry';

export function CanvasRulers({
  projection,
  zoom,
  widthPx,
  heightPx,
  rulerMarks,
  preview,
  viewportRef,
}: {
  projection: ProjectionDto;
  zoom: number;
  widthPx: number;
  heightPx: number;
  rulerMarks: (axis: 'x' | 'y') => RulerMark[];
  preview: ZoomPreviewSource;
  viewportRef: RefObject<HTMLDivElement | null>;
}): ReactNode {
  const t = useT();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const cornerRef = useRef<HTMLDivElement | null>(null);
  const verticalRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const follow = (): void => {
      const row = rowRef.current;
      const corner = cornerRef.current;
      const vertical = verticalRef.current;
      const paper = row?.parentElement;
      const viewport = viewportRef.current;
      if (!row || !corner || !vertical || !paper || !viewport) return;
      row.style.transform = '';
      corner.style.transform = '';
      vertical.style.transform = '';
      const current = preview.get();
      if (!current) return;
      const paperBox = paper.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const dy =
        Math.max(view.top, paperBox.top + current.shiftY) - row.getBoundingClientRect().top;
      const dx =
        Math.max(view.left, paperBox.left + current.shiftX) - vertical.getBoundingClientRect().left;
      row.style.transform = `translateY(${dy}px)`;
      corner.style.transform = `translateX(${dx}px)`;
      vertical.style.transform = `translateX(${dx}px)`;
    };
    follow();
    return preview.subscribe(follow);
  }, [preview, viewportRef]);

  return (
    <>
      <div
        ref={rowRef}
        data-rdlc-ruler-row=""
        className="sticky z-20 flex shadow-[0_1px_3px_rgb(0_0_0/0.2)]"
        style={{ top: -CANVAS_PADDING_PX, width: RULER_PX + widthPx, height: RULER_PX }}
      >
        <div
          ref={cornerRef}
          className="sticky z-10 shrink-0 border-b border-r border-ruler-edge bg-ruler"
          style={{ left: -CANVAS_PADDING_PX, width: RULER_PX, height: RULER_PX }}
        />
        <Ruler
          orientation="horizontal"
          zoom={zoom}
          lengthPx={widthPx}
          marks={rulerMarks('x')}
          segments={pageRulerSegments(projection.page, 'x', t)}
          preview={preview}
          viewportRef={viewportRef}
        />
      </div>
      <div
        ref={verticalRef}
        className="sticky z-10 shadow-[1px_0_3px_rgb(0_0_0/0.2)]"
        style={{ left: -CANVAS_PADDING_PX, width: RULER_PX, height: heightPx }}
      >
        <Ruler
          orientation="vertical"
          zoom={zoom}
          lengthPx={heightPx}
          marks={rulerMarks('y')}
          segments={pageRulerSegments(projection.page, 'y', t)}
          preview={preview}
          viewportRef={viewportRef}
        />
      </div>
    </>
  );
}
