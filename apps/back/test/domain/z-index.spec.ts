import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import { undoAll } from './command-test-utils.js';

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

function openLab(items: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems></Body></ReportSection></ReportSections>
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

function textboxSlice(output: string, id: string): string {
  const start = output.indexOf(`Name="${id}"`);
  return output.slice(start, output.indexOf('</Textbox>', start));
}

describe('F1 · setZIndex', () => {
  it('escribe el ZIndex (creándolo en orden canónico) y el undo es exacto', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setZIndex', id: 'Textbox4', zIndex: 8 },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(applied.value.applied?.[0]).toMatchObject({
      id: 'Textbox4',
      values: { zIndex: 8 },
    });

    expect(textboxSlice(adapter.serialize(doc), 'Textbox4')).toContain('<ZIndex>8</ZIndex>');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('zIndex 0 quita la etiqueta (el valor por defecto no se declara)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setZIndex', id: 'Textbox17', zIndex: 0 },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(textboxSlice(adapter.serialize(doc), 'Textbox17')).not.toContain('<ZIndex>');
    expect(textboxSlice(adapter.serialize(doc), 'Textbox4')).not.toContain('<ZIndex>');
    expect(applied.value.applied).toEqual([{ id: 'Textbox17', values: { zIndex: 0 } }]);
    expect(applied.value.snapshotOut).toBeUndefined();

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('un valor negativo manda el item detrás de todos (corre a los hermanos)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setZIndex', id: 'Textbox18', zIndex: -1 },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(applied.value.snapshotOut).toBe(true);

    const output = adapter.serialize(doc);
    const moved = textboxSlice(output, 'Textbox18');
    expect(moved).not.toContain('<ZIndex>');
    expect(textboxSlice(output, 'Textbox4')).toContain('<ZIndex>1</ZIndex>');
    expect(textboxSlice(output, 'Textbox17')).toContain('<ZIndex>2</ZIndex>');
    expect(textboxSlice(output, 'Textbox21')).toContain('<ZIndex>7</ZIndex>');

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('rechaza items inexistentes', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');
    const result = applyCommand(
      { root: doc.root, index },
      { cmd: 'setZIndex', id: 'NoExiste', zIndex: 1 },
    );
    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ reason: 'itemMissing', params: { id: 'NoExiste' } });
  });

  it.each([
    ['cambia el valor existente', '<ZIndex>1</ZIndex>', 5, '<ZIndex>5</ZIndex>'],
    ['repetir el valor no cambia nada', '<ZIndex>1</ZIndex>', 1, '<ZIndex>1</ZIndex>'],
    ['0 sobre un item sin ZIndex no cambia nada', '', 0, ''],
  ])('%s, con undo exacto', (_title, before, zIndex, after) => {
    const { source, doc, ctx } = openLab(`<Rectangle Name="R">${before}</Rectangle>`);

    const applied = applyCommand(ctx, { cmd: 'setZIndex', id: 'R', zIndex });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(adapter.serialize(doc)).toContain(`<Rectangle Name="R">${after}</Rectangle>`);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it.each([
    ['el item', 3, 'R'],
    ['los hermanos al enviar atrás', -1, 'S'],
  ])('el ZIndex nuevo nace en orden canónico (%s)', (_title, zIndex, created) => {
    const item = (name: string) =>
      `<Rectangle Name="${name}"><Width>1cm</Width><Visibility><Hidden>true</Hidden></Visibility></Rectangle>`;
    const { ctx } = openLab(item('R') + item('S'));

    expect(applyCommand(ctx, { cmd: 'setZIndex', id: 'R', zIndex }).isRight()).toBe(true);

    expect(
      ctx.index
        .get(created)
        ?.children()
        .map((child) => child.tagName),
    ).toEqual(['Width', 'ZIndex', 'Visibility']);
  });

  it('enviar atrás un item que ya no cuelga del documento se rechaza', () => {
    const { ctx } = openLab('<Rectangle Name="R" />');
    ctx.index.get('R')!.remove();

    const result = applyCommand(ctx, { cmd: 'setZIndex', id: 'R', zIndex: -1 });

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ reason: 'itemHasNoContainer', params: { id: 'R' } });
  });
});

describe('setZIndex · cuando no hay nada que cambiar', () => {
  it.each([
    ['repetir el valor actual', '<Rectangle Name="R"><ZIndex>3</ZIndex></Rectangle>', 3],
    ['enviar atrás un item sin hermanos ni ZIndex', '<Rectangle Name="R" />', -1],
  ])('%s no marca el documento como modificado', (_title, items, zIndex) => {
    const { source, doc, ctx } = openLab(items);

    const applied = applyCommand(ctx, { cmd: 'setZIndex', id: 'R', zIndex });

    expect(applied.isRight()).toBe(true);
    expect(doc.isDirty()).toBe(false);
    expect(adapter.serialize(doc)).toBe(source);
  });
});
