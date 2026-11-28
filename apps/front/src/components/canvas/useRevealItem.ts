import { useEffect, useRef, type RefObject } from 'react';
import type { PaperLayout } from './bands';
import { scrollToItem } from './canvasHit';

export function useRevealItem({
  scrollRef,
  bands,
  reveal,
  zoom,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  bands: PaperLayout['bands'];
  reveal: { id: string; nonce: number } | null | undefined;
  zoom: number;
}): (id: string) => void {
  const bandsRef = useRef(bands);
  useEffect(() => {
    bandsRef.current = bands;
  });

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !reveal) return;
    scrollToItem(container, bandsRef.current, reveal.id, zoom);
  }, [reveal, zoom, scrollRef]);

  return (id: string): void => {
    const container = scrollRef.current;
    if (container) scrollToItem(container, bandsRef.current, id, zoom);
  };
}
