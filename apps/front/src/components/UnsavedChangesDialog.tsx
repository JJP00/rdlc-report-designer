import type { Translator } from '@rdlc-designer/i18n';
import { useT } from '@rdlc-designer/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PendingIntent } from '@/lib/windowClose';
import { fileBasename } from '@/lib/windowTitle';

export interface UnsavedChangesDialogProps {
  intent: SingleTabIntent | null;
  onResolve: (resolution: 'save' | 'discard' | 'cancel') => void;
}

export type SingleTabIntent = Extract<PendingIntent, { kind: 'close' | 'windowClose' }>;

interface IntentCopy {
  description: string;
  discard: string;
  save: string;
}

function copyForIntent(intent: SingleTabIntent, t: Translator['t']): IntentCopy {
  switch (intent.kind) {
    case 'close':
      return {
        description: t('dialogs.unsavedChanges.close', { name: fileBasename(intent.path) }),
        discard: t('common.closeWithoutSaving'),
        save: t('dialogs.unsavedChanges.saveAndClose'),
      };
    case 'windowClose':
      return {
        description: t('dialogs.unsavedChanges.windowClose', { name: fileBasename(intent.path) }),
        discard: t('common.leaveWithoutSaving'),
        save: t('dialogs.unsavedChanges.saveAndLeave'),
      };
  }
}

export function UnsavedChangesDialog({ intent, onResolve }: UnsavedChangesDialogProps): ReactNode {
  const t = useT();
  if (!intent) return null;
  const copy = copyForIntent(intent, t);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResolve('cancel');
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-testid="unsaved-changes-dialog"
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t('dialogs.unsavedChanges.title')}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onResolve('cancel')}>
            {t('common.cancel')}
          </Button>
          <Button variant="outline" onClick={() => onResolve('discard')}>
            {copy.discard}
          </Button>
          <Button onClick={() => onResolve('save')}>{copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
