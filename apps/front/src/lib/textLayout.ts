import type { Length, StyleDto, TextboxDto } from '@rdlc-designer/contracts';
import { runDisplayText } from './text';

export interface TextRunBox {
  paragraph: number;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontFamily: string;
  fontStyle: string;
  fill: string;
  textDecoration?: string;
}

export interface TextLayout {
  runs: TextRunBox[];
  height: number;
  lineHeight: number;
}

export interface TextLayoutContext {
  toPx: (length: Length) => number;
  measure: (text: string, font: string) => number;
}

const DEFAULT_FONT_SIZE = 12;
const LINE_HEIGHT_FACTOR = 1.2;
const DEFAULT_FAMILY = 'Segoe UI';
const DEFAULT_COLOR = '#111827';

export interface TextFrame {
  box: { width: number; height: number };
  x: number;
  y: number;
  rotation: number;
}

export function textFrame(
  writingMode: StyleDto['writingMode'],
  content: { left: number; top: number; width: number; height: number },
): TextFrame {
  const { left, top, width, height } = content;
  if (writingMode === 'Vertical') {
    return {
      box: { width: height, height: width },
      x: left + width,
      y: top,
      rotation: 90,
    };
  }
  if (writingMode === 'Rotate270') {
    return {
      box: { width: height, height: width },
      x: left,
      y: top + height,
      rotation: -90,
    };
  }
  return { box: { width, height }, x: left, y: top, rotation: 0 };
}

export function layoutTextbox(
  item: TextboxDto,
  box: { width: number; height: number },
  itemStyle: StyleDto | undefined,
  ctx: TextLayoutContext,
): TextLayout {
  const runs: TextRunBox[] = [];
  let line = 0;
  let lineHeight = 0;

  item.paragraphs.forEach((paragraph, paragraphIndex) => {
    const base = mergeStyles(itemStyle, paragraph.style);
    const currentLineHeight = fontPx(base, ctx) * LINE_HEIGHT_FACTOR;
    lineHeight = Math.max(lineHeight, currentLineHeight);

    const widths = paragraph.runs.map((run) =>
      ctx.measure(runDisplayText(run), cssFont(mergeStyles(base, run.style), ctx)),
    );
    const total = widths.reduce((acc, value) => acc + value, 0);
    const align = (paragraph.style?.textAlign ?? 'Left').toLowerCase();
    const start =
      align === 'center' ? (box.width - total) / 2 : align === 'right' ? box.width - total : 0;

    let cursor = start;
    paragraph.runs.forEach((run, runIndex) => {
      const style = mergeStyles(base, run.style);
      runs.push({
        paragraph: paragraphIndex,
        text: runDisplayText(run),
        x: cursor,
        y: line * currentLineHeight,
        fontSize: fontPx(style, ctx),
        fontFamily: style.fontFamily ?? DEFAULT_FAMILY,
        fontStyle: cssFontStyle(style),
        fill: style.color && !style.color.startsWith('=') ? style.color : DEFAULT_COLOR,
        ...(style.textDecoration !== undefined
          ? { textDecoration: style.textDecoration.toLowerCase() }
          : {}),
      });
      cursor += widths[runIndex] ?? 0;
    });

    line += 1;
  });

  const height = line * lineHeight;
  const vertical = (itemStyle?.verticalAlign ?? 'Top').toLowerCase();
  const offset =
    vertical === 'middle'
      ? (box.height - height) / 2
      : vertical === 'bottom'
        ? box.height - height
        : 0;
  if (offset !== 0) {
    for (const run of runs) run.y += offset;
  }

  return { runs, height, lineHeight };
}

function mergeStyles(base: StyleDto | undefined, patch: StyleDto | undefined): StyleDto {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value !== undefined) result[key] = value;
  }
  return result as StyleDto;
}

function fontPx(style: StyleDto, ctx: TextLayoutContext): number {
  return style.fontSize ? ctx.toPx(style.fontSize) : DEFAULT_FONT_SIZE;
}

function cssFontStyle(style: StyleDto): string {
  return [style.fontWeight === 'Bold' ? 'bold' : '', style.fontStyle === 'Italic' ? 'italic' : '']
    .filter(Boolean)
    .join(' ');
}

function cssFont(style: StyleDto, ctx: TextLayoutContext): string {
  const size = fontPx(style, ctx);
  const weight = style.fontWeight === 'Bold' ? 'bold ' : '';
  const italic = style.fontStyle === 'Italic' ? 'italic ' : '';
  return `${italic}${weight}${size}px ${style.fontFamily ?? DEFAULT_FAMILY}`;
}

let measureCanvas: HTMLCanvasElement | null = null;

export function browserTextMeasurer(): (text: string, font: string) => number {
  return (text, font) => {
    if (typeof document === 'undefined') return text.length * 6;
    if (!measureCanvas) measureCanvas = document.createElement('canvas');
    const context = measureCanvas.getContext('2d');
    if (!context) return text.length * 6;
    context.font = font;
    return context.measureText(text).width;
  };
}
