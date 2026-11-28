import type { ItemDto, ScopeRef } from '@rdlc-designer/contracts';
import type { Translator } from '@rdlc-designer/i18n';
import { toCm } from '@/lib/projection';

type Translate = Translator['t'];

export function formatCmEs(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} cm`;
}

export function selectionAnnouncement(item: ItemDto, t: Translate): string {
  return t('canvas.a11y.selection', {
    id: item.id,
    x: formatCmEs(toCm(item.left)),
    y: formatCmEs(toCm(item.top)),
  });
}

export function nextReadingId(
  ids: readonly string[],
  selectedId: string | null,
  direction: 1 | -1,
): string | null {
  if (ids.length === 0) return null;
  const index = selectedId === null ? -1 : ids.indexOf(selectedId);
  if (index < 0) return direction === 1 ? (ids[0] ?? null) : null;
  return ids[index + direction] ?? null;
}

export function edgeReadingId(ids: readonly string[], edge: 'first' | 'last'): string | null {
  if (ids.length === 0) return null;
  return edge === 'first' ? (ids[0] ?? null) : (ids[ids.length - 1] ?? null);
}

export function insertDestinationLabel(scope: ScopeRef, t: Translate): string {
  switch (scope.kind) {
    case 'body':
      return t('canvas.insert.body');
    case 'pageHeader':
      return t('canvas.insert.pageHeader');
    case 'pageFooter':
      return t('canvas.insert.pageFooter');
    case 'tablixCell':
      return t('canvas.insert.tablixCell', { row: scope.row + 1, col: scope.col + 1 });
    case 'rectangle':
      return t('canvas.insert.rectangle', { id: scope.id });
    case 'tablixHeader':
      return t('canvas.insert.tablixHeader', { id: scope.id });
    case 'tablixCorner':
      return t('canvas.insert.tablixCorner', { id: scope.id });
  }
}

export function shouldLeaveCanvas(opts: {
  key: string;
  defaultPrevented: boolean;
  hasSelection: boolean;
  inCanvas: boolean;
  typing: boolean;
  dialogOpen: boolean;
}): boolean {
  return (
    opts.key === 'Escape' &&
    !opts.defaultPrevented &&
    !opts.hasSelection &&
    opts.inCanvas &&
    !opts.typing &&
    !opts.dialogOpen
  );
}

export function focusActiveTab(root: ParentNode = document): boolean {
  const tab = root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (!tab) return false;
  tab.focus();
  return true;
}

export function isTextEditingTarget(
  target: Pick<HTMLElement, 'tagName' | 'isContentEditable' | 'closest'> | null,
): boolean {
  if (!target) return false;
  return (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.isContentEditable ||
    target.closest('.monaco-editor') !== null
  );
}

const TEXTLESS_INPUTS = [
  'button',
  'checkbox',
  'color',
  'file',
  'radio',
  'range',
  'reset',
  'submit',
];

export function hasSelectableText(target: HTMLElement | null): boolean {
  if (!target || !isTextEditingTarget(target) || target.tagName === 'SELECT') return false;
  return target.tagName !== 'INPUT' || !TEXTLESS_INPUTS.includes((target as HTMLInputElement).type);
}
