import { useT } from '@rdlc-designer/i18n/react';
import { TextCursorInput } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { EXPRESSION_CLOSE, EXPRESSION_OPEN, splitMarkers } from '@/lib/textEditor';
import { cn } from '@/lib/utils';
import type { TextDraft } from './useTextDraft';

/** Documento del textbox: un párrafo por línea y las expresiones entre marcadores. */
export function TextDocumentField({ draft }: { draft: TextDraft }): ReactNode {
  const t = useT();
  const { text, active, paragraphs } = draft;
  /** Capa de resaltado detrás del textarea (marcadores y párrafo activo). */
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const documentId = useId();

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <label htmlFor={documentId} className="text-xs font-semibold">
          {t('text.editor.textLabel')}
        </label>
        <Button
          variant="outline"
          size="xs"
          className="ml-auto"
          title={t('text.editor.insertAtCursorTitle')}
          onClick={draft.insertExpression}
        >
          <TextCursorInput /> {t('text.editor.insertAtCursor')}
        </Button>
      </div>
      {/* El textarea (texto transparente: caret, selección e historial) va
              sobre una copia que pinta lo que se ve: las expresiones como chips
              **sin** los `⟨ ⟩` (siguen en el valor, invisibles, delimitando el
              run) y, con varios párrafos, la línea del párrafo activo (el del
              bloque de abajo). Misma caja, fuente y ajuste de línea: la copia
              nunca desplaza un carácter respecto al caret. */}
      <div className="relative rounded-md bg-background">
        <div
          ref={mirrorRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-md border border-transparent p-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-foreground select-none [scrollbar-gutter:stable]"
        >
          <DocumentHighlights text={text} activeLine={paragraphs.length > 1 ? active : null} />
        </div>
        <textarea
          ref={draft.textareaRef}
          id={documentId}
          data-rdlc-text-document=""
          aria-label={t('text.editor.textareaAria')}
          spellCheck={false}
          className="relative block max-h-[45vh] min-h-[78px] w-full resize-y overflow-y-auto rounded-md border bg-transparent p-2 font-mono text-xs leading-5 text-transparent caret-foreground field-sizing-content selection:bg-ring/25 selection:text-transparent [scrollbar-gutter:stable]"
          value={text}
          onChange={(event) => draft.changeText(event.target.value)}
          onMouseUp={draft.onDocumentMouseUp}
          onKeyUp={draft.syncActive}
          onSelect={draft.syncActive}
          onScroll={(event) => {
            if (mirrorRef.current) mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
          }}
        />
      </div>
    </div>
  );
}

/**
 * Lo que se ve del textarea (su propio texto es transparente): un bloque por
 * línea, como el textarea parte las líneas, y los marcadores `⟨…⟩` que serán
 * runs como chips con los `⟨ ⟩` transparentes (ocupan su ancho: el caret no se
 * desfasa). `activeLine` tiñe la línea del párrafo activo; `null` = sin tinte
 * (con un solo párrafo no aporta nada).
 */
function DocumentHighlights({
  text,
  activeLine,
}: {
  text: string;
  activeLine: number | null;
}): ReactNode {
  return text.split('\n').map((line, index) => (
    <div key={index} className={cn(index === activeLine && '-mx-2 bg-muted px-2')}>
      {line === ''
        ? // Una línea vacía también ocupa su alto en el textarea.
          '​'
        : splitMarkers(line).map((segment, s) =>
            segment.marker ? (
              <mark
                key={s}
                className="rounded-[3px] bg-ring/15 text-foreground ring-1 ring-ring/40 box-decoration-clone"
              >
                <span className="text-transparent">{EXPRESSION_OPEN}</span>
                {segment.text.slice(EXPRESSION_OPEN.length, -EXPRESSION_CLOSE.length)}
                <span className="text-transparent">{EXPRESSION_CLOSE}</span>
              </mark>
            ) : (
              <span key={s}>{segment.text}</span>
            ),
          )}
    </div>
  ));
}
