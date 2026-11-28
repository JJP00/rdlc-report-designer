import { useT } from '@rdlc-designer/i18n/react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { parseNumberDraft } from '@/lib/numberInput';
import { cn } from '@/lib/utils';

const DEFAULT_STEP = 0.1;
const DEFAULT_PER_PX = 0.1;

function clamp(value: number, min?: number, max?: number): number {
  if (min !== undefined) value = Math.max(value, min);
  if (max !== undefined) value = Math.min(value, max);
  return value;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export interface NumberInputProps {
  value: number | null;
  onCommit: (value: number) => void;
  onPreview?: (value: number | null) => void;
  label: string;
  title?: string;
  disabled?: boolean;
  axis?: 'x' | 'y';
  invert?: boolean;
  min?: number;
  max?: number;
  step?: number;
  perPx?: number;
  suffix?: string;
  placeholder?: string;
  decimals?: number;
  className?: string;
}

export function NumberInput({
  value,
  onCommit,
  onPreview,
  label,
  title,
  disabled = false,
  axis = 'y',
  invert = true,
  min,
  max,
  step = DEFAULT_STEP,
  perPx = DEFAULT_PER_PX,
  suffix,
  placeholder,
  decimals = 2,
  className,
}: NumberInputProps): ReactNode {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const t = useT();
  const text = draft ?? (value === null ? '' : value.toFixed(decimals));

  const commitText = (): void => {
    if (draft === null) return;
    const parsed = parseNumberDraft(draft);
    if (parsed !== undefined) {
      const next = round(clamp(parsed, min, max), 4);
      if (value === null || Math.abs(next - value) > 1e-9) onCommit(next);
    }
    setDraft(null);
  };

  const stepBy = (direction: 1 | -1): void => {
    const parsed = draft !== null ? parseNumberDraft(draft) : undefined;
    const base = parsed !== undefined ? parsed : (value ?? min ?? 0);
    const next = round(clamp(base + direction * step, min, max), 4);
    if (Math.abs(next - base) < 1e-9) return;
    setDraft(null);
    onCommit(next);
  };

  const startScrub = (event: ReactPointerEvent<HTMLInputElement>): void => {
    if (disabled || event.button !== 0 || focused || value === null) return;
    event.preventDefault();
    const originY = event.clientY;
    const originX = event.clientX;
    const start = value;
    let last = start;
    let done = false;
    let frame = 0;
    let previewed = false;
    setScrubbing(true);
    setDraft(start.toFixed(decimals));

    const flushPreview = (): void => {
      frame = 0;
      previewed = true;
      onPreview?.(last);
    };

    const finish = (apply: boolean): void => {
      if (done) return;
      done = true;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onCancel);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      frame = 0;
      setScrubbing(false);
      const commit = apply && Math.abs(last - start) > 1e-9;
      if (previewed && !commit) onPreview?.(null);
      if (commit) onCommit(last);
      setDraft(null);
    };
    const onMove = (move: PointerEvent): void => {
      const delta =
        axis === 'x'
          ? move.clientX - originX
          : invert
            ? originY - move.clientY
            : move.clientY - originY;
      last = round(clamp(start + delta * perPx, min, max), 4);
      setDraft(last.toFixed(decimals));
      if (onPreview && frame === 0) frame = window.requestAnimationFrame(flushPreview);
    };
    const onUp = (up: PointerEvent): void => {
      const moved = Math.abs(up.clientX - originX) + Math.abs(up.clientY - originY) > 2;
      if (!moved) {
        finish(false);
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      finish(true);
    };
    const onCancel = (key: KeyboardEvent): void => {
      if (key.key === 'Escape') finish(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onCancel);
  };

  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <Input
        ref={inputRef}
        className={cn(
          'px-1.5 text-right font-mono text-[11px] tabular-nums',
          focused ? 'cursor-text' : axis === 'x' ? 'cursor-ew-resize' : 'cursor-ns-resize',
          scrubbing && 'select-none',
          className,
        )}
        value={text}
        placeholder={placeholder}
        inputMode="decimal"
        disabled={disabled}
        aria-label={label}
        title={title}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commitText();
        }}
        onPointerDown={startScrub}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commitText();
          if (event.key === 'Escape') setDraft(null);
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            stepBy(1);
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            stepBy(-1);
          }
        }}
      />
      <span className={cn('flex shrink-0 flex-col', disabled && 'pointer-events-none opacity-40')}>
        <button
          type="button"
          aria-label={t('lib.numberInput.increaseAria', { label })}
          title={t('lib.numberInput.increaseTitle')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stepBy(1)}
          className="relative flex h-3 w-4 items-center justify-center rounded-sm text-muted-foreground before:absolute before:-top-0.5 before:bottom-0 before:-left-0.5 before:-right-1.5 before:content-[''] hover:bg-muted hover:text-foreground"
        >
          <ChevronUp className="size-2.5" />
        </button>
        <button
          type="button"
          aria-label={t('lib.numberInput.decreaseAria', { label })}
          title={t('lib.numberInput.decreaseTitle')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stepBy(-1)}
          className="relative flex h-3 w-4 items-center justify-center rounded-sm text-muted-foreground before:absolute before:top-0 before:-bottom-0.5 before:-left-0.5 before:-right-1.5 before:content-[''] hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className="size-2.5" />
        </button>
      </span>
      {suffix ? <span className="shrink-0 text-[10px] text-muted-foreground">{suffix}</span> : null}
    </div>
  );
}
