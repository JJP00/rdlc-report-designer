import { formatLength, fromCm, parseLength, toCm, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';

export interface ItemGeometry {
  top?: Length;
  left?: Length;
  width?: Length;
  height?: Length;
}

const REPORT_ITEM_ORDER = [
  'Style',
  'ActionInfo',
  'Top',
  'Left',
  'Height',
  'Width',
  'ZIndex',
  'Visibility',
  'ToolTip',
  'PageBreak',
];

const TEXTBOX_ORDER = [
  ...REPORT_ITEM_ORDER,
  'CanGrow',
  'CanShrink',
  'HideDuplicates',
  'ToggleImage',
  'KeepTogether',
  'Paragraphs',
];

const TABLIX_ORDER = [
  ...REPORT_ITEM_ORDER,
  'TablixBody',
  'TablixColumnHierarchy',
  'TablixRowHierarchy',
  'Filters',
  'RepeatColumnHeaders',
  'RepeatRowHeaders',
  'FixedColumnHeaders',
  'FixedRowHeaders',
  'TablixCorner',
  'KeepTogether',
  'NoRowsMessage',
];

const RECTANGLE_ORDER = [...REPORT_ITEM_ORDER, 'KeepTogether'];

const IMAGE_ORDER = [...REPORT_ITEM_ORDER, 'Source', 'Value', 'MIMEType', 'Sizing'];

const PAGE_ORDER = [
  'PageHeader',
  'PageFooter',
  'PageHeight',
  'PageWidth',
  'LeftMargin',
  'RightMargin',
  'TopMargin',
  'BottomMargin',
  'Style',
];

const PAGE_SECTION_ORDER = [
  'Height',
  'PrintOnFirstPage',
  'PrintOnLastPage',
  'ReportItems',
  'Style',
];

const BODY_ORDER = ['ReportItems', 'Height', 'Style'];

const BORDER_ORDER = ['Color', 'Style', 'Width'];

const REPORT_SECTION_ORDER = ['Body', 'Width', 'Page', 'Style'];

const REPORT_ORDER = [
  'AutoRefresh',
  'DataSources',
  'ReportSections',
  'Code',
  'Language',
  'DataSets',
  'ReportParameters',
  'EmbeddedImages',
  'Variables',
  'CustomProperties',
];

const STYLE_ORDER = [
  'FontStyle',
  'FontFamily',
  'FontSize',
  'FontWeight',
  'Format',
  'TextDecoration',
  'Color',
  'PaddingLeft',
  'PaddingRight',
  'PaddingTop',
  'PaddingBottom',
  'BackgroundColor',
  'BackgroundImage',
  'Border',
  'TopBorder',
  'BottomBorder',
  'LeftBorder',
  'RightBorder',
  'TextAlign',
  'VerticalAlign',
  'WritingMode',
  'ListStyle',
];

const CONTAINER_ORDERS: Record<string, string[]> = {
  Textbox: TEXTBOX_ORDER,
  Rectangle: RECTANGLE_ORDER,
  Tablix: TABLIX_ORDER,
  Image: IMAGE_ORDER,
  Page: PAGE_ORDER,
  PageHeader: PAGE_SECTION_ORDER,
  PageFooter: PAGE_SECTION_ORDER,
  Body: BODY_ORDER,
  Border: BORDER_ORDER,
  TopBorder: BORDER_ORDER,
  BottomBorder: BORDER_ORDER,
  LeftBorder: BORDER_ORDER,
  RightBorder: BORDER_ORDER,
  ReportSection: REPORT_SECTION_ORDER,
  Report: REPORT_ORDER,
  Style: STYLE_ORDER,
};

function orderFor(parentTag: string): string[] {
  return CONTAINER_ORDERS[parentTag] ?? REPORT_ITEM_ORDER;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function clampLength(length: Length, minCm: number, maxCm: number): Length {
  const cm = toCm(length);
  const clamped = clamp(cm, minCm, maxCm);
  return Math.abs(clamped - cm) < 1e-9 ? length : fromCm(clamped);
}

export function clampPosition(
  top: Length,
  left: Length,
  width: Length,
  height: Length,
  bounds: { width: Length; height: Length } | undefined,
): { top: Length; left: Length } {
  const maxLeft = bounds ? toCm(bounds.width) - toCm(width) : Number.POSITIVE_INFINITY;
  const maxTop = bounds ? toCm(bounds.height) - toCm(height) : Number.POSITIVE_INFINITY;
  return {
    top: clampLength(top, 0, maxTop),
    left: clampLength(left, 0, maxLeft),
  };
}

export function clampSize(
  width: Length,
  height: Length,
  top: Length,
  left: Length,
  bounds: { width: Length; height: Length } | undefined,
): { width: Length; height: Length } {
  const MIN_CM = 0.05;
  const maxWidth = bounds
    ? Math.max(MIN_CM, toCm(bounds.width) - toCm(left))
    : Number.POSITIVE_INFINITY;
  const maxHeight = bounds
    ? Math.max(MIN_CM, toCm(bounds.height) - toCm(top))
    : Number.POSITIVE_INFINITY;
  return {
    width: clampLength(width, MIN_CM, maxWidth),
    height: clampLength(height, MIN_CM, maxHeight),
  };
}

export function readLength(node: RdlcNode, tagName: string): Length | undefined {
  return parseLength(node.child(tagName)?.text());
}

export function readGeometry(node: RdlcNode): ItemGeometry {
  return {
    top: readLength(node, 'Top'),
    left: readLength(node, 'Left'),
    width: readLength(node, 'Width'),
    height: readLength(node, 'Height'),
  };
}

export function writeLength(node: RdlcNode, tagName: string, length: Length): void {
  const existing = node.child(tagName);
  if (existing) {
    existing.setText(formatLength(length));
    return;
  }
  insertCanonical(node, tagName, node.createElement(tagName, formatLength(length)));
}

export function insertCanonical(parent: RdlcNode, tagName: string, child: RdlcNode): void {
  const order = orderFor(parent.tagName);
  const rank = order.indexOf(tagName);
  if (rank === -1) {
    parent.appendChild(child);
    return;
  }

  for (const sibling of parent.children()) {
    const siblingRank = order.indexOf(sibling.tagName);
    if (siblingRank !== -1 && siblingRank > rank) {
      parent.insertBefore(child, sibling);
      return;
    }
  }
  parent.appendChild(child);
}

export function childOrCreate(parent: RdlcNode, tagName: string): RdlcNode {
  const existing = parent.child(tagName);
  if (existing) return existing;
  const created = parent.createElement(tagName);
  insertCanonical(parent, tagName, created);
  return created;
}
