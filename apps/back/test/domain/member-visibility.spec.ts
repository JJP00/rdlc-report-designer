import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RdlcCommand } from '@rdlc-designer/contracts';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { corpusByName } from '../golden/fixtures.js';

/**
 * `setMemberVisibility`: visibilidad (`<Visibility><Hidden>`) de filas,
 * columnas y grupos de un Tablix sobre `TablixMember`, con la **misma** ruta
 * que la proyección (`path`). Undo byte-exacto y XSD válido.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

function open(name: string): {
  xml: string;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
  index: DocumentIndex;
} {
  const { xml } = corpusByName(name);
  const doc = adapter.parse(xml);
  return { xml, doc, index: DocumentIndex.build(doc.root) };
}

function memberRoot(tablix: RdlcNode | undefined, axis: 'row' | 'column'): RdlcNode | undefined {
  const tag = axis === 'row' ? 'TablixRowHierarchy' : 'TablixColumnHierarchy';
  return tablix?.child(tag)?.child('TablixMembers');
}

function memberAt(root: RdlcNode | undefined, path: number[]): RdlcNode | undefined {
  let container = root;
  let member: RdlcNode | undefined;
  for (const index of path) {
    member = container?.children('TablixMember')[index];
    if (!member) return undefined;
    const nested = member.child('TablixMembers');
    if (nested) container = nested;
  }
  return member;
}

function hiddenOf(member: RdlcNode | undefined): string | undefined {
  return member?.child('Visibility')?.child('Hidden')?.text();
}

function expectValid(doc: ReturnType<TrueFormatXmlAdapter['parse']>): void {
  const problems = validator.validate(adapter.serialize(doc)).problems;
  expect(problems, problems.join(' | ')).toEqual([]);
}

describe('F2 · setMemberVisibility', () => {
  it('oculta una fila y una columna, y el undo es exacto', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const row = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable2', axis: 'row', path: [0], hidden: true },
    );
    expect(row.isRight()).toBe(true);
    if (!row.isRight()) return;
    expect(hiddenOf(memberAt(memberRoot(index.get('LinesTable2'), 'row'), [0]))).toBe('true');
    expect(row.value.snapshotOut).toBe(true);
    expectValid(doc);

    const column = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setMemberVisibility',
        id: 'LinesTable2',
        axis: 'column',
        path: [0],
        hidden: '=Fields!BTCIsServiceInvoice.Value',
      },
    );
    expect(column.isRight()).toBe(true);
    if (!column.isRight()) return;
    expect(hiddenOf(memberAt(memberRoot(index.get('LinesTable2'), 'column'), [0]))).toBe(
      '=Fields!BTCIsServiceInvoice.Value',
    );
    expectValid(doc);

    // Deshacer en orden inverso al de aplicación.
    const undoColumn = undoAll({ root: doc.root, index }, column.value);
    expect(undoColumn.isRight()).toBe(true);
    const undoRow = undoAll({ root: doc.root, index }, row.value);
    expect(undoRow.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('llega a un grupo y a sus hojas anidadas', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    const root = memberRoot(index.get('LinesTable'), 'row');
    // La jerarquía de LinesTable tiene un grupo en la posición 2 con dos hojas.
    expect(root?.children('TablixMember')[2]?.child('TablixMembers')).toBeDefined();

    const group = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable', axis: 'row', path: [2], hidden: true },
    );
    expect(group.isRight()).toBe(true);
    if (!group.isRight()) return;
    expect(hiddenOf(memberAt(root, [2]))).toBe('true');

    const leaf = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setMemberVisibility',
        id: 'LinesTable',
        axis: 'row',
        path: [2, 1],
        hidden: '=Fields!X.Value',
      },
    );
    expect(leaf.isRight()).toBe(true);
    if (!leaf.isRight()) return;
    expect(hiddenOf(memberAt(root, [2, 1]))).toBe('=Fields!X.Value');
    // El grupo no se toca al ocultar su hoja.
    expect(hiddenOf(memberAt(root, [2]))).toBe('true');
    expectValid(doc);

    const undoLeaf = undoAll({ root: doc.root, index }, leaf.value);
    expect(undoLeaf.isRight()).toBe(true);
    const undoGroup = undoAll({ root: doc.root, index }, group.value);
    expect(undoGroup.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('con null quita la visibilidad del miembro (y el bloque si queda vacío)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable2', axis: 'row', path: [1], hidden: true },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const cleared = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable2', axis: 'row', path: [1], hidden: null },
    );
    expect(cleared.isRight()).toBe(true);
    if (!cleared.isRight()) return;
    expect(
      memberAt(memberRoot(index.get('LinesTable2'), 'row'), [1])?.child('Visibility'),
    ).toBeUndefined();
    expectValid(doc);

    const undoClear = undoAll({ root: doc.root, index }, cleared.value);
    expect(undoClear.isRight()).toBe(true);
    expect(hiddenOf(memberAt(memberRoot(index.get('LinesTable2'), 'row'), [1]))).toBe('true');
    const undoApply = undoAll({ root: doc.root, index }, applied.value);
    expect(undoApply.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('rechaza rutas inexistentes, ejes sin jerarquía y expresiones vacías', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const badPath = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable2', axis: 'row', path: [99], hidden: true },
    );
    expect(badPath.isLeft()).toBe(true);
    if (badPath.isLeft()) expect(badPath.value.reason).toBe('rowPathMissing');

    const notTablix = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'Textbox4', axis: 'row', path: [0], hidden: true },
    );
    expect(notTablix.isLeft()).toBe(true);
    if (notTablix.isLeft()) expect(notTablix.value.reason).toBe('tablixHasNoRowHierarchy');

    const empty = applyCommand(
      { root: doc.root, index },
      { cmd: 'setMemberVisibility', id: 'LinesTable2', axis: 'row', path: [0], hidden: '  ' },
    );
    expect(empty.isLeft()).toBe(true);
    if (empty.isLeft()) expect(empty.value.reason).toBe('visibilityExpressionEmpty');

    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('setMemberToggleItem · forma del XML, no-ops y rechazos', () => {
  /** Tablix mínimo: un solo miembro de fila con el contenido dado. */
  function openMember(inner: string) {
    const doc = adapter.parse(`<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems><Tablix Name="T"><TablixRowHierarchy><TablixMembers><TablixMember>${inner}</TablixMember></TablixMembers></TablixRowHierarchy></Tablix></ReportItems></Body></ReportSection></ReportSections>
</Report>`);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
    const member = (): RdlcNode => memberAt(memberRoot(ctx.index.get('T'), 'row'), [0])!;
    return { doc, ctx, member, before: adapter.serialize(doc) };
  }

  const toggle = (item: string | null): RdlcCommand => ({
    cmd: 'setMemberToggleItem',
    id: 'T',
    axis: 'row',
    path: [0],
    item,
  });

  /** Hijos del miembro en orden; de `Visibility`, sus hijos como `tag=texto`. */
  const shape = (member: RdlcNode): (string | string[])[] =>
    member
      .children()
      .map((child) =>
        child.tagName === 'Visibility'
          ? child.children().map((node) => `${node.tagName}=${node.text()}`)
          : child.tagName,
      );

  it.each([
    [
      'con Hidden: ToggleItem (recortado) va detrás',
      '<Visibility><Hidden>true</Hidden></Visibility>',
      ' Caja ',
      [['Hidden=true', 'ToggleItem=Caja']],
    ],
    [
      'con otro ToggleItem: cambia su texto',
      '<Visibility><ToggleItem>Vieja</ToggleItem><Hidden>true</Hidden></Visibility>',
      'Caja',
      [['ToggleItem=Caja', 'Hidden=true']],
    ],
    [
      'quitar el único hijo quita también Visibility',
      '<Visibility><ToggleItem>Caja</ToggleItem></Visibility><KeepWithGroup>After</KeepWithGroup>',
      null,
      ['KeepWithGroup'],
    ],
    [
      'una cadena en blanco también lo quita',
      '<Visibility><Hidden>true</Hidden><ToggleItem>Caja</ToggleItem></Visibility>',
      '   ',
      [['Hidden=true']],
    ],
  ])('%s (y el undo es byte-exacto)', (_, inner, item, expected) => {
    const { doc, ctx, member, before } = openMember(inner);
    const applied = applyCommand(ctx, toggle(item));
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(shape(member())).toEqual(expected);
    expect(applied.value.snapshotOut).toBe(true);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it.each([
    ['TablixHeader', '<TablixHeader><Size>1cm</Size><CellContents /></TablixHeader>'],
    ['TablixMembers', '<TablixMembers><TablixMember /></TablixMembers>'],
    ['CustomProperties', '<CustomProperties />'],
    ['FixedData', '<FixedData>true</FixedData>'],
  ])('una Visibility nueva queda detrás de %s y el undo la quita', (tag, previous) => {
    const { doc, ctx, member, before } = openMember(
      `${previous}<KeepWithGroup>After</KeepWithGroup>`,
    );
    const applied = applyCommand(ctx, toggle('Caja'));
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(shape(member())).toEqual([tag, ['ToggleItem=Caja'], 'KeepWithGroup']);
    expect(applied.value.snapshotOut).toBe(true);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(before);
  });

  it.each([
    ['quitarlo sin Visibility', '<Group Name="G" />', null],
    [
      'quitarlo con Visibility sin ToggleItem',
      '<Visibility><Hidden>true</Hidden></Visibility>',
      '',
    ],
    ['repetir el item actual', '<Visibility><ToggleItem>Caja</ToggleItem></Visibility>', ' Caja'],
  ])('no-op: %s', (_, inner, item) => {
    const { doc, ctx, before } = openMember(inner);
    const applied = applyCommand(ctx, toggle(item));

    expect(applied.isRight() && applied.value).toEqual({
      change: expect.objectContaining({ isEmpty: true }),
    });
    expect(adapter.serialize(doc)).toBe(before);
  });

  describe.each([
    ['setMemberToggleItem', { cmd: 'setMemberToggleItem', item: 'Caja' } as const],
    ['setMemberVisibility', { cmd: 'setMemberVisibility', hidden: true } as const],
  ])('%s · miembro no localizado', (_, command) => {
    it.each([
      ['item inexistente', 'X', 'row', [0], 'itemMissing', { id: 'X' }],
      ['sin jerarquía de columnas', 'T', 'column', [0], 'tablixHasNoColumnHierarchy', { id: 'T' }],
      ['ruta inexistente', 'T', 'row', [4, 2], 'rowPathMissing', { id: 'T', path: '4.2' }],
    ] as const)('%s', (_name, id, axis, path, reason, params) => {
      const { doc, ctx, before } = openMember('<Group Name="G" />');
      const result = applyCommand(ctx, { ...command, id, axis, path: [...path] });

      expect(result.isLeft() && result.value).toMatchObject({
        code: 'E_COMMAND_REJECTED',
        reason,
        params,
      });
      expect(adapter.serialize(doc)).toBe(before);
    });
  });
});
