import { app, shell } from 'electron';
import log from 'electron-log/main';
import type { AppUpdater } from 'electron-updater';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { UpdaterPort } from '../../application/ports/out/UpdaterPort.js';

const REPO = 'JJP00/rdlc-report-designer';
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const NOTES_TIMEOUT_MS = 8000;
const NOTES_MAX_CHARS = 20_000;

const NSIS_UNINSTALLER = 'Uninstall RDLC Report Designer.exe';

export class ElectronUpdaterAdapter implements UpdaterPort {
  private updater: AppUpdater | null = null;

  get currentVersion(): string {
    return app.getVersion();
  }

  get canInstall(): boolean {
    if (!app.isPackaged) return false;
    if (process.env['PORTABLE_EXECUTABLE_FILE']) return false;
    return existsSync(join(dirname(process.execPath), NSIS_UNINSTALLER));
  }

  async check(): Promise<{ version: string } | null> {
    if (!app.isPackaged) throw new Error('Updates are only available in packaged builds');
    const updater = await this.load();
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable) return null;
    return { version: result.updateInfo.version };
  }

  async fetchReleaseNotes(version: string): Promise<string | null> {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/v${version}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'rdlc-report-designer' },
      signal: AbortSignal.timeout(NOTES_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const release = (await response.json()) as { body?: unknown };
    if (typeof release.body !== 'string' || release.body.trim() === '') return null;
    return release.body.slice(0, NOTES_MAX_CHARS);
  }

  async download(onProgress: (percent: number) => void): Promise<void> {
    const updater = await this.load();
    const listener = (progress: { percent: number }): void => onProgress(progress.percent);
    updater.on('download-progress', listener);
    try {
      await updater.downloadUpdate();
    } finally {
      updater.off('download-progress', listener);
    }
  }

  setInstallOnQuit(enabled: boolean): void {
    if (this.updater) this.updater.autoInstallOnAppQuit = enabled;
  }

  quitAndInstall(): void {
    if (!this.updater) throw new Error('Updater not initialised');
    this.updater.quitAndInstall(true, true);
  }

  async openReleasePage(): Promise<void> {
    await shell.openExternal(RELEASES_URL);
  }

  private async load(): Promise<AppUpdater> {
    if (this.updater) return this.updater;
    const module = await import('electron-updater');
    const { autoUpdater } = module.default;
    autoUpdater.logger = log;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    this.updater = autoUpdater;
    return autoUpdater;
  }
}
