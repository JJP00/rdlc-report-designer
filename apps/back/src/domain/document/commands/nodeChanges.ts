import type { RdlcNode } from '../tree/RdlcNode.js';

export interface Detached {
  container: RdlcNode;
  index: number;
}

export function detach(node: RdlcNode): Detached {
  const container = node.parent;
  if (!container) throw new Error(`El nodo '${node.tagName}' no tiene contenedor`);
  const index = container.children().findIndex((child) => child.equals(node));
  node.remove();
  return { container, index };
}

export function pruneEmptyReportItems(container: RdlcNode): void {
  if (container.tagName === 'ReportItems' && container.children().length === 0) container.remove();
}

export function insertAfterTags(
  parent: RdlcNode,
  node: RdlcNode,
  tags: string[],
  fallback = 0,
): void {
  let index = fallback;
  parent.children().forEach((child, position) => {
    if (tags.includes(child.tagName)) index = position + 1;
  });
  parent.insertChildAt(node, index);
}
