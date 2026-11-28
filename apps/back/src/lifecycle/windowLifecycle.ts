import type { Translator } from '@rdlc-designer/i18n';

export const CLOSE_ACK_TIMEOUT_MS = 2000;

export interface LifecycleDialogOptions {
  type: 'warning';
  buttons: string[];
  defaultId: number;
  cancelId: number;
  title: string;
  message: string;
  detail: string;
}

export interface WindowLifecycleDeps {
  isBench: boolean;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  showDialog: (options: LifecycleDialogOptions) => Promise<number>;
  closeWindow: () => void;
  destroyWindow: () => void;
  reload: () => void;
  isDestroyed: () => boolean;
  t: Translator['t'];
  log: { error: (message: string, error?: unknown) => void };
}

export interface WindowLifecycle {
  allowClose: boolean;
  armCloseWatchdog: () => void;
  cancelCloseWatchdog: () => void;
  handleRenderProcessGone: (reason: string) => void;
  handleUnresponsive: () => void;
  handleResponsive: () => void;
}

export function createWindowLifecycle(deps: WindowLifecycleDeps): WindowLifecycle {
  let closeWatchdog: unknown = null;
  let dialogOpen = false;
  let unresponsiveDialogOpen = false;

  const lifecycle: WindowLifecycle = {
    allowClose: deps.isBench,
    armCloseWatchdog,
    cancelCloseWatchdog,
    handleRenderProcessGone,
    handleUnresponsive,
    handleResponsive,
  };

  function cancelCloseWatchdog(): void {
    if (closeWatchdog === null) return;
    deps.clearTimer(closeWatchdog);
    closeWatchdog = null;
  }

  function armCloseWatchdog(): void {
    cancelCloseWatchdog();
    closeWatchdog = deps.setTimer(() => {
      closeWatchdog = null;
      void showCloseFallbackDialog();
    }, CLOSE_ACK_TIMEOUT_MS);
  }

  async function showCloseFallbackDialog(): Promise<void> {
    if (dialogOpen || deps.isDestroyed()) return;
    dialogOpen = true;
    try {
      const response = await deps.showDialog({
        type: 'warning',
        buttons: [deps.t('common.closeWithoutSaving'), deps.t('common.cancel')],
        defaultId: 1,
        cancelId: 1,
        title: 'RDLC Report Designer',
        message: deps.t('native.notResponding'),
        detail: deps.t('native.unsavedWorkInMemory'),
      });
      if (response === 0) {
        lifecycle.allowClose = true;
        if (!deps.isDestroyed()) deps.closeWindow();
      }
    } catch (error) {
      deps.log.error(deps.t('native.log.closeDialogFailed'), error);
    } finally {
      dialogOpen = false;
    }
  }

  async function showRenderProcessGoneDialog(): Promise<void> {
    if (dialogOpen || deps.isDestroyed()) return;
    dialogOpen = true;
    try {
      const response = await deps.showDialog({
        type: 'warning',
        buttons: [deps.t('common.reloadInterface'), deps.t('common.closeWithoutSaving')],
        defaultId: 0,
        cancelId: 1,
        title: 'RDLC Report Designer',
        message: deps.t('native.renderGone'),
        detail: deps.t('native.unsavedWorkInMemory'),
      });
      if (response === 0) {
        if (!deps.isDestroyed()) deps.reload();
        return;
      }
      lifecycle.allowClose = true;
      deps.destroyWindow();
    } catch (error) {
      deps.log.error(deps.t('native.log.renderGoneDialogFailed'), error);
    } finally {
      dialogOpen = false;
    }
  }

  async function showUnresponsiveDialog(): Promise<void> {
    if (dialogOpen || deps.isDestroyed()) return;
    dialogOpen = true;
    try {
      const response = await deps.showDialog({
        type: 'warning',
        buttons: [deps.t('native.wait'), deps.t('common.reloadInterface')],
        defaultId: 0,
        cancelId: 0,
        title: 'RDLC Report Designer',
        message: deps.t('native.notResponding'),
        detail: deps.t('native.unsavedWorkInMemory'),
      });
      if (response === 1 && !deps.isDestroyed()) deps.reload();
    } catch (error) {
      deps.log.error(deps.t('native.log.unresponsiveDialogFailed'), error);
    } finally {
      dialogOpen = false;
      unresponsiveDialogOpen = false;
    }
  }

  function handleRenderProcessGone(reason: string): void {
    if (lifecycle.allowClose || reason === 'clean-exit') return;
    void showRenderProcessGoneDialog();
  }

  function handleUnresponsive(): void {
    if (deps.isBench || unresponsiveDialogOpen) return;
    unresponsiveDialogOpen = true;
    void showUnresponsiveDialog();
  }

  function handleResponsive(): void {
    if (deps.isBench) return;
    unresponsiveDialogOpen = false;
  }

  return lifecycle;
}
