import { insertCanonical } from '../geometry/geometry.js';
import { formatLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';

const BAND_ITEM_DEFAULTS: Record<string, { width: Length; height: Length }> = {
  Textbox: { width: { value: 5, unit: 'cm' }, height: { value: 1, unit: 'cm' } },
  Rectangle: { width: { value: 5, unit: 'cm' }, height: { value: 1, unit: 'cm' } },
  Line: { width: { value: 4, unit: 'cm' }, height: { value: 0, unit: 'cm' } },
  Image: { width: { value: 3, unit: 'cm' }, height: { value: 2, unit: 'cm' } },
  Tablix: { width: { value: 7.5, unit: 'cm' }, height: { value: 1.2, unit: 'cm' } },
};

const ZERO: Length = { value: 0, unit: 'cm' };

export function isBandContainer(container: RdlcNode): boolean {
  const parent = container.parent?.tagName;
  return (
    container.tagName === 'ReportItems' &&
    (parent === 'Body' || parent === 'PageHeader' || parent === 'PageFooter')
  );
}

export function ensureBandGeometry(
  node: RdlcNode,
  container: RdlcNode,
  top?: Length,
  left?: Length,
): void {
  if (!isBandContainer(container)) return;

  writeLength(node, 'Top', top ?? ZERO, top !== undefined);
  writeLength(node, 'Left', left ?? ZERO, left !== undefined);

  const defaults = BAND_ITEM_DEFAULTS[node.tagName];
  if (defaults) {
    if (!node.child('Width')) writeLength(node, 'Width', defaults.width, false);
    if (!node.child('Height')) writeLength(node, 'Height', defaults.height, false);
  }
}

function writeLength(
  node: RdlcNode,
  tag: 'Top' | 'Left' | 'Width' | 'Height',
  length: Length,
  overwrite: boolean,
): void {
  const formatted = formatLength(length);
  const existing = node.child(tag);
  if (existing) {
    if (overwrite && existing.text() !== formatted) existing.setText(formatted);
    return;
  }
  insertCanonical(node, tag, node.createElement(tag, formatted));
}
