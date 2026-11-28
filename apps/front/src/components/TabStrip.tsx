import { useT } from '@rdlc-designer/i18n/react';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  dropTargetIndex,
  focusTargetIndex,
  moveAnnouncement,
  moveTargetIndex,
} from '@/lib/tabNavigation';
import type { CloseScope } from '@/lib/workspace';
import { fileBasename } from '@/lib/windowTitle';
import { TabEntry } from './TabEntry';
import { TabOverflowMenu } from './TabOverflowMenu';

export interface TabStripItem {
  sessionId: string;
  path: string;
  dirty: boolean;
  conflict: string | null;
}

export interface TabStripProps {
  tabs: readonly TabStripItem[];
  activeSessionId: string | null;
  onActivate: (sessionId: string) => void;
  onMove: (sessionId: string, toIndex: number) => void;
  onClose: (sessionId: string) => void;
  onCloseMany: (scope: CloseScope, sessionId: string) => void;
}

function revealTab(element: HTMLElement): void {
  (element.parentElement ?? element).scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

export function TabStrip({
  tabs,
  activeSessionId,
  onActivate,
  onMove,
  onClose,
  onCloseMany,
}: TabStripProps): ReactNode {
  const t = useT();

  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [overflowing, setOverflowing] = useState(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef(new Map<string, HTMLDivElement>());

  const tabsSignature = tabs
    .map((tab) => `${tab.sessionId}:${tab.dirty ? 1 : 0}:${tab.conflict ? 1 : 0}`)
    .join('|');

  const announce = (message: string): void => {
    setLiveMessage((current) => (current === message ? `${message}\u200B` : message));
  };

  const focusTab = (sessionId: string): void => {
    const element = tabRefs.current.get(sessionId);
    if (!element) return;
    element.focus();
    revealTab(element);
  };

  const registerTab = (sessionId: string, element: HTMLDivElement | null): void => {
    if (element) tabRefs.current.set(sessionId, element);
    else tabRefs.current.delete(sessionId);
  };

  useEffect(() => {
    if (activeSessionId === null) return;
    const element = tabRefs.current.get(activeSessionId);
    if (element) revealTab(element);
  }, [activeSessionId, tabsSignature, overflowing]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = (): void => setOverflowing(scroller.scrollWidth > scroller.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [tabsSignature, activeSessionId]);

  const slotFor = (event: DragEvent<HTMLElement>, index: number): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left + rect.width / 2 ? index : index + 1;
  };

  const endDrag = (): void => {
    setDragId(null);
    setDrop(null);
  };

  const commitDrop = (): void => {
    if (dragId !== null && drop !== null) {
      const from = tabs.findIndex((tab) => tab.sessionId === dragId);
      const moved = from < 0 ? undefined : tabs[from];
      if (moved) {
        const target = dropTargetIndex(from, drop);
        onMove(dragId, target);
        announce(moveAnnouncement(fileBasename(moved.path), target, tabs.length, t));
      }
    }
    endDrag();
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, sessionId: string): void => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', sessionId);
    setDragId(sessionId);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number): void => {
    if (dragId === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const slot = slotFor(event, index);
    if (slot !== drop) setDrop(slot);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    if (dragId === null) return;
    event.preventDefault();
    commitDrop();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number): void => {
    const tab = tabs[index];
    if (!tab) return;
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate(tab.sessionId);
      return;
    }
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const target = moveTargetIndex(index, event.key === 'ArrowLeft' ? -1 : 1, tabs.length);
      onMove(tab.sessionId, target);
      announce(moveAnnouncement(fileBasename(tab.path), target, tabs.length, t));
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = focusTargetIndex(index, tabs.length, event.key);
    const targetTab = target === null ? undefined : tabs[target];
    if (!targetTab) return;
    event.preventDefault();
    onActivate(targetTab.sessionId);
    focusTab(targetTab.sessionId);
  };

  const from = dragId === null ? -1 : tabs.findIndex((entry) => entry.sessionId === dragId);
  const hasSaved = tabs.some((entry) => !entry.dirty);

  return (
    <div data-testid="tab-strip" className="flex items-stretch border-b bg-tabstrip">
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={t('app.tabs.listLabel')}
        className="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto px-1 pt-1"
      >
        {tabs.map((tab, index) => {
          const markBefore = drop === index && drop !== from && drop !== from + 1;
          const markAfter =
            drop === tabs.length && index === tabs.length - 1 && drop !== from && drop !== from + 1;
          return (
            <TabEntry
              key={tab.sessionId}
              tab={tab}
              index={index}
              tabCount={tabs.length}
              active={tab.sessionId === activeSessionId}
              dragging={dragId === tab.sessionId}
              dropMark={markBefore ? 'before' : markAfter ? 'after' : undefined}
              hasSaved={hasSaved}
              registerElement={registerTab}
              onActivate={onActivate}
              onClose={onClose}
              onCloseMany={onCloseMany}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onDragEnd={endDrag}
              onKeyDown={handleKeyDown}
            />
          );
        })}
      </div>
      {overflowing ? (
        <TabOverflowMenu tabs={tabs} activeSessionId={activeSessionId} onActivate={onActivate} />
      ) : null}
      <span aria-live="polite" className="sr-only">
        {liveMessage}
      </span>
    </div>
  );
}
