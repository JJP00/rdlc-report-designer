export function fileBasename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function formatWindowTitle(path: string | null, dirty: boolean): string {
  if (!path) return 'RDLC Report Designer';
  const basename = fileBasename(path);
  return `${basename}${dirty ? ' *' : ''} — RDLC Report Designer`;
}
