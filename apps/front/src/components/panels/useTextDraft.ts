import type { ParagraphDto, TextboxDto } from '@rdlc-designer/contracts';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  commit,
  createHistory,
  mapCaret,
  redo as redoHistory,
  undo as undoHistory,
  type DraftHistory,
} from '@/lib/draftHistory';
import {
  EXPRESSION_CLOSE,
  EXPRESSION_OPEN,
  insertionPointAt,
  markerRunAt,
  markerSpanAt,
  paragraphIndexAt,
  paragraphsToText,
  protectMarkers,
  textToParagraphs,
} from '@/lib/textEditor';
import type { ExpressionEditorHandle } from './ExpressionEditor';

export type ChangeParagraphs = (
  update: (current: ParagraphDto[]) => ParagraphDto[],
  key?: string,
) => void;

export interface TextDraft {
  paragraphs: ParagraphDto[];
  text: string;
  active: number;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  runListRef: RefObject<HTMLDivElement | null>;
  valueEditorsRef: RefObject<Map<number, ExpressionEditorHandle>>;
  changeText: (next: string) => void;
  changeParagraphs: ChangeParagraphs;
  onUndoRedoKey: (event: KeyboardEvent) => void;
  syncActive: () => void;
  onDocumentMouseUp: () => void;
  insertExpression: () => void;
  addParagraph: () => void;
}

export function useTextDraft(item: TextboxDto): TextDraft {
  const [history, setHistory] = useState<DraftHistory>(() =>
    createHistory({
      paragraphs: clone(item.paragraphs),
      text: paragraphsToText(item.paragraphs),
    }),
  );
  const { paragraphs, text } = history.present;
  const [active, setActive] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const emptyMarker = `${EXPRESSION_OPEN}=${EXPRESSION_CLOSE}`;
  const lastCaretRef = useRef(0);
  const valueEditorsRef = useRef(new Map<number, ExpressionEditorHandle>());
  const [runFocus, setRunFocus] = useState<{ run: number; seq: number } | null>(null);
  const runListRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  }, [history]);

  useEffect(() => {
    if (!runFocus) return;
    runListRef.current
      ?.querySelector(`[data-rdlc-run-index="${runFocus.run}"]`)
      ?.scrollIntoView({ block: 'nearest' });
    valueEditorsRef.current.get(runFocus.run)?.focus('end');
  }, [runFocus]);

  const focusCaret = (caret: number): void => {
    requestAnimationFrame(() => {
      const area = textareaRef.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(caret, caret);
    });
  };

  const changeText = (next: string): void => {
    const area = textareaRef.current;
    const guarded = protectMarkers(text, next, area?.selectionEnd ?? next.length);
    if (guarded.changed) pendingCaretRef.current = guarded.caret;
    lastCaretRef.current = guarded.caret;
    const now = Date.now();
    setHistory((current) =>
      commit(
        current,
        {
          text: guarded.text,
          paragraphs: textToParagraphs(guarded.text, current.present.paragraphs, {
            caret: guarded.caret,
            known: item.paragraphs,
          }),
        },
        guarded.changed ? { now } : { key: 'textarea', now },
      ),
    );
  };

  const changeParagraphs = (
    update: (current: ParagraphDto[]) => ParagraphDto[],
    key?: string,
  ): void => {
    const next = update(paragraphs);
    const now = Date.now();
    setHistory((current) =>
      commit(
        current,
        { text: paragraphsToText(next), paragraphs: next },
        key === undefined ? { now } : { key, now },
      ),
    );
    setActive((current) => Math.max(0, Math.min(current, next.length - 1)));
  };

  const stepHistory = (direction: 'undo' | 'redo'): void => {
    const next = direction === 'undo' ? undoHistory(history) : redoHistory(history);
    if (next === history) return;
    const area = textareaRef.current;
    setHistory(next);
    if (area && document.activeElement === area) {
      const mapped = mapCaret(text, next.present.text, area.selectionStart);
      const caret = markerSpanAt(next.present.text, mapped)?.end ?? mapped;
      pendingCaretRef.current = caret;
      lastCaretRef.current = caret;
      setActive(paragraphIndexAt(next.present.text, caret));
    } else {
      setActive((current) => Math.max(0, Math.min(current, next.present.paragraphs.length - 1)));
    }
  };

  const onUndoRedoKey = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const isUndo = key === 'z' && !event.shiftKey;
    const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
    if (!isUndo && !isRedo) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.find-widget')) return;
    event.preventDefault();
    event.stopPropagation();
    stepHistory(isUndo ? 'undo' : 'redo');
  };

  const focusRun = (paragraph: number, run: number): void => {
    setActive(paragraph);
    setRunFocus((current) => ({ run, seq: (current?.seq ?? 0) + 1 }));
  };

  const syncActive = (): void => {
    const area = textareaRef.current;
    if (!area) return;
    let caret = area.selectionStart;
    if (area.selectionStart === area.selectionEnd) {
      const span = markerSpanAt(text, caret);
      if (span) {
        caret = caret >= lastCaretRef.current ? span.end : span.start;
        area.setSelectionRange(caret, caret);
      }
    }
    lastCaretRef.current = caret;
    setActive(paragraphIndexAt(text, caret));
  };

  const onDocumentMouseUp = (): void => {
    const area = textareaRef.current;
    if (!area) return;
    const hit =
      area.selectionStart === area.selectionEnd
        ? markerRunAt(text, area.selectionStart, paragraphs)
        : null;
    if (!hit) {
      syncActive();
      return;
    }
    area.setSelectionRange(hit.span.end, hit.span.end);
    lastCaretRef.current = hit.span.end;
    focusRun(hit.paragraph, hit.run);
  };

  const insertExpression = (): void => {
    const area = textareaRef.current;
    if (!area) return;
    const collapsed = area.selectionStart === area.selectionEnd;
    const start = collapsed ? insertionPointAt(text, area.selectionStart) : area.selectionStart;
    const end = collapsed ? start : area.selectionEnd;
    const guarded = protectMarkers(
      text,
      text.slice(0, start) + emptyMarker + text.slice(end),
      start + emptyMarker.length,
    );
    const nextParagraphs = textToParagraphs(guarded.text, paragraphs, {
      caret: guarded.caret,
      known: item.paragraphs,
    });
    const now = Date.now();
    setHistory((current) =>
      commit(current, { text: guarded.text, paragraphs: nextParagraphs }, { now }),
    );
    const caret = guarded.caret;
    pendingCaretRef.current = caret;
    lastCaretRef.current = caret;
    const hit = markerRunAt(guarded.text, caret - 1, nextParagraphs);
    if (hit) focusRun(hit.paragraph, hit.run);
    else {
      setActive(paragraphIndexAt(guarded.text, caret));
      focusCaret(caret);
    }
  };

  const addParagraph = (): void => {
    const next = [...paragraphs, { runs: [{ value: '' }] }];
    const nextText = paragraphsToText(next);
    const now = Date.now();
    setHistory((current) => commit(current, { text: nextText, paragraphs: next }, { now }));
    setActive(next.length - 1);
    focusCaret(nextText.length);
  };

  return {
    paragraphs,
    text,
    active,
    textareaRef,
    runListRef,
    valueEditorsRef,
    changeText,
    changeParagraphs,
    onUndoRedoKey,
    syncActive,
    onDocumentMouseUp,
    insertExpression,
    addParagraph,
  };
}

function clone(paragraphs: ParagraphDto[]): ParagraphDto[] {
  return paragraphs.map((paragraph) => ({
    runs: paragraph.runs.map((run) => ({
      ...run,
      style: run.style ? { ...run.style } : undefined,
    })),
    style: paragraph.style ? { ...paragraph.style } : undefined,
  }));
}
