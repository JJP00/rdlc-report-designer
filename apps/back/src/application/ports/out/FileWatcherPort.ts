export const FILE_WATCHER_PORT = Symbol('FileWatcherPort');

export type Unwatch = () => void;

export interface FileWatcherPort {
  watch(path: string, onChange: () => void, onUnlink?: () => void): Promise<Unwatch>;
}
