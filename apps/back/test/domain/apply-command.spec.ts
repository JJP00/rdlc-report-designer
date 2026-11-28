import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { DomainCommand } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * Despachador de comandos: lo que no implementa se rechaza, cada comando es una
 * transacción (atómica y reversible) y `insertClones` es un solo paso.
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

describe('applyCommand · transacción', () => {
  const ITEMS = `<Textbox Name="A"><Paragraphs><Paragraph><TextRuns><TextRun><Value>uno</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;
  const setText = { cmd: 'setText', id: 'A', p: 0, r: 0, value: 'dos' } as const;
  const rename = { cmd: 'setName', id: 'A', name: 'B' } as const;

  it('undo y redo son byte-exactos', () => {
    const { source, doc, ctx } = open(ITEMS);

    const result = applyCommand(ctx, rename);
    if (!result.isRight()) throw new Error('rechazado');
    const edited = adapter.serialize(doc);

    result.value.change.undo();
    expect(adapter.serialize(doc)).toBe(source);
    result.value.change.redo();
    expect(adapter.serialize(doc)).toBe(edited);
  });

  it('un lote rechazado no deja nada, aunque renombre lo que antes editó', () => {
    const { source, doc, ctx } = open(ITEMS);

    // `setText` no se admite en el `batch` del contrato: aquí se prueba el dominio.
    const result = applyCommand(ctx, {
      cmd: 'batch',
      commands: [setText, rename, { cmd: 'deleteItem', id: 'NoExiste' }],
    } as unknown as DomainCommand);

    expect(result.isLeft()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('un comando que lanza a medias deja el documento como estaba', () => {
    const { source, doc, ctx } = open(ITEMS);
    const failing = {
      cmd: 'setPageSize',
      width: { value: 21, unit: 'cm' },
      get height(): never {
        throw new Error('fallo a medias');
      },
    } as unknown as DomainCommand;

    expect(() => applyCommand(ctx, failing)).toThrow('fallo a medias');
    expect(adapter.serialize(doc)).toBe(source);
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
