import type { Length, StyleDto, TextboxDto } from '@rdlc-designer/contracts';
import { toCm } from './projection';

export function effectiveTextStyle(item: TextboxDto): StyleDto | undefined {
  const runs = item.paragraphs.flatMap((paragraph) => paragraph.runs);
  const result: StyleDto = {};

  for (const key of STYLE_KEYS) {
    const fallback = key === 'textAlign' ? undefined : item.style?.[key];
    const value =
      agreed(runs.map((run) => run.style?.[key])) ??
      agreed(item.paragraphs.map((paragraph) => paragraph.style?.[key])) ??
      fallback;
    if (value !== undefined) {
      (result as Record<string, unknown>)[key] = value;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

const STYLE_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'textDecoration',
  'color',
  'backgroundColor',
  'textAlign',
  'verticalAlign',
  'padding',
  'format',
  'listStyle',
] as const satisfies readonly (keyof StyleDto)[];

function agreed<T>(values: (T | undefined)[]): T | undefined {
  const [first] = values;
  if (first === undefined) return undefined;

  for (const value of values) {
    if (value === undefined || !sameStyleValue(value, first)) return undefined;
  }
  return first;
}

export function sameStyleValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function toPt(length: Length): number {
  return (toCm(length) / 2.54) * 72;
}

export function paintColor(value: string | undefined, fallback: string): string {
  if (!value || value.startsWith('=')) return fallback;
  if (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    !CSS.supports('color', value)
  ) {
    return fallback;
  }
  return value;
}

export function toHexColor(value: string | undefined, fallback: string): string {
  const color = paintColor(value, fallback);
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  if (typeof document === 'undefined') return fallback;

  const context = document.createElement('canvas').getContext('2d');
  if (!context) return fallback;
  context.fillStyle = '#000000';
  context.fillStyle = color;
  const normalized = context.fillStyle;
  if (/^#[0-9a-f]{6}$/i.test(normalized)) return normalized;

  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(normalized);
  if (!match) return fallback;
  const hex = [match[1], match[2], match[3]]
    .map((part) => Number(part).toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
}

const DARK_TEXT = '#111827';

export function contrastColor(background: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(background);
  if (!match) return DARK_TEXT;
  const value = Number.parseInt(match[1]!, 16);
  const channel = (raw: number): number => {
    const c = raw / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel((value >> 16) & 0xff) +
    0.7152 * channel((value >> 8) & 0xff) +
    0.0722 * channel(value & 0xff);
  return luminance > 0.179 ? DARK_TEXT : '#ffffff';
}
