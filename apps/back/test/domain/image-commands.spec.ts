import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import { appliedOf, undoAll } from './command-test-utils.js';

/** F1 — opciones de `<Image>`: origen, campo/expresión, MIME y ajuste. */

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

/** Informe de laboratorio con los items indicados en el cuerpo. */
function openLab(items: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems></Body></ReportSection></ReportSections>
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

describe('F1 · setImageOptions', () => {
  it('cambia origen/valor/MIME y el undo restaura los bytes exactos', () => {
    const { xml, doc, index } = open('SalesInvoiceESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setImageOptions',
        id: 'Image1',
        source: 'Database',
        value: '=Fields!CompanyPicture.Value',
        mimeType: 'image/jpeg',
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const output = adapter.serialize(doc);
    expect(output).toContain('<Value>=Fields!CompanyPicture.Value</Value>');
    expect(output).toContain('<MIMEType>image/jpeg</MIMEType>');
    expect(appliedOf(applied.value, 'Image1')).toMatchObject({
      source: 'Database',
      mimeType: 'image/jpeg',
    });

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('pasar a origen External con URL (y volver)', () => {
    const { xml, doc, index } = open('SalesShipment.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setImageOptions',
        id: 'Image1',
        source: 'External',
        value: 'https://intranet/logo.png',
        mimeType: null,
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const output = adapter.serialize(doc);
    expect(output).toContain('<Source>External</Source>');
    expect(output).toContain('<Value>https://intranet/logo.png</Value>');
    expect(output).not.toContain('<MIMEType>');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it.each([
    ['un item que no es imagen', 'Textbox25', 'notAnImage'],
    ['un item inexistente', 'NoExiste', 'itemMissing'],
  ])('rechaza %s con su id y no toca el documento', (_title, id, reason) => {
    const { xml, doc, index } = open('PalletOutput.rdlc');
    const result = applyCommand(
      { root: doc.root, index },
      { cmd: 'setImageOptions', id, source: 'Database' },
    );
    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ code: 'E_COMMAND_REJECTED', reason, params: { id } });
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('cambia el ajuste (Sizing) existente, `applied` lleva solo lo declarado y el undo es exacto', () => {
    const { source, doc, ctx } = openLab(
      '<Image Name="I"><Source>External</Source><Value>a.png</Value><Sizing>Fit</Sizing></Image>',
    );

    const applied = applyCommand(ctx, { cmd: 'setImageOptions', id: 'I', sizing: 'Clip' });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(applied.value.applied).toHaveLength(1);
    expect(applied.value.applied?.[0]?.values).toStrictEqual({
      source: 'External',
      value: 'a.png',
      sizing: 'Clip',
    });
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('crea las propiedades que faltan y el undo las quita', () => {
    const { source, doc, ctx } = openLab('<Image Name="I"><Source>External</Source></Image>');

    const applied = applyCommand(ctx, {
      cmd: 'setImageOptions',
      id: 'I',
      value: 'a.png',
      mimeType: 'image/png',
      sizing: 'AutoSize',
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(
      ctx.index
        .get('I')
        ?.children()
        .map((child) => child.tagName),
    ).toEqual(['Source', 'Value', 'MIMEType', 'Sizing']);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('quitar lo que no está declarado no cambia el XML, tampoco al deshacer', () => {
    const { source, doc, ctx } = openLab('<Image Name="I"><Source>External</Source></Image>');

    const applied = applyCommand(ctx, {
      cmd: 'setImageOptions',
      id: 'I',
      mimeType: null,
      sizing: null,
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(adapter.serialize(doc)).toBe(source);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('el undo solo toca los campos del parche', () => {
    const { ctx, doc } = openLab(
      '<Image Name="I"><Source>External</Source><Value>a.png</Value></Image>',
    );

    const applied = applyCommand(ctx, { cmd: 'setImageOptions', id: 'I', value: 'b.png' });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    // Un cambio posterior en otro campo no lo puede pisar el undo del primero.
    const other = applyCommand(ctx, { cmd: 'setImageOptions', id: 'I', source: 'Database' });
    expect(other.isRight()).toBe(true);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toContain(
      '<Image Name="I"><Source>Database</Source><Value>a.png</Value></Image>',
    );
  });

  /*
   * Regresión, antes del arreglo: al quitar una propiedad, el inverso la vuelve a crear con
   * `insertCanonical`, que no la devuelve a su sitio. Con el orden de BC
   * (`…Sizing, Top, Left, …, Style`), `Sizing` o el último de los cuatro
   * reaparece al final del `<Image>`: pasa en las imágenes del corpus.
   */
  it('regresión: quitar Sizing de una imagen del corpus y deshacer es byte-exacto', () => {
    const { xml, doc, index } = open('SalesInvoiceESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setImageOptions', id: 'Image1', sizing: null },
    );
    if (applied.isLeft()) throw new Error(applied.value.reason);
    expect(index.get('Image1')?.child('Sizing')).toBeUndefined();
    expect(undoAll({ root: doc.root, index }, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(xml);
  });
});
