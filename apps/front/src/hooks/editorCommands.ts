import { effectiveTextStyle } from '@/lib/style';
import type { ItemEditing } from './useItemEditing';
import type { WorkspaceCore } from './useWorkspace';

export type TextFormat = 'bold' | 'italic' | 'underline';

export function toggleTextFormat(items: ItemEditing, format: TextFormat): void {
  const item = items.selectedItem;
  if (!item) return;
  const style = item.kind === 'textbox' ? effectiveTextStyle(item) : item.style;
  if (format === 'bold') {
    items.setItemStyle({ fontWeight: style?.fontWeight === 'Bold' ? 'Normal' : 'Bold' });
  } else if (format === 'italic') {
    items.setItemStyle({ fontStyle: style?.fontStyle === 'Italic' ? 'Normal' : 'Italic' });
  } else {
    items.setItemStyle({
      textDecoration: style?.textDecoration === 'Underline' ? 'None' : 'Underline',
    });
  }
}

export function deleteSelection(items: ItemEditing, selectedIds: string[]): void {
  if (selectedIds.length > 1) {
    items.batchEdit(selectedIds.map((id) => ({ cmd: 'deleteItem', id })));
  } else {
    items.deleteSelected();
  }
}

export function pasteIntoSelection(core: WorkspaceCore, items: ItemEditing): void {
  if (items.selectedCell) {
    items.pasteCells();
    return;
  }
  const target = items.selectedItem;
  if (target?.kind === 'rectangle') {
    items.pasteAt({ kind: 'rectangle', id: target.id }, target.children.length);
    return;
  }
  if (items.pasteCells()) return;
  items.pasteAt({ kind: 'body' }, core.doc?.projection.page.body.items.length ?? 0);
}
