import type { TablixMemberDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import {
  ensureExpression,
  groupPropertiesCommands,
  groupPropertiesDraft,
  isGroupPropertiesValid,
  newExpressionDraft,
  newSortDraft,
  type GroupPropertiesDraft,
} from './groupProperties';
import { groupResizeCommands, type GroupResizeMember } from './groupResize';
import type { BoxCm } from './resize';

describe('borradores del grupo', () => {
  it.each([
    ['', null],
    ['   ', null],
    ['=', null],
    [' = ', null],
    [' Fields!A.Value ', '=Fields!A.Value'],
    [' =1 ', '=1'],
    ['a=', '=a='],
  ])('«%s» queda como %s', (value, expected) => {
    expect(ensureExpression(value)).toBe(expected);
  });

  it('las filas nuevas tienen identidad propia y valores iniciales', () => {
    const sort = newSortDraft();
    expect(sort).toStrictEqual({ id: expect.any(String), expression: '', direction: 'Ascending' });
    expect(newSortDraft().id).not.toBe(sort.id);
    expect(newExpressionDraft('=1')).toStrictEqual({ id: expect.any(String), expression: '=1' });
  });

  const bare: TablixMemberDto = { path: [0], total: 'none', children: [] };

  it('un miembro sin opciones da un borrador en blanco', () => {
    expect(groupPropertiesDraft(bare)).toStrictEqual({
      name: '',
      expressions: [{ id: expect.any(String), expression: '' }],
      pageBreaks: { between: false, start: false, end: false },
      sorting: [],
      hidden: null,
      toggleItem: null,
    });
  });

  it.each([
    ['Between', { between: true, start: false, end: false }],
    ['Start', { between: false, start: true, end: false }],
    ['End', { between: false, start: false, end: true }],
  ] as const)('el salto «%s» marca solo lo suyo', (value, expected) => {
    expect(groupPropertiesDraft({ ...bare, pageBreaks: [value] }).pageBreaks).toEqual(expected);
  });

  const draft = (): GroupPropertiesDraft => ({
    name: 'G',
    expressions: [newExpressionDraft('=a'), newExpressionDraft('=b')],
    pageBreaks: { between: false, start: false, end: false },
    sorting: [
      { ...newSortDraft(), expression: '=a' },
      { ...newSortDraft(), expression: '=b', direction: 'Descending' },
    ],
    hidden: null,
    toggleItem: null,
  });
  const commands = (change: (after: GroupPropertiesDraft) => void) => {
    const before = draft();
    const after = structuredClone(before);
    change(after);
    return groupPropertiesCommands('t', 'row', [0], before, after).map((command) => command.cmd);
  };

  it('sin cambios no hay comandos', () => {
    expect(commands(() => {})).toEqual([]);
  });

  it.each<[string, (after: GroupPropertiesDraft) => void, string]>([
    ['quitar una expresión', (d) => d.expressions.pop(), 'setGroupExpressions'],
    [
      'añadir una expresión',
      (d) => d.expressions.push(newExpressionDraft('=c')),
      'setGroupExpressions',
    ],
    ['cambiar la segunda', (d) => (d.expressions[1]!.expression = '=z'), 'setGroupExpressions'],
    ['salto entre', (d) => (d.pageBreaks.between = true), 'setGroupPageBreaks'],
    ['salto al inicio', (d) => (d.pageBreaks.start = true), 'setGroupPageBreaks'],
    ['salto al final', (d) => (d.pageBreaks.end = true), 'setGroupPageBreaks'],
    ['quitar un orden', (d) => d.sorting.pop(), 'setGroupSorting'],
    ['añadir un orden', (d) => d.sorting.push(newSortDraft()), 'setGroupSorting'],
    ['otra expresión de orden', (d) => (d.sorting[1]!.expression = '=z'), 'setGroupSorting'],
    ['otra dirección', (d) => (d.sorting[1]!.direction = 'Ascending'), 'setGroupSorting'],
  ])('%s genera solo %s', (_, change, expected) => {
    expect(commands(change)).toEqual([expected]);
  });

  it.each(['', '   '])('un nombre en blanco («%s») no renombra', (name) => {
    expect(commands((d) => (d.name = name))).toEqual([]);
  });

  it.each<[string, Partial<GroupPropertiesDraft>, boolean]>([
    ['completo', {}, true],
    ['sin ordenación', { sorting: [] }, true],
    ['nombre en blanco', { name: '  ' }, false],
    ['sin expresiones', { expressions: [] }, false],
    [
      'una expresión vacía entre válidas',
      { expressions: [newExpressionDraft('=a'), newExpressionDraft(' = ')] },
      false,
    ],
    ['un orden vacío', { sorting: [newSortDraft()] }, false],
  ])('%s es válido: %s', (_, patch, valid) => {
    expect(isGroupPropertiesValid({ ...draft(), ...patch })).toBe(valid);
  });
});

describe('redimensionado en bloque: casos límite', () => {
  const box: BoxCm = { top: 1, left: 1, width: 2, height: 2 };
  const member: GroupResizeMember = { id: 'a', box, frame: box };

  it('una caja de partida sin tamaño no escala', () => {
    const flat = { ...box, width: 0, height: 0 };
    expect(groupResizeCommands([member], flat, { ...flat, width: 5, height: 5 })).toEqual([]);
  });

  it.each(['top', 'left', 'width', 'height'] as const)(
    'un cambio solo en «%s» genera comando',
    (key) => {
      const frame = { ...box, [key]: box[key] + 1 };
      const start = box;
      const next = key === 'width' || key === 'height' ? frame : { ...box, [key]: frame[key] };
      expect(groupResizeCommands([member], start, next)).toHaveLength(1);
    },
  );

  it('un Tablix sin cabeceras declaradas usa el marco entero', () => {
    const [command] = groupResizeCommands([{ ...member, tablix: true }], box, {
      ...box,
      width: 4,
    });
    expect(command).toMatchObject({ cmd: 'resizeTable', width: { value: 4 } });
  });

  it('un item corriente escala su caja declarada, no el marco medido', () => {
    const measured = { ...member, frame: { ...box, width: 10, height: 10 } };
    const start = { top: 1, left: 1, width: 10, height: 10 };
    const [command] = groupResizeCommands([measured], start, { ...start, width: 20 });
    expect(command).toMatchObject({
      cmd: 'setBounds',
      width: { value: 4 },
      height: { value: 2 },
    });
  });
});
