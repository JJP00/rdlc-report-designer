import { describe, expect, it } from 'vitest';
import { appliedOf, undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';

const adapter = new TrueFormatXmlAdapter();

function open(name: string): {
  xml: string;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
  index: DocumentIndex;
} {
  const { xml } = corpusByName(name);
  const doc = adapter.parse(xml);
  return { xml, doc, index: DocumentIndex.build(doc.root) };
}

function firstTextboxWithGeometry(index: DocumentIndex): RdlcNode {
  for (const name of index.names()) {
    const node = index.get(name);
    if (node && node.tagName === 'Textbox' && node.child('Top') && node.child('Left')) return node;
  }
  throw new Error('El corpus no tiene textboxes con geometría');
}

function firstTopLevelTextbox(index: DocumentIndex): RdlcNode {
  for (const name of index.names()) {
    const node = index.get(name);
    if (
      node &&
      node.tagName === 'Textbox' &&
      node.child('Top') &&
      node.child('Left') &&
      !index.isNested(name)
    ) {
      return node;
    }
  }
  throw new Error('El corpus no tiene textboxes de primer nivel');
}

function bumpLastDigit(raw: string): string {
  const match = /^(.*?)(\d)(cm|mm|in|pt)$/.exec(raw);
  if (!match) throw new Error(`Sin dígito que incrementar en '${raw}'`);
  return `${match[1]}${(Number(match[2]) + 1) % 10}${match[3]}`;
}

function parseExpected(raw: string): { value: number; unit: 'cm' | 'mm' | 'in' | 'pt' } {
  const match = /^(\d+(?:\.\d+)?)(cm|mm|in|pt)$/.exec(raw);
  if (!match) throw new Error(`Longitud no parseable: '${raw}'`);
  return { value: Number(match[1]), unit: match[2] as 'cm' | 'mm' | 'in' | 'pt' };
}

describe('F1 · DocumentIndex', () => {
  it('indexa los nombres del corpus (unicidad y tamaño)', () => {
    const { index } = open('PalletOutput.rdlc');
    expect(index.size).toBeGreaterThan(5);
    expect(index.get('Tablix4')).toBeDefined();
    expect(index.get('no-existe')).toBeUndefined();
  });

  it('no pisa un item con un campo de DataSet del mismo nombre', () => {
    const { index } = open('SalesInvoiceESP.rdlc');
    expect(index.get('Description_Line')?.tagName).toBe('Textbox');
  });
});

describe('F1 · setLocation', () => {
  it('mueve el item y la inversa restaura los bytes exactos', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;
    const previousTop = target.child('Top')!.text()!;
    const previousLeft = target.child('Left')!.text()!;

    expect(doc.isDirty()).toBe(false);

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: 2.1, unit: 'cm' }, left: { value: 1.4, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(doc.isDirty()).toBe(true);
    const moved = adapter.serialize(doc);
    expect(moved).toContain('<Top>2.1cm</Top>');
    expect(moved).toContain('<Left>1.4cm</Left>');
    expect(moved).not.toBe(xml);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
    expect(target.child('Top')!.text()).toBe(previousTop);
    expect(target.child('Left')!.text()).toBe(previousLeft);
  });

  it('no altera ningún otro fragmento del documento (mismo tamaño y solo 2 valores)', () => {
    const { xml, doc, index } = open('BTCLoadingOrder.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;
    const oldTop = target.child('Top')!.text()!;
    const oldLeft = target.child('Left')!.text()!;
    const newTop = bumpLastDigit(oldTop);
    const newLeft = bumpLastDigit(oldLeft);

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setLocation',
        id,
        top: parseExpected(newTop),
        left: parseExpected(newLeft),
      },
    );
    expect(applied.isRight()).toBe(true);

    const moved = adapter.serialize(doc);
    expect(moved.length).toBe(xml.length);
    expect(
      moved
        .replace(`<Top>${newTop}</Top>`, `<Top>${oldTop}</Top>`)
        .replace(`<Left>${newLeft}</Left>`, `<Left>${oldLeft}</Left>`),
    ).toBe(xml);
  });

  it('rechaza ids inexistentes con E_COMMAND_REJECTED', () => {
    const { doc, index } = open('PalletOutput.rdlc');
    const result = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setLocation',
        id: 'NoExiste',
        top: { value: 1, unit: 'cm' },
        left: { value: 1, unit: 'cm' },
      },
    );
    expect(result.isLeft()).toBe(true);
    if (result.isLeft()) expect(result.value.reason).toBe('itemMissing');
    if (result.isLeft()) expect(result.value.code).toBe('E_COMMAND_REJECTED');
  });
});

describe('F1 · setText', () => {
  it('edita un valor y la inversa restaura el texto anterior', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setText', id, p: 0, r: 0, value: '=Fields!Item_No.Value' },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(adapter.serialize(doc)).toContain('=Fields!Item_No.Value');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('rechaza runs inexistentes', () => {
    const { doc, index } = open('PalletOutput.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;
    const result = applyCommand(
      { root: doc.root, index },
      { cmd: 'setText', id, p: 99, r: 99, value: 'x' },
    );
    expect(result.isLeft() && result.value.reason).toBe('runMissing');
  });
});

describe('F1 · setSize', () => {
  it('redimensiona y la inversa restaura los bytes exactos', () => {
    const { xml, doc, index } = open('SalesShipment.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setSize', id, width: { value: 5.5, unit: 'cm' }, height: { value: 1.2, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(adapter.serialize(doc)).toContain('<Width>5.5cm</Width>');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('F1 · límites de región (invariante: no salir del body/cabecera/pie)', () => {
  it('clampa la posición dentro del body y la inversa restaura los bytes', () => {
    const { xml, doc, index } = open('BTCLoadingOrder.rdlc');
    const target = firstTopLevelTextbox(index);
    const id = target.attribute('Name')!;
    const bounds = index.boundsOf(id);
    expect(bounds).toBeDefined();

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: 999, unit: 'cm' }, left: { value: 999, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const top = parseExpected(target.child('Top')!.text()!);
    const left = parseExpected(target.child('Left')!.text()!);
    const width = parseExpected(target.child('Width')!.text()!);
    const height = parseExpected(target.child('Height')!.text()!);

    expect(top.value + height.value).toBeLessThanOrEqual(bounds!.height.value + 1e-6);
    expect(left.value + width.value).toBeLessThanOrEqual(bounds!.width.value + 1e-6);

    const normalized = appliedOf(applied.value, id) as {
      top: { value: number };
      left: { value: number };
    };
    expect(normalized.top.value).toBeCloseTo(top.value, 5);
    expect(normalized.left.value).toBeCloseTo(left.value, 5);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('clampa a 0 las posiciones negativas', () => {
    const { doc, index } = open('SalesShipment.rdlc');
    const target = firstTextboxWithGeometry(index);
    const id = target.attribute('Name')!;

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: -5, unit: 'cm' }, left: { value: -3, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(target.child('Top')!.text()).toBe('0cm');
    expect(target.child('Left')!.text()).toBe('0cm');
  });

  it('un item del encabezado no puede salir del encabezado', () => {
    const { doc, index } = open('BTCLoadingOrder.rdlc');
    const headerName = index
      .names()
      .find(
        (name) =>
          index.regionOf(name) === 'pageHeader' &&
          !index.isNested(name) &&
          index.get(name)!.child('Top'),
      );
    expect(headerName).toBeDefined();
    const id = headerName!;
    const bounds = index.boundsOf(id);
    expect(bounds).toBeDefined();

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: 999, unit: 'cm' }, left: { value: 0, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const declared = doc.root
      .child('ReportSections')!
      .child('ReportSection')!
      .child('Page')!
      .child('PageHeader')!
      .child('Height')!
      .text()!;
    const top = parseExpected(index.get(id)!.child('Top')!.text()!);
    const height = parseExpected(index.get(id)!.child('Height')!.text()!);
    expect(top.value + height.value).toBeCloseTo(parseExpected(declared).value, 5);
  });

  it('setSize no deja que el item se salga de su región', () => {
    const { doc, index } = open('BTCLoadingOrder.rdlc');
    const target = firstTopLevelTextbox(index);
    const id = target.attribute('Name')!;
    const bounds = index.boundsOf(id);
    expect(bounds).toBeDefined();

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setSize', id, width: { value: 999, unit: 'cm' }, height: { value: 999, unit: 'cm' } },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const width = parseExpected(target.child('Width')!.text()!);
    const height = parseExpected(target.child('Height')!.text()!);
    const left = parseExpected(target.child('Left')!.text()!);
    const top = parseExpected(target.child('Top')!.text()!);
    expect(left.value + width.value).toBeLessThanOrEqual(bounds!.width.value + 1e-6);
    expect(top.value + height.value).toBeLessThanOrEqual(bounds!.height.value + 1e-6);
  });

  it('los items anidados se mueven en coordenadas de su contenedor (solo clamp a ≥ 0)', () => {
    const { doc, index } = open('PalletOutput.rdlc');

    const nestedName = index
      .names()
      .find((name) => index.isNested(name) && index.get(name)!.tagName === 'Textbox');
    expect(nestedName).toBeDefined();
    const id = nestedName!;
    expect(index.isNested(id)).toBe(true);
    expect(index.boundsOf(id)).toBeUndefined();

    const moved = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: 2.5, unit: 'cm' }, left: { value: 1.5, unit: 'cm' } },
    );
    expect(moved.isRight()).toBe(true);
    if (!moved.isRight()) return;
    expect(index.get(id)!.child('Top')!.text()).toBe('2.5cm');

    const negative = applyCommand(
      { root: doc.root, index },
      { cmd: 'setLocation', id, top: { value: -2, unit: 'cm' }, left: { value: -1, unit: 'cm' } },
    );
    expect(negative.isRight()).toBe(true);
    expect(index.get(id)!.child('Top')!.text()).toBe('0cm');
    expect(index.get(id)!.child('Left')!.text()).toBe('0cm');
  });
});

describe('F1 · inserción de nodos sin orden obligado por el XSD', () => {
  it('el `Visibility` nuevo de un miembro queda tras su cabecera y antes de `KeepWithGroup`', () => {
    const doc = adapter.parse(
      '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
        '<ReportSections><ReportSection><Body><ReportItems><Textbox Name="Boton" /><Tablix Name="T">' +
        '<TablixRowHierarchy><TablixMembers><TablixMember><TablixHeader /><KeepWithGroup>After</KeepWithGroup></TablixMember></TablixMembers></TablixRowHierarchy>' +
        '</Tablix></ReportItems></Body></ReportSection></ReportSections></Report>',
    );

    const applied = applyCommand(
      { root: doc.root, index: DocumentIndex.build(doc.root) },
      { cmd: 'setMemberToggleItem', id: 'T', axis: 'row', path: [0], item: 'Boton' },
    );

    expect(applied.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toContain(
      '<TablixHeader /><Visibility><ToggleItem>Boton</ToggleItem></Visibility><KeepWithGroup>',
    );
  });
});
