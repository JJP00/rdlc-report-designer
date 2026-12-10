import { createTranslator, type Translator } from '@rdlc-designer/i18n';

const defaultT: Translator['t'] = createTranslator('es').t;

export function tabAriaLabel(
  name: string,
  dirty: boolean,
  conflict: boolean,
  t: Translator['t'] = defaultT,
): string {
  const states = [
    dirty ? t('app.tabs.stateDirty') : null,
    conflict ? t('app.tabs.stateConflict') : null,
  ].filter((state): state is string => state !== null);
  return [name, ...states].join(', ');
}

export function focusTargetIndex(index: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'ArrowRight':
      return (index + 1) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

export function dropTargetIndex(from: number, drop: number): number {
  return drop > from ? drop - 1 : drop;
}

export function moveTargetIndex(index: number, delta: number, count: number): number {
  return Math.max(0, Math.min(count - 1, index + delta));
}

export function moveAnnouncement(
  name: string,
  index: number,
  count: number,
  t: Translator['t'] = defaultT,
): string {
  return t('app.tabs.moveAnnouncement', { name, position: index + 1, count });
}
