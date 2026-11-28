import type { RdlcNode } from '../tree/RdlcNode.js';

/** Operaciones de nodo compartidas por los comandos que mueven o quitan subárboles. */

export interface Detached {
  container: RdlcNode;
  index: number;
}

/** Desconecta el nodo y devuelve dónde estaba. */
export function detach(node: RdlcNode): Detached {
  const container = node.parent;
  if (!container) throw new Error(`El nodo '${node.tagName}' no tiene contenedor`);
  const index = container.children().findIndex((child) => child.equals(node));
  node.remove();
  return { container, index };
}

/** Quita un `<ReportItems>` que se ha quedado vacío (el XSD exige al menos un item). */
export function pruneEmptyReportItems(container: RdlcNode): void {
  if (container.tagName === 'ReportItems' && container.children().length === 0) container.remove();
}

/**
 * Inserta el nodo justo después del último hijo con alguno de esos tags
 * (posición canónica cuando el XSD no impone un orden estricto).
 */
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
