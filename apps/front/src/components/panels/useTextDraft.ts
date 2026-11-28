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

/**
 * Un cambio del bloque inferior. `key` agrupa las teclas seguidas de un mismo
 * campo en un solo paso de deshacer; sin ella cada cambio es un paso.
 */
export type ChangeParagraphs = (
  update: (current: ParagraphDto[]) => ParagraphDto[],
  key?: string,
) => void;

export interface TextDraft {
  paragraphs: ParagraphDto[];
  text: string;
  /** Párrafo en el que está el cursor (el bloque de abajo). */
  active: number;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  runListRef: RefObject<HTMLDivElement | null>;
  /** Editores del valor de los runs del párrafo activo, por índice de run. */
  valueEditorsRef: RefObject<Map<number, ExpressionEditorHandle>>;
  changeText: (next: string) => void;
  changeParagraphs: ChangeParagraphs;
  onUndoRedoKey: (event: KeyboardEvent) => void;
  syncActive: () => void;
  onDocumentMouseUp: () => void;
  insertExpression: () => void;
  addParagraph: () => void;
}

/**
 * Borrador del editor de texto: el textarea y los bloques son dos vistas del
 * mismo documento, con un solo historial, y aquí vive también a dónde va el
 * cursor o el foco después de cada cambio.
 */
export function useTextDraft(item: TextboxDto): TextDraft {
  // Borrador propio: se monta con el textbox abierto (nada de resincronizar). El
  // textarea y los bloques son dos vistas del mismo documento y comparten **un**
  // historial de deshacer/rehacer (Ctrl+Z / Ctrl+Mayús+Z / Ctrl+Y, ver `onUndoRedoKey`).
  const [history, setHistory] = useState<DraftHistory>(() =>
    createHistory({
      paragraphs: clone(item.paragraphs),
      text: paragraphsToText(item.paragraphs),
    }),
  );
  const { paragraphs, text } = history.present;
  /** Párrafo en el que está el cursor (el bloque de abajo). */
  const [active, setActive] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  /** Cursor que el textarea recupera tras un deshacer/rehacer (React reescribe el valor y lo manda al final). */
  const pendingCaretRef = useRef<number | null>(null);
  const emptyMarker = `${EXPRESSION_OPEN}=${EXPRESSION_CLOSE}`;
  /** Último caret del textarea: da el sentido del movimiento al saltar una expresión. */
  const lastCaretRef = useRef(0);
  /** Editores del valor de los runs del párrafo activo, por índice de run. */
  const valueEditorsRef = useRef(new Map<number, ExpressionEditorHandle>());
  /** Foco pedido para el valor de un run (`seq` repite la petición del mismo run). */
  const [runFocus, setRunFocus] = useState<{ run: number; seq: number } | null>(null);
  const runListRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  }, [history]);

  // Tras el render que monta los runs del párrafo pedido: a la vista y foco
  // (si Monaco aún carga, el editor lo toma al terminar).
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

  /**
   * El textarea manda: reconstruye los párrafos conservando formato/etiqueta.
   * Las expresiones no se editan aquí (`protectMarkers`): tocar un trozo de una
   * la quita entera, en un paso de deshacer propio, y escribir dentro va detrás.
   */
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

  /**
   * Un cambio del bloque inferior se refleja en el textarea. `key` agrupa las
   * teclas seguidas de un mismo campo en un solo paso de deshacer; sin ella
   * (botones) cada cambio es un paso.
   */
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

  /** Deshacer/rehacer del borrador completo: el cursor del textarea sigue al cambio. */
  const stepHistory = (direction: 'undo' | 'redo'): void => {
    const next = direction === 'undo' ? undoHistory(history) : redoHistory(history);
    if (next === history) return;
    const area = textareaRef.current;
    setHistory(next);
    if (area && document.activeElement === area) {
      const mapped = mapCaret(text, next.present.text, area.selectionStart);
      // Nunca dentro de una expresión: a su final.
      const caret = markerSpanAt(next.present.text, mapped)?.end ?? mapped;
      pendingCaretRef.current = caret;
      lastCaretRef.current = caret;
      setActive(paragraphIndexAt(next.present.text, caret));
    } else {
      setActive((current) => Math.max(0, Math.min(current, next.present.paragraphs.length - 1)));
    }
  };

  /**
   * Ctrl+Z deshace, Ctrl+Mayús+Z / Ctrl+Y rehacen, estés donde estés del
   * diálogo (textarea, Monaco, botones). En **captura**: Monaco y el textarea
   * tienen su propio historial y, si manejaran la tecla, deshacerían solo lo
   * suyo y en otro orden. El buscador de Monaco conserva el suyo.
   */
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

  /** Lleva el foco al valor del run `run` del párrafo `paragraph` (el bloque de abajo). */
  const focusRun = (paragraph: number, run: number): void => {
    setActive(paragraph);
    setRunFocus((current) => ({ run, seq: (current?.seq ?? 0) + 1 }));
  };

  /**
   * Cursor del textarea → párrafo activo. El caret no se queda dentro de una
   * expresión: salta a su borde en el sentido en que se movía (una flecha la
   * cruza entera).
   */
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

  /** Un clic en una expresión la edita en su fragmento, abajo: aquí no se edita. */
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
    // Al volver al textarea, el caret queda detrás de la expresión.
    area.setSelectionRange(hit.span.end, hit.span.end);
    lastCaretRef.current = hit.span.end;
    focusRun(hit.paragraph, hit.run);
  };

  /**
   * Inserta una expresión vacía en la posición del cursor y lleva el foco a su
   * fragmento, abajo, para escribirla (en el textarea no se edita).
   */
  const insertExpression = (): void => {
    const area = textareaRef.current;
    if (!area) return;
    // Sin selección y dentro de un `⟨…⟩`, va detrás: partirlo rompería su run.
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
    // Sin clave de ráfaga: insertar una expresión es un paso propio.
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

/** Copia profunda de los párrafos (el borrador no comparte referencias). */
function clone(paragraphs: ParagraphDto[]): ParagraphDto[] {
  return paragraphs.map((paragraph) => ({
    runs: paragraph.runs.map((run) => ({
      ...run,
      style: run.style ? { ...run.style } : undefined,
    })),
    style: paragraph.style ? { ...paragraph.style } : undefined,
  }));
}
