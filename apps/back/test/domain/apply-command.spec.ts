import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import {
  inverseCommands,
  type DomainCommand,
} from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * Despachador de comandos: lo que no implementa se rechaza, los internos del
 * journal (undo) hacen su cambio y `insertClones` es un solo paso atómico.
 */

const adapter = new TrueFormatXmlAdapter();

function open(items: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>10cm</Height></Body><Width>20cm</Width></ReportSection></ReportSections>
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

function box(name: string, top: number): string {
  return `<Rectangle Name="${name}"><Top>${top}cm</Top><Left>1cm</Left><Height>1cm</Height><Width>2cm</Width></Rectangle>`;
}

describe('applyCommand', () => {
  it('un comando que no existe se rechaza con su nombre (nunca se ignora)', () => {
    const { source, doc, ctx } = open(box('A', 0));

    const result = applyCommand(ctx, { cmd: 'noExiste' } as unknown as DomainCommand);

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({
      code: 'E_COMMAND_REJECTED',
      reason: 'commandNotImplemented',
      params: { cmd: 'noExiste' },
    });
    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('applyCommand · internos del journal', () => {
  const ITEMS = `<Rectangle Name="A"><ToolTip>uno</ToolTip></Rectangle><Rectangle Name="B"></Rectangle>`;

  type Nodes = { a: RdlcNode; b: RdlcNode };

  it.each<[string, (nodes: Nodes) => DomainCommand, string]>([
    ['removeNode', ({ b }) => ({ cmd: 'removeNode', node: b }), '<Rectangle Name="A">'],
    [
      'setNodeText',
      ({ a }) => ({ cmd: 'setNodeText', node: a.child('ToolTip')!, value: 'dos' }),
      '<ToolTip>dos</ToolTip>',
    ],
    [
      'setAttribute',
      ({ a }) => ({ cmd: 'setAttribute', node: a, name: 'Name', value: 'C' }),
      '<Rectangle Name="C">',
    ],
    [
      'moveNode',
      ({ a, b }) => ({ cmd: 'moveNode', node: a.child('ToolTip')!, container: b, index: 0 }),
      '<Rectangle Name="A"></Rectangle><Rectangle Name="B"><ToolTip>uno</ToolTip></Rectangle>',
    ],
  ])('%s aplica su cambio y no genera inversos', (_cmd, build, expected) => {
    const { source, doc, ctx } = open(ITEMS);

    const result = applyCommand(ctx, build({ a: ctx.index.get('A')!, b: ctx.index.get('B')! }));
    expect(result.isRight()).toBe(true);
    if (!result.isRight()) return;

    const output = adapter.serialize(doc);
    expect(output).not.toBe(source);
    expect(output).toContain(expected);
    expect(inverseCommands(result.value)).toEqual([]);
  });

  it('restoreNode reinserta en el índice pedido y su inverso lo vuelve a quitar', () => {
    const { source, doc, ctx } = open(box('A', 0) + box('B', 2));
    const items = ctx.index.get('A')!.parent!;
    const first = ctx.index.get('A')!;
    first.remove();
    const removed = adapter.serialize(doc);

    const restored = applyCommand(ctx, {
      cmd: 'restoreNode',
      node: first,
      container: items,
      index: 0,
      name: 'A',
    });
    expect(restored.isRight()).toBe(true);
    if (!restored.isRight()) return;
    expect(adapter.serialize(doc)).toBe(source);

    expect(undoAll(ctx, restored.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(removed);
  });
});

describe('applyCommand · insertClones (pegado múltiple)', () => {
  it('inserta los clones seguidos y en orden, con nombres distintos y un solo undo', () => {
    const { source, doc, ctx } = open(box('A', 0) + box('B', 2));
    const sources = [ctx.index.get('B')!.clone(), ctx.index.get('A')!.clone()];

    const applied = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: { kind: 'body' },
      index: 1,
      sources,
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const items = ctx.index.get('A')!.parent!.children();
    const names = items.map((item) => item.attribute('Name'));
    const [first, second] = applied.value.createdIds ?? [];
    expect(first).not.toBe(second);
    expect(names).toEqual(['A', first, second, 'B']);
    // El primer clon es el de la primera fuente (B, a 2 cm).
    expect(items[1]?.child('Top')?.text()).toBe('2cm');
    expect(items[2]?.child('Top')?.text()).toBe('0cm');
    expect(applied.value.applied?.map((entry) => entry.id)).toEqual([first, second]);
    expect(applied.value.applied?.[0]?.values).toMatchObject({ top: { value: 2, unit: 'cm' } });
    expect(applied.value.snapshotOut).toBe(true);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('si un clon no entra, no queda ninguno (atómico)', () => {
    // La cabecera está vacía: admite el primer clon y rechaza el segundo.
    const tablix = `<Tablix Name="X"><TablixRowHierarchy><TablixMembers><TablixMember><TablixHeader><Size>2cm</Size><CellContents></CellContents></TablixHeader></TablixMember></TablixMembers></TablixRowHierarchy></Tablix>`;
    const { source, doc, ctx } = open(box('A', 0) + tablix);
    const clone = ctx.index.get('A')!.clone();

    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: { kind: 'tablixHeader', id: 'X', axis: 'row', path: [0] },
      index: 0,
      sources: [clone, clone],
    });

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ reason: 'headerCellOccupied' });
    expect(adapter.serialize(doc)).toBe(source);
  });
});
