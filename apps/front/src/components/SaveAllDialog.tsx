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
import type { ClosingTab, PendingResolution } from '@/lib/windowClose';
import { fileBasename } from '@/lib/windowTitle';

export interface SaveAllDialogProps {
  tabs: readonly ClosingTab[] | null;
  scope?: 'window' | 'tabs';
  onResolve: (resolution: PendingResolution) => void;
}

export function SaveAllDialog({
  tabs,
  scope = 'window',
  onResolve,
}: SaveAllDialogProps): ReactNode {
  const t = useT();
  if (!tabs || tabs.length === 0) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResolve('cancel');
      }}
    >
      <DialogContent showCloseButton={false} data-testid="save-all-dialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('dialogs.unsavedChanges.title')}</DialogTitle>
          <DialogDescription>
            {t(scope === 'tabs' ? 'dialogs.saveAll.tabs' : 'dialogs.saveAll.window', {
              count: tabs.length,
            })}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-40 list-disc overflow-y-auto pl-5 font-mono text-xs text-muted-foreground">
          {tabs.map((tab) => (
            <li key={tab.sessionId} className="truncate" title={tab.path}>
              {fileBasename(tab.path)}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => onResolve('cancel')}>
            {t('common.cancel')}
          </Button>
          <Button variant="outline" onClick={() => onResolve('discard')}>
            {t('dialogs.saveAll.discardAll')}
          </Button>
          <Button onClick={() => onResolve('save')}>{t('dialogs.saveAll.saveAll')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
