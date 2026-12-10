import type { ItemDto, StyleDto, StylePatch } from '@rdlc-designer/contracts';

export function mergeStylePatch(style: StyleDto | undefined, patch: StylePatch): StyleDto {
  const nextStyle: StyleDto = { ...(style ?? {}) };
  const target = nextStyle as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete target[key];
    else if (value === undefined) continue;
    else if (key === 'padding') {
      target[key] = {
        ...((target[key] as Record<string, unknown> | undefined) ?? {}),
        ...(value as Record<string, unknown>),
      };
    } else if (key === 'border') {
      const next: Record<string, unknown> = {
        ...((target[key] as Record<string, unknown> | undefined) ?? {}),
      };
      for (const [side, sideValue] of Object.entries(value as Record<string, unknown>)) {
        if (sideValue === null) delete next[side];
        else if (sideValue !== undefined) next[side] = sideValue;
      }
      if (Object.keys(next).length > 0) target[key] = next;
      else delete target[key];
    } else target[key] = value;
  }
  return nextStyle;
}

export function optimisticStylePatch(item: ItemDto, patch: StylePatch): Partial<ItemDto> {
  const { textAlign, ...rest } = patch;
  const toParagraphs =
    textAlign !== undefined && item.kind === 'textbox' && item.paragraphs.length > 0;

  const style = mergeStylePatch(item.style, toParagraphs ? rest : patch);
  const paragraphs =
    toParagraphs && item.kind === 'textbox'
      ? item.paragraphs.map((paragraph) => ({
          ...paragraph,
          style: mergeStylePatch(paragraph.style, { textAlign }),
        }))
      : undefined;

  return {
    style: Object.keys(style).length > 0 ? style : undefined,
    ...(paragraphs ? { paragraphs } : {}),
  };
}
