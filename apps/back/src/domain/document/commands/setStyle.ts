import type {
  BorderSide,
  BorderSides,
  BorderSidesPatch,
  RdlcCommand,
  StyleDto,
  StylePatch,
} from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate, insertCanonical, readLength, writeLength } from '../geometry/geometry.js';
import { formatLength, parseLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetStyleCommand = Extract<RdlcCommand, { cmd: 'setStyle' }>;

const PADDING_SIDES = [
  { key: 'top', tag: 'PaddingTop' },
  { key: 'left', tag: 'PaddingLeft' },
  { key: 'bottom', tag: 'PaddingBottom' },
  { key: 'right', tag: 'PaddingRight' },
] as const;

const BORDER_SIDES = [
  { key: 'top', tag: 'TopBorder' },
  { key: 'left', tag: 'LeftBorder' },
  { key: 'bottom', tag: 'BottomBorder' },
  { key: 'right', tag: 'RightBorder' },
] as const;

const BORDER_STYLES = new Set(['None', 'Solid', 'Dashed', 'Dotted', 'Double']);

const SIMPLE_TAGS: Record<string, string> = {
  fontFamily: 'FontFamily',
  fontWeight: 'FontWeight',
  fontStyle: 'FontStyle',
  textDecoration: 'TextDecoration',
  color: 'Color',
  backgroundColor: 'BackgroundColor',
  textAlign: 'TextAlign',
  verticalAlign: 'VerticalAlign',
  writingMode: 'WritingMode',
  format: 'Format',
};

const SUPPORTED_KEYS = new Set<string>([
  ...Object.keys(SIMPLE_TAGS),
  'fontSize',
  'padding',
  'border',
  'listStyle',
]);

export function applySetStyle(
  ctx: CommandContext,
  command: SetStyleCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));
  return applyStyleToNode(node, command);
}

export function applyStyleToNode(
  node: RdlcNode,
  command: SetStyleCommand,
): Either<DomainError, CommandOutcome> {
  const unsupported = Object.keys(command.style).filter((key) => !SUPPORTED_KEYS.has(key));
  if (unsupported.length > 0) {
    return left(
      CommandRejectedError.of('styleUnsupported', { properties: unsupported.join(', ') }),
    );
  }

  const { listStyle, format, textAlign, ...stylePatch } = command.style as StylePatch & {
    listStyle?: 'None' | 'Bulleted' | 'Numbered' | null;
  };
  const runs = textRuns(node);

  let style = node.child('Style');
  if (writesSomething(stylePatch) && !style) style = childOrCreate(node, 'Style');

  if (style) writeStylePatch(style, stylePatch);
  if (listStyle !== undefined) writeListStyle(node, listStyle);

  if (textAlign !== undefined) {
    writeTextAlign(node, textAlign);
    style ??= node.child('Style');
  }

  const synced = syncShadowingStyles(node, stylePatch);

  if (format !== undefined) {
    if (format === null || format === '') {
      clearFormat(node);
    } else {
      applyFormat(node, runs, format, style);
      style ??= node.child('Style');
    }
  }

  const needsSnapshot =
    synced || listStyle !== undefined || format !== undefined || textAlign !== undefined;

  return right({
    applied: [{ id: command.id, values: style ? { style: readStyle(style) } : {} }],
    ...(needsSnapshot ? { snapshotOut: true } : {}),
  });
}

function writesSomething(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object') return true;
  return Object.values(value).some(writesSomething);
}

export function writeStylePatch(style: RdlcNode, patch: StylePatch): void {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;

    if (key === 'padding') {
      const sides = (value ?? {}) as Record<string, Length | null | undefined>;
      for (const side of PADDING_SIDES) {
        const sideValue = value === null ? null : sides[side.key];
        if (sideValue === undefined) continue;
        if (sideValue === null) removeTag(style, side.tag);
        else writeLength(style, side.tag, sideValue);
      }
      continue;
    }

    if (key === 'border') {
      writeBorderPatch(style, value as BorderSidesPatch | null);
      continue;
    }

    const tag = SIMPLE_TAGS[key] ?? (key === 'fontSize' ? 'FontSize' : undefined);
    if (!tag) continue;

    if (value === null) removeTag(style, tag);
    else if (key === 'fontSize') writeLength(style, 'FontSize', value as Length);
    else writeTag(style, tag, String(value));
  }
}

function removeTag(parent: RdlcNode, tag: string): void {
  parent.child(tag)?.remove();
}

function writeBorderPatch(style: RdlcNode, patch: BorderSidesPatch | null): void {
  if (patch === null) {
    for (const tag of ['Border', 'TopBorder', 'BottomBorder', 'LeftBorder', 'RightBorder']) {
      removeTag(style, tag);
    }
    return;
  }

  for (const side of BORDER_SIDES) {
    const sideValue = patch[side.key];
    if (sideValue === undefined) continue;
    if (sideValue === null) {
      removeTag(style, side.tag);
      continue;
    }

    let node = style.child(side.tag);
    if (!node) {
      node = style.createElement(side.tag);
      insertCanonical(style, side.tag, node);
    }
    writeBorderSide(node, sideValue);
  }
}

function writeBorderSide(node: RdlcNode, side: BorderSide): void {
  writeTag(node, 'Style', side.style);
  if (side.color !== undefined) writeTag(node, 'Color', side.color);
  if (side.width !== undefined) writeTag(node, 'Width', formatLength(side.width));
}

function syncShadowingStyles(item: RdlcNode, patch: StylePatch): boolean {
  const tags = shadowedTags(patch);
  if (tags.length === 0) return false;

  const itemStyle = item.child('Style');
  if (!itemStyle) return false;

  let changed = false;

  for (const tag of tags) {
    const value = itemStyle.child(tag)?.text();
    if (value === undefined) continue;
    for (const style of paragraphStyles(item)) {
      if (rewriteTag(style, tag, value)) changed = true;
    }
  }

  const patched = new Set(tags);
  for (const paragraph of item.child('Paragraphs')?.children('Paragraph') ?? []) {
    const paragraphStyle = paragraph.child('Style');
    for (const run of paragraph.child('TextRuns')?.children('TextRun') ?? []) {
      for (const tag of RUN_TEXT_TAGS) {
        const overridden = patched.has(tag);
        const inherited = !overridden && itemStyle.child(tag)?.text() !== undefined;
        if (!overridden && !inherited) continue;

        const value = overridden
          ? itemStyle.child(tag)?.text()
          : (paragraphStyle?.child(tag)?.text() ?? itemStyle.child(tag)?.text());
        if (value === undefined) continue;

        const existing = run.child('Style')?.child(tag);
        if (existing && !overridden) continue;
        if (writeTag(ensureStyle(run), tag, value)) changed = true;
      }
    }
  }

  return changed;
}

function shadowedTags(patch: StylePatch): string[] {
  const tags = new Set<string>();

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null) continue;

    if (key === 'padding') {
      for (const side of PADDING_SIDES) {
        if ((value as Record<string, unknown>)[side.key] != null) tags.add(side.tag);
      }
      continue;
    }

    const tag = SIMPLE_TAGS[key] ?? (key === 'fontSize' ? 'FontSize' : undefined);
    if (tag) tags.add(tag);
  }

  return [...tags];
}

const RUN_TEXT_TAGS = new Set([
  'FontFamily',
  'FontSize',
  'FontWeight',
  'FontStyle',
  'TextDecoration',
  'Color',
]);

function paragraphStyles(item: RdlcNode): RdlcNode[] {
  const styles: RdlcNode[] = [];
  for (const paragraph of item.child('Paragraphs')?.children('Paragraph') ?? []) {
    const paragraphStyle = paragraph.child('Style');
    if (paragraphStyle) styles.push(paragraphStyle);
  }
  return styles;
}

function rewriteTag(style: RdlcNode, tag: string, value: string): boolean {
  const child = style.child(tag);
  if (!child || child.text() === value) return false;
  child.setText(value);
  return true;
}

function writeTag(style: RdlcNode, tag: string, value: string): boolean {
  if (style.child(tag)) return rewriteTag(style, tag, value);
  insertCanonical(style, tag, style.createElement(tag, value));
  return true;
}

function ensureStyle(parent: RdlcNode): RdlcNode {
  const existing = parent.child('Style');
  if (existing) return existing;
  const style = parent.createElement('Style');
  insertCanonical(parent, 'Style', style);
  return style;
}

function applyFormat(
  item: RdlcNode,
  runs: RdlcNode[],
  value: string,
  itemStyle: RdlcNode | undefined,
): void {
  if (runs.length === 0) {
    writeTag(itemStyle ?? childOrCreate(item, 'Style'), 'Format', value);
    return;
  }

  for (const run of runs) writeTag(ensureStyle(run), 'Format', value);
}

function clearFormat(item: RdlcNode): void {
  const itemStyle = item.child('Style');
  for (const style of [...(itemStyle ? [itemStyle] : []), ...paragraphAndRunStyles(item)]) {
    removeTag(style, 'Format');
  }
}

function textRuns(item: RdlcNode): RdlcNode[] {
  const runs: RdlcNode[] = [];
  for (const paragraph of item.child('Paragraphs')?.children('Paragraph') ?? []) {
    runs.push(...(paragraph.child('TextRuns')?.children('TextRun') ?? []));
  }
  return runs;
}

function paragraphAndRunStyles(item: RdlcNode): RdlcNode[] {
  const styles: RdlcNode[] = [];
  for (const paragraph of item.child('Paragraphs')?.children('Paragraph') ?? []) {
    const paragraphStyle = paragraph.child('Style');
    if (paragraphStyle) styles.push(paragraphStyle);
    for (const run of paragraph.child('TextRuns')?.children('TextRun') ?? []) {
      const runStyle = run.child('Style');
      if (runStyle) styles.push(runStyle);
    }
  }
  return styles;
}

function writeListStyle(item: RdlcNode, value: 'None' | 'Bulleted' | 'Numbered' | null): void {
  const itemStyle = item.child('Style');
  for (const style of [...(itemStyle ? [itemStyle] : []), ...paragraphAndRunStyles(item)]) {
    removeTag(style, 'ListStyle');
  }

  for (const paragraph of item.child('Paragraphs')?.children('Paragraph') ?? []) {
    if (value === null) removeTag(paragraph, 'ListStyle');
    else writeTag(paragraph, 'ListStyle', value);
  }
}

function writeTextAlign(item: RdlcNode, value: NonNullable<StyleDto['textAlign']> | null): void {
  const paragraphs = item.child('Paragraphs')?.children('Paragraph') ?? [];
  if (paragraphs.length === 0) {
    if (value === null) item.child('Style')?.child('TextAlign')?.remove();
    else writeTag(childOrCreate(item, 'Style'), 'TextAlign', value);
    return;
  }

  for (const paragraph of paragraphs) {
    if (value === null) paragraph.child('Style')?.child('TextAlign')?.remove();
    else writeTag(ensureStyle(paragraph), 'TextAlign', value);
  }

  const itemStyle = item.child('Style');
  if (!itemStyle?.child('TextAlign')) return;
  if (value === null) removeTag(itemStyle, 'TextAlign');
  else writeTag(itemStyle, 'TextAlign', value);
}

export function readStyle(style: RdlcNode): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, tag] of Object.entries(SIMPLE_TAGS)) {
    const text = style.child(tag)?.text();
    if (text !== undefined) result[key] = text;
  }

  const fontSize = readLength(style, 'FontSize');
  if (fontSize) result.fontSize = fontSize;

  const padding: Record<string, unknown> = {};
  for (const side of PADDING_SIDES) {
    const length = readLength(style, side.tag);
    if (length) padding[side.key] = length;
  }
  if (Object.keys(padding).length > 0) result.padding = padding;

  const border = readBorder(style);
  if (border) result.border = border;

  return result;
}

export function readBorder(style: RdlcNode): BorderSides | undefined {
  const generic = style.child('Border');
  const border: BorderSides = {};
  let any = false;

  for (const side of BORDER_SIDES) {
    const node = style.child(side.tag);
    if (!node && !generic) continue;

    const styleValue = node?.child('Style')?.text() ?? generic?.child('Style')?.text();
    const color = node?.child('Color')?.text() ?? generic?.child('Color')?.text();
    const width = parseLength(node?.child('Width')?.text() ?? generic?.child('Width')?.text());
    const resolvedStyle =
      styleValue !== undefined && BORDER_STYLES.has(styleValue) ? styleValue : undefined;
    if (resolvedStyle === undefined && color === undefined && width === undefined) continue;

    border[side.key] = {
      style: (resolvedStyle as BorderSide['style'] | undefined) ?? 'None',
      ...(color !== undefined ? { color } : {}),
      ...(width !== undefined ? { width } : {}),
    };
    any = true;
  }

  return any ? border : undefined;
}

export const formatStyleLength = formatLength;
export const parseStyleLength = parseLength;
