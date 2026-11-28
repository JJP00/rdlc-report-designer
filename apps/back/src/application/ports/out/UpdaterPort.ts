export const UPDATER_PORT = Symbol('UpdaterPort');

export interface UpdaterPort {
  readonly currentVersion: string;
  readonly canInstall: boolean;

  check(): Promise<{ version: string } | null>;
  fetchReleaseNotes(version: string): Promise<string | null>;
  download(onProgress: (percent: number) => void): Promise<void>;
  setInstallOnQuit(enabled: boolean): void;
  quitAndInstall(): void;
  openReleasePage(): Promise<void>;
}
