import type { ReactNode } from 'react';
import { splitRecentPath } from '@/lib/recentPath';

export function RecentPath({ path }: { path: string }): ReactNode {
  const { name, folder } = splitRecentPath(path);
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="min-w-0 shrink truncate">{name}</span>
      {folder ? (
        <span className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-muted-foreground [direction:rtl]">
          <bdi dir="ltr">{folder}</bdi>
        </span>
      ) : null}
    </span>
  );
}
