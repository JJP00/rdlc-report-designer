import { IPC_CHANNELS, type UpdateStateResult } from '@rdlc-designer/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { ipcMain, type BrowserWindow } from 'electron';
import { UpdateService } from '../../application/services/UpdateService.js';

@Injectable()
export class UpdateController {
  constructor(@Inject(UpdateService) private readonly updates: UpdateService) {}

  register(getWindow: () => BrowserWindow | null): void {
    ipcMain.handle(IPC_CHANNELS.getUpdateState, (): UpdateStateResult => this.result());

    ipcMain.handle(IPC_CHANNELS.checkForUpdates, async (): Promise<UpdateStateResult> => ({
      ok: true,
      state: await this.updates.checkManually(),
    }));

    ipcMain.handle(IPC_CHANNELS.downloadUpdate, async (): Promise<UpdateStateResult> => ({
      ok: true,
      state: await this.updates.download(),
    }));

    ipcMain.handle(IPC_CHANNELS.installUpdate, (): UpdateStateResult => {
      if (this.updates.requestInstall()) getWindow()?.close();
      return this.result();
    });

    ipcMain.handle(IPC_CHANNELS.skipUpdateVersion, async (): Promise<UpdateStateResult> => ({
      ok: true,
      state: await this.updates.skip(),
    }));

    ipcMain.handle(IPC_CHANNELS.openReleasePage, () => this.updates.openReleasePage());
  }

  private result(): UpdateStateResult {
    return { ok: true, state: this.updates.getState() };
  }
}
