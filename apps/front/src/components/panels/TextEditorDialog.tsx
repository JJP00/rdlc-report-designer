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
  item: TextboxDto | undefined;
  onOpenChange: (open: boolean) => void;
  onApply: (id: string, paragraphs: ParagraphDto[]) => void;
}

export function TextEditorDialog({
  item,
  onOpenChange,
  onApply,
}: TextEditorDialogProps): ReactNode {
  return (
    <Dialog open={item !== undefined} onOpenChange={onOpenChange}>
      <ResizableDialogContent
        className="max-h-[90vh] w-full max-w-4xl gap-0 p-0 sm:max-w-4xl"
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
