import type { RdlcNode } from '../tree/RdlcNode.js';

export function findGroupByName(root: RdlcNode, name: string): RdlcNode | undefined {
  const wanted = name.toLowerCase();
  let found: RdlcNode | undefined;
  const walk = (node: RdlcNode): void => {
    if (found) return;
    if (node.tagName === 'Group' && node.attribute('Name')?.toLowerCase() === wanted) {
      found = node;
      return;
    }
    for (const child of node.children()) walk(child);
  };
  walk(root);
  return found;
}

export function hasGroupNamed(root: RdlcNode, name: string): boolean {
  return findGroupByName(root, name) !== undefined;
}
