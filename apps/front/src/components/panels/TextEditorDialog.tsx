import type { ParagraphDto, TextboxDto } from '@rdlc-designer/contracts';
import { useT } from '@rdlc-designer/i18n/react';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ResizableDialogContent,
} from '@/components/ui/dialog';
import { useAvailableFonts } from '@/hooks/useAvailableFonts';
import { ParagraphSection } from './ParagraphSection';
import { TextDocumentField } from './TextDocumentField';
import { useTextDraft } from './useTextDraft';

export interface TextEditorDialogProps {
  /** Textbox a editar; `undefined` = diálogo cerrado. */
  item: TextboxDto | undefined;
  onOpenChange: (open: boolean) => void;
  /** Aplica los párrafos en un solo comando (`setParagraphs`). */
  onApply: (id: string, paragraphs: ParagraphDto[]) => void;
}

/**
 * Editor de texto del Textbox: un **textarea** con el documento (un párrafo por
 * línea y las expresiones entre marcadores `⟨=…⟩`, resaltados) y, debajo, el
 * bloque del párrafo en el que está el cursor: su alineación, sus acciones y
 * sus runs con su formato. El borrador se monta **al abrir** y se aplica de una
 * vez (`setParagraphs`, un solo undo).
 *
 * El marco es el estándar redimensionable (BUG-63): `ResizableDialogContent` +
 * `DialogBody`, con la cabecera y el pie fijos y el scroll en el cuerpo.
 */
export function TextEditorDialog({
  item,
  onOpenChange,
  onApply,
}: TextEditorDialogProps): ReactNode {
  return (
    <Dialog open={item !== undefined} onOpenChange={onOpenChange}>
      <ResizableDialogContent
        className="max-h-[90vh] w-full max-w-4xl gap-0 p-0 sm:max-w-4xl"
        // El foco entra en el texto (no en el primer botón): es lo que se viene
        // a editar. El caret queda al inicio, en el párrafo 1 (el activo).
        onOpenAutoFocus={(event) => {
          const root = event.currentTarget instanceof HTMLElement ? event.currentTarget : document;
          const area = root.querySelector<HTMLTextAreaElement>('textarea[data-rdlc-text-document]');
          if (!area) return;
          event.preventDefault();
          area.focus();
        }}
      >
        {item ? (
          <TextEditorBody
            key={item.id}
            item={item}
            onCancel={() => onOpenChange(false)}
            onApply={(paragraphs) => {
              onApply(item.id, paragraphs);
              onOpenChange(false);
            }}
          />
        ) : null}
      </ResizableDialogContent>
    </Dialog>
  );
}

function TextEditorBody({
  item,
  onCancel,
  onApply,
}: {
  item: TextboxDto;
  onCancel: () => void;
  onApply: (paragraphs: ParagraphDto[]) => void;
}): ReactNode {
  const t = useT();
  const draft = useTextDraft(item);
  const { paragraphs, onUndoRedoKey, addParagraph } = draft;
  const fonts = useAvailableFonts();
  const runCount = paragraphs.reduce((acc, paragraph) => acc + paragraph.runs.length, 0);

  return (
    // `contents`: el contenedor no existe para el layout (cabecera, cuerpo y pie
    // siguen siendo hijos directos del marco flex); solo recoge las teclas.
    <div className="contents" onKeyDownCapture={onUndoRedoKey}>
      <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
        <div className="flex items-center justify-between gap-3">
          <DialogTitle>{t('text.editor.title', { id: item.id })}</DialogTitle>
          <Badge variant="outline">
            {t('text.document.mixedBadge', { paragraphs: paragraphs.length, runs: runCount })}
          </Badge>
        </div>
        <DialogDescription>{t('text.editor.description')}</DialogDescription>
      </DialogHeader>

      <datalist id="rdlc-font-families">
        {fonts.map((family) => (
          <option key={family} value={family} />
        ))}
      </datalist>

      <DialogBody
        className="flex flex-col gap-3 p-4"
        onKeyDown={(event) => {
          // Ctrl+Intro = Aplicar, como en el diálogo de expresiones (el textarea
          // necesita Enter para párrafos). Dentro de un editor Monaco manda su
          // commit: aplicar aquí usaría un borrador de párrafos aún sin él.
          if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
          const target = event.target;
          if (target instanceof Element && target.closest('.monaco-editor')) return;
          event.preventDefault();
          onApply(paragraphs);
        }}
      >
        <TextDocumentField draft={draft} />

        <ParagraphSection draft={draft} />

        <Button variant="outline" size="xs" className="self-start" onClick={addParagraph}>
          <Plus /> {t('text.editor.addParagraph')}
        </Button>
      </DialogBody>

      <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-transparent p-4">
        <span className="text-xs text-muted-foreground sm:mr-auto sm:self-center">
          {t('text.editor.applyHint')}
        </span>
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button title={t('text.editor.applyTitle')} onClick={() => onApply(paragraphs)}>
          {t('text.dialog.apply')}
        </Button>
      </DialogFooter>
    </div>
  );
}
