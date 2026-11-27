import { describe, expect, it } from 'vitest';
import { appliedOf, undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';

/**
 * F1 · `setBounds`: mover **y** redimensionar en un solo comando (tiradores de
 * la selección) para que el undo sea un único paso.
 */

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

describe('F1 · setBounds', () => {
  it('cambia posición y tamaño, y el undo restaura los bytes', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setBounds',
        id: 'Textbox25',
        top: { value: 3, unit: 'cm' },
        left: { value: 4, unit: 'cm' },
        width: { value: 7.5, unit: 'cm' },
        height: { value: 2, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const values = appliedOf(applied.value, 'Textbox25');
    expect(values).toMatchObject({
      top: { value: 3, unit: 'cm' },
      left: { value: 4, unit: 'cm' },
      width: { value: 7.5, unit: 'cm' },
      height: { value: 2, unit: 'cm' },
    });

    const output = adapter.serialize(doc);
    expect(output).toContain('<Width>7.5cm</Width>');
    expect(output).toContain('<Top>3cm</Top>');

    // Un solo inverso → un único paso de undo, byte a byte.
    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('normaliza a la región como setLocation + setSize (no se sale de la banda)', () => {
    // `Textbox1` de BTCWhseShipment es de primer nivel (PalletOutput los tiene
    // todos dentro del tablix, y ahí el dominio no clampa).
    // Vive en el encabezado: manda su alto (6.41766 cm), no el del cuerpo.
    const { doc, index } = open('BTCWhseShipment.rdlc');
    const topLevel = 'Textbox1';
    expect(index.regionOf(topLevel)).toBe('pageHeader');
    expect(index.isNested(topLevel)).toBe(false);
    const sectionWidth = Number.parseFloat(
      doc.root.child('ReportSections')!.child('ReportSection')!.child('Width')!.text()!,
    );

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setBounds',
        id: topLevel,
        top: { value: 999, unit: 'cm' },
        left: { value: 999, unit: 'cm' },
        width: { value: 5, unit: 'cm' },
        height: { value: 1, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    // Pegado a la esquina inferior derecha, sin perder el tamaño pedido.
    const values = appliedOf(applied.value, topLevel) as {
      top: { value: number };
      left: { value: number };
      width: { value: number };
      height: { value: number };
    };
    expect(values.width.value).toBe(5);
    expect(values.height.value).toBe(1);
    expect(values.left.value).toBeCloseTo(sectionWidth - 5, 5);
    expect(values.top.value).toBeCloseTo(6.41766 - 1, 5);
  });

  it('encoger por la esquina noroeste funciona (top/left suben y el tamaño baja)', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');
    const textbox = index.get('Textbox25')!;

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setBounds',
        id: 'Textbox25',
        top: { value: 0.5, unit: 'cm' },
        left: { value: 0.5, unit: 'cm' },
        width: { value: 4, unit: 'cm' },
        height: { value: 0.5, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(['Top', 'Left', 'Width', 'Height'].map((tag) => textbox.child(tag)?.text())).toEqual([
      '0.5cm',
      '0.5cm',
      '4cm',
      '0.5cm',
    ]);

    expect(undoAll({ root: doc.root, index }, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('F1 · setBounds · undo byte-exacto', () => {
  const XML =
    '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
    '<ReportSections><ReportSection><Body><ReportItems>' +
    '<Textbox Name="SinGeometria" />' +
    '<Textbox Name="Colocado"><Top>2cm</Top><Left>3cm</Left><Height>1cm</Height><Width>4cm</Width></Textbox>' +
    '<Rectangle Name="Caja"><ReportItems><Textbox Name="Hijo" /></ReportItems><Height>2cm</Height><Width>3cm</Width></Rectangle>' +
    '</ReportItems><Height>10cm</Height></Body><Width>15cm</Width></ReportSection></ReportSections></Report>';

  it.each([
    ['un item colocado (recupera su posición y tamaño)', 'Colocado'],
    ['un item sin geometría (no quedan etiquetas nuevas)', 'SinGeometria'],
    ['un hijo sin geometría que hace crecer su rectángulo', 'Hijo'],
  ])('%s', (_name, id) => {
    const doc = adapter.parse(XML);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };

    const applied = applyCommand(ctx, {
      cmd: 'setBounds',
      id,
      top: { value: 4, unit: 'cm' },
      left: { value: 5, unit: 'cm' },
      width: { value: 6, unit: 'cm' },
      height: { value: 2, unit: 'cm' },
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(ctx.index.get(id)!.child('Left')?.text()).toBe('5cm');
    expect(ctx.index.get(id)!.child('Width')?.text()).toBe('6cm');

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(XML);
  });
});

describe('F1 · setBounds · lo que el inverso no recupera', () => {
  const box = (name: string, top: string, left: string, width: string): string =>
    `<Textbox Name="${name}"><Top>${top}</Top><Left>${left}</Left><Height>1cm</Height><Width>${width}</Width></Textbox>`;

  // BUG: el inverso es otro `setBounds` con las medidas **leídas**: las reescribe
  // en formato canónico (una unidad que no se parsea, como `pc`, vuelve como
  // `0cm`), las ajusta a la banda y puede hacer crecer el rectángulo. Los
  // inversos de `setSize`/`setLocation` ya restauran el texto tal cual.
  it.fails.each([
    ['un número no canónico', box('A', '2.50cm', '1cm', '2cm')],
    ['una medida en picas', box('A', '1pc', '1cm', '2cm')],
    ['un item que ya se salía de su banda', box('A', '0cm', '0cm', '20cm')],
    [
      'un hermano que ya se salía del rectángulo',
      `<Rectangle Name="R"><ReportItems>${box('A', '0cm', '0cm', '1cm')}${box('B', '0cm', '3cm', '3cm')}</ReportItems><Height>3cm</Height><Width>4cm</Width></Rectangle>`,
    ],
  ])('el undo es byte-exacto con %s', (_name, items) => {
    const xml =
      '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
      `<ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>10cm</Height></Body><Width>15cm</Width></ReportSection></ReportSections></Report>`;
    const doc = adapter.parse(xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };

    const applied = applyCommand(ctx, {
      cmd: 'setBounds',
      id: 'A',
      top: { value: 1, unit: 'cm' },
      left: { value: 1, unit: 'cm' },
      width: { value: 2, unit: 'cm' },
      height: { value: 1, unit: 'cm' },
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(xml);
  });
});
