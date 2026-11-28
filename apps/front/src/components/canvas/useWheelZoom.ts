import type Konva from 'konva';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { clampZoom, roundZoom } from '@/lib/zoom';
import { RULER_PX } from './geometry';
import { scrollDeltaToKeepAnchor, zoomAnchorAt, type ZoomAnchor } from './zoomAnchor';

export interface ZoomPreview {
  zoom: number;
  shiftX: number;
  shiftY: number;
}

export interface ZoomPreviewSource {
  get(): ZoomPreview | null;
  subscribe(listener: () => void): () => void;
}

interface ZoomPreviewStore extends ZoomPreviewSource {
  set(preview: ZoomPreview | null): void;
}

function createZoomPreviewStore(): ZoomPreviewStore {
  let current: ZoomPreview | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (preview) => {
      if (preview === current) return;
      current = preview;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useWheelZoom({
  zoom,
  onZoomChange,
  scrollRef,
}: {
  zoom: number;
  onZoomChange: ((zoom: number) => void) | undefined;
  scrollRef: RefObject<HTMLDivElement | null>;
}): {
  paperRef: RefObject<HTMLDivElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
  preview: ZoomPreviewSource;
  handleWheel: (event: Konva.KonvaEventObject<WheelEvent>) => void;
} {
  const paperRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [preview] = useState(createZoomPreviewStore);
  const wheelTargetRef = useRef<number | null>(null);
  const wheelTimerRef = useRef(0);
  const onZoomChangeRef = useRef(onZoomChange);
  useLayoutEffect(() => {
    onZoomChangeRef.current = onZoomChange;
  });
  const anchorRef = useRef<ZoomAnchor | null>(null);
  useLayoutEffect(() => {
    wheelTargetRef.current = null;
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = '';
    preview.set(null);
    const anchor = anchorRef.current;
    anchorRef.current = null;
    const paper = paperRef.current;
    const container = scrollRef.current;
    if (!anchor || !paper || !container) return;
    const { dx, dy } = scrollDeltaToKeepAnchor(paper.getBoundingClientRect(), anchor, zoom);
    container.scrollLeft += dx;
    container.scrollTop += dy;
  }, [zoom, scrollRef, preview]);
  useEffect(
    () => () => {
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    },
    [],
  );
  const handleWheel = (event: Konva.KonvaEventObject<WheelEvent>): void => {
    if (!onZoomChange) return;
    const { ctrlKey, metaKey, deltaY } = event.evt;
    if (!ctrlKey && !metaKey) return;
    event.evt.preventDefault();
    const paper = paperRef.current;
    if (wheelTargetRef.current === null && paper) {
      anchorRef.current = zoomAnchorAt(paper.getBoundingClientRect(), event.evt, zoom);
    }
    const base = wheelTargetRef.current ?? zoom;
    const target = roundZoom(clampZoom(base * (deltaY > 0 ? 1 / 1.1 : 1.1)));
    wheelTargetRef.current = target;
    const anchor = anchorRef.current;
    const sheet = sheetRef.current;
    if (sheet && anchor) {
      const scale = target / zoom;
      sheet.style.transformOrigin = `${anchor.originX - sheet.offsetLeft}px ${anchor.originY - sheet.offsetTop}px`;
      sheet.style.transform = `scale(${scale})`;
      preview.set({
        zoom: target,
        shiftX: (anchor.originX - RULER_PX) * (1 - scale),
        shiftY: (anchor.originY - RULER_PX) * (1 - scale),
      });
    }
    window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      wheelTimerRef.current = 0;
      const confirmed = wheelTargetRef.current;
      if (confirmed === null) return;
      if (confirmed === zoom) {
        wheelTargetRef.current = null;
        anchorRef.current = null;
        if (sheetRef.current) sheetRef.current.style.transform = '';
        preview.set(null);
      } else onZoomChangeRef.current?.(confirmed);
    }, 120);
  };

  return { paperRef, sheetRef, preview, handleWheel };
}
