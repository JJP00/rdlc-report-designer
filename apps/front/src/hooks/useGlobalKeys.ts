import { useEffect, useEffectEvent } from 'react';
import { hasSelectableText, isTextEditingTarget } from './canvasA11y';
import { NUDGE_PT_CM } from './useItemEditing';

export interface GlobalKeysOptions {
  hasDocument: boolean;
  hasSelection: boolean;
  onTogglePalette: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onNew: () => void;
  onOpen: () => void;
  onCloseTab: () => void;
  onCycleTab: (direction: 1 | -1) => void;
  onMoveTab: (direction: 1 | -1) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomFitWidth: () => void;
  onZoomReset: () => void;
  onNudge: (dxCm: number, dyCm: number) => void;
  onFlushNudge: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onSelectParent: () => void;
  onEditSelectedText?: () => void;
  onToggleFormat?: (format: 'bold' | 'italic' | 'underline') => void;
}

export function useGlobalKeys(options: GlobalKeysOptions): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;

    const key = event.key.toLowerCase();
    const accel = event.ctrlKey || event.metaKey;
    const target = event.target as HTMLElement | null;
    const isTextField = isTextEditingTarget(target);
    const isInteractiveControl = Boolean(
      target?.closest(
        'button, [role="slider"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"], [role="spinbutton"], [role="menuitem"], [role="option"], [role="tree"], [role="treeitem"], [role="listbox"], [role="grid"]',
      ),
    );
    const dialogOpen = Boolean(
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="menu"][data-state="open"]',
      ),
    );

    if (accel && !event.altKey && key === 'a' && !hasSelectableText(target)) {
      event.preventDefault();
      return;
    }

    if (accel && key === 'k') {
      if (dialogOpen) return;
      event.preventDefault();
      options.onTogglePalette();
      return;
    }

    if (accel && key === 's') {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      if (event.shiftKey) options.onSaveAs();
      else options.onSave();
      return;
    }

    if (accel && key === 'o') {
      if (dialogOpen) return;
      event.preventDefault();
      options.onOpen();
      return;
    }
    if (accel && key === 'n') {
      if (dialogOpen) return;
      event.preventDefault();
      options.onNew();
      return;
    }

    if (accel && key === 'w') {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      options.onCloseTab();
      return;
    }
    if (accel && event.shiftKey && (key === 'pageup' || key === 'pagedown')) {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      options.onMoveTab(key === 'pageup' ? -1 : 1);
      return;
    }
    if (accel && key === 'tab') {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      options.onCycleTab(event.shiftKey ? -1 : 1);
      return;
    }

    if (accel && key === '0') {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      options.onZoomReset();
      return;
    }
    if (accel && key === '1') {
      if (dialogOpen || !options.hasDocument) return;
      event.preventDefault();
      options.onZoomFitWidth();
      return;
    }

    if (dialogOpen || isTextField) return;
    if (!options.hasDocument) return;

    if (event.key === 'F2' && !accel && !event.shiftKey && !event.altKey) {
      if (!options.hasSelection || !options.onEditSelectedText) return;
      event.preventDefault();
      options.onEditSelectedText();
      return;
    }

    if (
      isInteractiveControl &&
      !accel &&
      (event.key.startsWith('Arrow') || event.key === 'Delete')
    ) {
      return;
    }

    if (accel && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) options.onRedo();
      else options.onUndo();
      return;
    }
    if (accel && key === 'y') {
      event.preventDefault();
      options.onRedo();
      return;
    }
    if (event.key.startsWith('Arrow') && options.hasSelection) {
      event.preventDefault();
      const step = NUDGE_PT_CM * (event.shiftKey ? 10 : 1);
      if (event.key === 'ArrowUp') options.onNudge(0, -step);
      else if (event.key === 'ArrowDown') options.onNudge(0, step);
      else if (event.key === 'ArrowLeft') options.onNudge(-step, 0);
      else if (event.key === 'ArrowRight') options.onNudge(step, 0);
      return;
    }
    if (event.key === 'Delete' && options.hasSelection) {
      event.preventDefault();
      options.onDelete();
      return;
    }
    if (event.key === 'Escape' && options.hasSelection) {
      event.preventDefault();
      options.onSelectParent();
      return;
    }
    if (accel && key === 'd' && options.hasSelection) {
      event.preventDefault();
      options.onDuplicate();
      return;
    }
    if (
      accel &&
      !event.shiftKey &&
      !event.altKey &&
      (key === 'b' || key === 'i' || key === 'u') &&
      options.hasSelection &&
      options.onToggleFormat
    ) {
      event.preventDefault();
      options.onToggleFormat(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline');
      return;
    }
    if (accel && key === 'c' && options.hasSelection) {
      event.preventDefault();
      options.onCopy();
      return;
    }
    if (accel && event.shiftKey && (key === ']' || key === '}') && options.hasSelection) {
      event.preventDefault();
      options.onBringToFront();
      return;
    }
    if (accel && event.shiftKey && (key === '[' || key === '{') && options.hasSelection) {
      event.preventDefault();
      options.onSendToBack();
      return;
    }
    if (accel && key === 'x' && options.hasSelection) {
      event.preventDefault();
      options.onCut();
      return;
    }
    if (accel && key === 'v') {
      event.preventDefault();
      options.onPaste();
    }
  });

  const onKeyUp = useEffectEvent((event: KeyboardEvent): void => {
    if (event.key.startsWith('Arrow')) options.onFlushNudge();
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
}
