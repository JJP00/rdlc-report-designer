import type { ItemDto, TablixDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { alignBoxes, alignCommands, distributeCommands, topLevelIds, type AlignBox } from './align';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const base = (id: string) => ({ id, left: cm(1), top: cm(2), width: cm(3), height: cm(4) });
const textbox = (id: string): ItemDto => ({ ...base(id), kind: 'textbox', paragraphs: [] });
const rectangle = (id: string, children: ItemDto[]): ItemDto => ({
  ...base(id),
  kind: 'rectangle',
  children,
});
const tablix: TablixDto = {
  ...base('table'),
  kind: 'tablix',
  body: {
    columns: [cm(1)],
    rows: [{ height: cm(1), cells: [{ content: rectangle('inCell', [textbox('deep')]) }] }],
  },
  rowHierarchy: [],
  columnHierarchy: [],
  headers: {
    offset: { top: cm(0), left: cm(0) },
    columns: [{ size: cm(1), cells: [textbox('header')] }],
    rows: [],
    corner: [],
  },
};

describe('topLevelIds', () => {
  // La proyección llega aplanada: contenedores e hijos están en la lista.
  const deep = textbox('deep');
  const inCell = rectangle('inCell', [deep]);
  const child = textbox('child');
  const items = [
    rectangle('rect', [child]),
    child,
    tablix,
    inCell,
    deep,
    textbox('header'),
    textbox('loose'),
  ];

  it.each([
    ['hijos de rectángulo', ['child', 'rect', 'loose'], ['rect', 'loose']],
    ['contenido de celda y sus nietos', ['inCell', 'deep', 'table'], ['table']],
    ['cabeceras de Tablix', ['header', 'table'], ['table']],
    ['nietos sin el contenedor intermedio', ['deep', 'table'], ['table']],
    ['hijos sin su contenedor', ['child', 'header'], ['child', 'header']],
    ['ids que no existen', ['ghost', 'loose'], ['loose']],
  ])('descarta %s', (_, ids, expected) => {
    expect(topLevelIds(items, ids)).toEqual(expected);
  });

  it('las cajas salen en cm, en el orden pedido y sin anidados', () => {
    expect(alignBoxes(items, ['loose', 'child', 'rect', 'ghost'])).toStrictEqual([
      { id: 'loose', top: 2, left: 1, width: 3, height: 4 },
      { id: 'rect', top: 2, left: 1, width: 3, height: 4 },
    ]);
  });
});

describe('alineación vertical', () => {
  const box = (id: string, top: number, height: number): AlignBox => ({
    id,
    left: 7,
    width: 2,
    top,
    height,
  });
  const boxes = [box('a', 1, 2), box('b', 5, 4)];
  const tops = (commands: ReturnType<typeof alignCommands>) =>
    commands.map((command) => ('top' in command ? command.top!.value : undefined));

  it.each<['top' | 'middleY' | 'bottom', number[]]>([
    ['top', [1, 1]],
    // Envolvente 1..9, centro 5.
    ['middleY', [4, 3]],
    ['bottom', [7, 5]],
  ])('%s', (mode, expected) => {
    const commands = alignCommands(boxes, mode);
    expect(tops(commands)).toEqual(expected);
    expect(commands[0]).toEqual({
      cmd: 'setLocation',
      id: 'a',
      top: cm(expected[0]!),
      left: cm(7),
    });
  });

  it('distribuye en vertical sin mover la horizontal', () => {
    // Centros: 2, 11 y 4 → repartidos en 2, 6.5, 11.
    const commands = distributeCommands([box('a', 1, 2), box('c', 10, 2), box('b', 3, 2)], 'y');
    expect(commands).toEqual([
      { cmd: 'setLocation', id: 'a', top: cm(1), left: cm(7) },
      { cmd: 'setLocation', id: 'b', top: cm(5.5), left: cm(7) },
      { cmd: 'setLocation', id: 'c', top: cm(10), left: cm(7) },
    ]);
  });

  it('distribuye en horizontal sin mover la vertical', () => {
    const at = (id: string, left: number): AlignBox => ({
      id,
      left,
      top: 9,
      width: 2,
      height: 1,
    });
    expect(distributeCommands([at('a', 0), at('b', 1), at('c', 8)], 'x')).toEqual([
      { cmd: 'setLocation', id: 'a', top: cm(9), left: cm(0) },
      { cmd: 'setLocation', id: 'b', top: cm(9), left: cm(4) },
      { cmd: 'setLocation', id: 'c', top: cm(9), left: cm(8) },
    ]);
  });
});
