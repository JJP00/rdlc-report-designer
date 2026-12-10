import type { ReactNode } from 'react';
import { useDeferredColor } from '@/hooks/useDeferredColor';
import { contrastColor } from '@/lib/style';
import { cn } from '@/lib/utils';

export function ColorButton({
  title,
  value,
  fallback,
  highlight,
  size = 'md',
  ariaLabel,
  onChange,
}: {
  title: string;
  value?: string;
  fallback: string;
  highlight?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  onChange: (color: string) => void;
}): ReactNode {
  const { color, change } = useDeferredColor(value, fallback, onChange);

  return (
    <label
      title={title}
      className={cn(
        'relative flex shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border bg-background hover:bg-muted',
        size === 'sm' ? 'h-6 w-8' : 'h-7 w-8',
      )}
    >
      {highlight ? (
        <span
          aria-hidden
          className="flex h-4 w-4 items-center justify-center rounded-[3px] text-[11px] font-bold leading-none ring-1 ring-black/15 ring-inset dark:ring-white/25"
          style={{ backgroundColor: color, color: contrastColor(color) }}
        >
          A
        </span>
      ) : (
        <>
          <span aria-hidden className="text-[11px] font-bold leading-none">
            A
          </span>
          <span
            aria-hidden
            className="h-[3px] w-4 rounded-full ring-1 ring-black/15 ring-inset dark:ring-white/25"
            style={{ backgroundColor: color }}
          />
        </>
      )}
      <input
        type="color"
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        value={color}
        aria-label={ariaLabel ?? title}
        onChange={(event) => change(event.target.value)}
      />
    </label>
  );
}
