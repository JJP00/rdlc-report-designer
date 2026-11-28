import { useEffect } from 'react';
import { focusActiveTab, shouldLeaveCanvas } from './canvasA11y';
import { deleteSelection, pasteIntoSelection, toggleTextFormat } from './editorCommands';
import { useGlobalKeys } from './useGlobalKeys';
import type { WorkspaceCore } from './useWorkspace';
import type { ItemEditing } from './useItemEditing';

export interface EditorKeysOptions {
  core: WorkspaceCore;
  items: ItemEditing;
  selectedIds: string[];
  zoomFitWidth: () => void;
  zoomReset: () => void;
  onTogglePalette: () => void;
  onEditSelectedText?: () => void;
}

export function useEditorKeys({
  core,
  items,
  selectedIds,
  zoomFitWidth,
  zoomReset,
  onTogglePalette,
  onEditSelectedText,
}: EditorKeysOptions): void {
  const hasSelection = items.selectedItem !== undefined || items.selectedCell !== null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      const leave = shouldLeaveCanvas({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        hasSelection,
        inCanvas: target?.closest('.canvas-dots') != null,
        typing: target?.closest('input, textarea, select, [contenteditable="true"]') != null,
        dialogOpen:
          document.querySelector(
            '[role="dialog"][data-state="open"], [role="menu"][data-state="open"]',
          ) !== null,
      });
      if (leave && focusActiveTab()) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSelection]);

  useGlobalKeys({
    hasDocument: core.doc !== null,
    hasSelection,
    onTogglePalette,
    onSave: () => void core.save(),
    onSaveAs: () => void core.saveAs(),
    onNew: core.createNew,
    onOpen: core.open,
    onCloseTab: core.close,
    onCycleTab: core.cycleTab,
    onMoveTab: core.moveActiveTab,
    onUndo: () => void core.undo(),
    onRedo: () => void core.redo(),
    onZoomFitWidth: zoomFitWidth,
    onZoomReset: zoomReset,
    onNudge: items.nudge,
    onFlushNudge: items.flushNudge,
    onDelete: () => deleteSelection(items, selectedIds),
    onDuplicate: items.duplicateSelected,
    onCopy: items.copySelected,
    onCut: items.cutSelected,
    onPaste: () => pasteIntoSelection(core, items),
    onToggleFormat: (format) => toggleTextFormat(items, format),
    onBringToFront: () => items.zOrder('front'),
    onSendToBack: () => items.zOrder('back'),
    onSelectParent: items.selectParent,
    ...(onEditSelectedText ? { onEditSelectedText } : {}),
  });
}
