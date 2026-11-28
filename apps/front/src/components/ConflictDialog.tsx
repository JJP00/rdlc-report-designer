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

export interface ConflictDialogProps {
  path: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReload: () => void;
  onOverwrite: () => void;
  onSaveAs: () => void;
}

export function ConflictDialog({
  path,
  open,
  onOpenChange,
  onReload,
  onOverwrite,
  onSaveAs,
}: ConflictDialogProps): ReactNode {
  const t = useT();
  if (!path) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="conflict-dialog">
        <DialogHeader>
          <DialogTitle>{t('dialogs.conflict.title')}</DialogTitle>
          <DialogDescription>
            <span className="font-mono break-all">{path}</span> {t('dialogs.conflict.description')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col items-stretch sm:flex-col">
          <Button autoFocus onClick={onSaveAs}>
            {t('dialogs.conflict.saveAs')}
          </Button>
          <Button variant="outline" onClick={onOverwrite}>
            {t('dialogs.conflict.overwrite')}
          </Button>
          <Button variant="outline" onClick={onReload}>
            {t('dialogs.conflict.reload')}
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('dialogs.conflict.later')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
