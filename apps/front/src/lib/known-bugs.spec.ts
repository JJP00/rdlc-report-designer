import type { ItemDto, RectangleDto, TextboxDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { alignBoxes, alignCommands } from './align';
import { cm } from './projection';
import { computeResize } from './resize';

describe('BUG-35 alinear rectángulo + hijo mezcla coordenadas', () => {
  const child: TextboxDto = {
    kind: 'textbox',
    id: 'Child',
    top: cm(0.5),
    left: cm(1),
    width: cm(2),
    height: cm(0.5),
    paragraphs: [],
  };
  const rect: RectangleDto = {
    kind: 'rectangle',
    id: 'Rect',
    top: cm(2),
    left: cm(5),
    width: cm(6),
    height: cm(3),
    children: [child],
  };
  const items: ItemDto[] = [rect, child];

  it('alinear a la izquierda no lleva el rectángulo al left relativo del hijo', () => {
    const commands = alignCommands(alignBoxes(items, ['Rect', 'Child']), 'left');
    const rectMove = commands.find((command) => 'id' in command && command.id === 'Rect') as
      { left: { value: number } } | undefined;
    if (rectMove) expect(rectMove.left.value).toBeCloseTo(5, 4);
  });
});

describe('BUG-36 el tirador S recorta el ancho de un hijo que ya desborda', () => {
  it('arrastrar S solo cambia el alto', () => {
    const result = computeResize({
      handle: 's',
      start: { top: 0.5, left: 1, width: 5, height: 1 },
      dxCm: 0,
      dyCm: 0.5,
      bounds: { width: 4, height: 10 },
      snap: false,
      snapCm: 0.1,
    });
    expect(result).toEqual({ top: 0.5, left: 1, width: 5, height: 1.5 });
  });
});
