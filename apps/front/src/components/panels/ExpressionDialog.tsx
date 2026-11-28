import { useT } from '@rdlc-designer/i18n/react';
import { useRef, type ReactNode } from 'react';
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
import { ExpressionEditor } from './ExpressionEditor';

export interface ExpressionDialogProps {
  title: string;
  value: string;
  onClose: () => void;
  onApply: (value: string) => void;
}

export function ExpressionDialog({
  title,
  value,
  onClose,
  onApply,
}: ExpressionDialogProps): ReactNode {
  const t = useT();
  const draftRef = useRef(value);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResizableDialogContent className="max-h-[90vh] max-w-2xl sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('text.expression.description')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="pr-1">
          <ExpressionEditor
            value={value}
            mode="code"
            ariaLabel={t('text.expression.editorAria', { title })}
            onSubmit={(value) => onApply(value)}
            onCommit={(next) => {
              draftRef.current = next;
            }}
          />
        </DialogBody>
        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => onApply(draftRef.current)}>{t('text.dialog.apply')}</Button>
        </DialogFooter>
      </ResizableDialogContent>
    </Dialog>
  );
}
