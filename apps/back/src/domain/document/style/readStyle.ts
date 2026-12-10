import type { BorderSide, BorderSides, StyleDto } from '@rdlc-designer/contracts';
import type { RdlcNode } from '../tree/RdlcNode.js';
import { parseLength, type Length } from './Length.js';

export const PADDING_SIDES = [
  { key: 'top', tag: 'PaddingTop' },
  { key: 'left', tag: 'PaddingLeft' },
  { key: 'bottom', tag: 'PaddingBottom' },
  { key: 'right', tag: 'PaddingRight' },
] as const;

export const BORDER_SIDES = [
  { key: 'top', tag: 'TopBorder' },
  { key: 'left', tag: 'LeftBorder' },
  { key: 'bottom', tag: 'BottomBorder' },
  { key: 'right', tag: 'RightBorder' },
] as const;

const BORDER_STYLES: readonly BorderSide['style'][] = [
  'None',
  'Solid',
  'Dashed',
  'Dotted',
  'Double',
];

const ZERO: Length = { value: 0, unit: 'cm' };

export function readStyle(node: RdlcNode): StyleDto | undefined {
  const style: StyleDto = {};
  const text = (tag: string): string | undefined => node.child(tag)?.text();
  const fontFamily = text('FontFamily');
  const fontSize = text('FontSize');
  const fontWeight = text('FontWeight');
  const fontStyle = text('FontStyle');
  const textDecoration = text('TextDecoration');
  const color = text('Color');
  const backgroundColor = text('BackgroundColor');
  const textAlign = text('TextAlign');
  const verticalAlign = text('VerticalAlign');
  const writingMode = text('WritingMode');
  const format = text('Format');

  if (fontFamily) style.fontFamily = fontFamily;
  if (fontSize) style.fontSize = parseLength(fontSize) ?? ZERO;
  if (fontWeight === 'Bold' || fontWeight === 'Normal') style.fontWeight = fontWeight;
  if (fontStyle === 'Italic' || fontStyle === 'Normal') style.fontStyle = fontStyle;
  if (
    textDecoration === 'None' ||
    textDecoration === 'Underline' ||
    textDecoration === 'LineThrough' ||
    textDecoration === 'Overline'
  ) {
    style.textDecoration = textDecoration;
  }
  if (color) style.color = color;
  if (backgroundColor) style.backgroundColor = backgroundColor;
  if (
    textAlign === 'Left' ||
    textAlign === 'Center' ||
    textAlign === 'Right' ||
    textAlign === 'Justify'
  ) {
    style.textAlign = textAlign;
  }
  if (verticalAlign === 'Top' || verticalAlign === 'Middle' || verticalAlign === 'Bottom') {
    style.verticalAlign = verticalAlign;
  }
  if (
    writingMode === 'Default' ||
    writingMode === 'Horizontal' ||
    writingMode === 'Vertical' ||
    writingMode === 'Rotate270'
  ) {
    style.writingMode = writingMode;
  }
  if (format) style.format = format;

  const padding: NonNullable<StyleDto['padding']> = {};
  for (const side of PADDING_SIDES) {
    const length = parseLength(text(side.tag));
    if (length) padding[side.key] = length;
  }
  if (Object.keys(padding).length > 0) style.padding = padding;

  const border = readBorder(node);
  if (border) style.border = border;

  return Object.keys(style).length > 0 ? style : undefined;
}

function readBorder(node: RdlcNode): BorderSides | undefined {
  const generic = node.child('Border');
  const border: BorderSides = {};
  let any = false;

  for (const side of BORDER_SIDES) {
    const own = node.child(side.tag);
    if (!own && !generic) continue;

    const rawStyle = own?.child('Style')?.text() ?? generic?.child('Style')?.text();
    const color = own?.child('Color')?.text() ?? generic?.child('Color')?.text();
    const width = parseLength(own?.child('Width')?.text() ?? generic?.child('Width')?.text());
    const styleValue = BORDER_STYLES.find((value) => value === rawStyle);
    if (styleValue === undefined && color === undefined && width === undefined) continue;

    border[side.key] = {
      style: styleValue ?? 'None',
      ...(color !== undefined ? { color } : {}),
      ...(width !== undefined ? { width } : {}),
    };
    any = true;
  }

  return any ? border : undefined;
}
