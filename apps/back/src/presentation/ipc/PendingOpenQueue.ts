import type { PendingOpenResult } from '@rdlc-designer/contracts';

export class PendingOpenQueue {
  private startup: string | null = null;
  private earlyExternal: string[] = [];
  private mounted = false;

  setStartup(path: string | null): void {
    this.startup = path;
  }

  requestExternal(path: string): boolean {
    if (!this.mounted) {
      this.earlyExternal.push(path);
      return false;
    }
    return true;
  }

  consume(): Pick<PendingOpenResult, 'path' | 'paths'> {
    this.mounted = true;
    const result = { path: this.startup, paths: this.earlyExternal };
    this.startup = null;
    this.earlyExternal = [];
    return result;
  }
}
