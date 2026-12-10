import type { DocumentIndex } from '../index/DocumentIndex.js';
import type { RdlcNode } from '../tree/RdlcNode.js';

export function selectionRoots(index: DocumentIndex, ids: readonly string[]): string[] {
  const selected = ids.flatMap((id) => index.get(id) ?? []);
  const insideSelection = (id: string): boolean => {
    let ancestor: RdlcNode | null | undefined = index.get(id)?.parent;
    while (ancestor) {
      const node = ancestor;
      if (selected.some((other) => other.equals(node))) return true;
      ancestor = node.parent;
    }
    return false;
  };
  return [...new Set(ids)].filter((id) => !insideSelection(id));
}

export function movableRoots(index: DocumentIndex, ids: readonly string[]): string[] {
  return selectionRoots(
    index,
    ids.filter((id) => index.get(id)?.parent?.tagName !== 'CellContents'),
  );
}
