export const RECENT_FILES_PORT = Symbol('RecentFilesPort');

export interface RecentFilesPort {
  list(): Promise<string[]>;
  add(path: string): Promise<string[]>;
}
