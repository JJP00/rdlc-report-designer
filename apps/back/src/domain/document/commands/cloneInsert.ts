import { readLength } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext } from './CommandContext.js';
import { ensureBandGeometry } from './bandGeometry.js';
import { nextItemName } from './insertItem.js';

export function insertCloneAt(
  ctx: CommandContext,
  container: RdlcNode,
  source: RdlcNode,
  index: number,
  preferredName?: string,
  sharedTaken?: Set<string>,
): { name: string; clone: RdlcNode } {
  const taken = sharedTaken ?? new Set<string>();
  const name = preferredName ?? nextItemName(ctx, source.tagName.toLowerCase(), taken);
  const clone = source.clone();

  const oldRootName = source.attribute('Name');
  clone.setAttribute('Name', name);
  taken.add(name);
  syncDefaultName(clone, oldRootName ?? name, name);

  const renames = new Map<string, string>();
  if (oldRootName !== undefined) renames.set(oldRootName, name);
  renameDescendants(ctx, clone, taken, renames);
  rewriteReferences(clone, renames);

  container.insertChildAt(clone, index);
  ensureBandGeometry(clone, container);
  return { name, clone };
}

function renameDescendants(
  ctx: CommandContext,
  node: RdlcNode,
  taken: Set<string>,
  renames: Map<string, string>,
): void {
  for (const child of node.children()) {
    const oldName = child.attribute('Name');
    if (oldName !== undefined) {
      const newName = nextItemName(ctx, child.tagName.toLowerCase(), taken);
      child.setAttribute('Name', newName);
      taken.add(newName);
      renames.set(oldName, newName);
      syncDefaultName(child, oldName, newName);
    }
    renameDescendants(ctx, child, taken, renames);
  }
}

const REFERENCE_TAGS = new Set(['ToggleItem']);

function rewriteReferences(node: RdlcNode, renames: Map<string, string>): void {
  if (renames.size === 0) return;
  const byLowerName = new Map<string, string>();
  for (const [oldName, newName] of renames) byLowerName.set(oldName.toLowerCase(), newName);

  const walk = (current: RdlcNode): void => {
    if (REFERENCE_TAGS.has(current.tagName)) {
      const text = current.text();
      const replacement = text === undefined ? undefined : byLowerName.get(text.toLowerCase());
      if (replacement !== undefined) current.setText(replacement);
    }

    const text = current.text();
    if (text !== undefined && /ReportItems!/i.test(text)) {
      const replaced = text.replace(
        /(ReportItems!)\s*([A-Za-z_]\w*)/gi,
        (match, prefix: string, referenced: string) => {
          const replacement = byLowerName.get(referenced.toLowerCase());
          return replacement !== undefined ? `${prefix}${replacement}` : match;
        },
      );
      if (replaced !== text) current.setText(replaced);
    }

    for (const child of current.children()) walk(child);
  };
  walk(node);
}

function syncDefaultName(item: RdlcNode, oldName: string, newName: string): void {
  for (const child of item.children()) {
    if (child.tagName === 'rd:DefaultName' && child.text() === oldName) {
      child.setText(newName);
    }
  }
}

export function pastedGeometry(node: RdlcNode): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const fields = [
    ['top', 'Top'],
    ['left', 'Left'],
    ['width', 'Width'],
    ['height', 'Height'],
  ] as const;

  for (const [key, tag] of fields) {
    const length = readLength(node, tag);
    if (length) values[key] = length;
  }
  return values;
}
