import { watch, type FSWatcher } from 'chokidar';
import type { FileWatcherPort, Unwatch } from '../../application/ports/out/FileWatcherPort.js';

export class ChokidarWatcherAdapter implements FileWatcherPort {
  private readonly watchers = new Map<string, FSWatcher>();

  async watch(path: string, onChange: () => void, onUnlink?: () => void): Promise<Unwatch> {
    const watcher = watch(path, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 20 },
    });
    watcher.on('change', onChange);
    watcher.on('add', onChange);
    if (onUnlink) watcher.on('unlink', onUnlink);
    watcher.on('error', (error) => {
      console.error(`[watcher] error vigilando ${path}:`, error);
    });
    this.watchers.set(path, watcher);
    return () => {
      void watcher.close();
      this.watchers.delete(path);
    };
  }
}
