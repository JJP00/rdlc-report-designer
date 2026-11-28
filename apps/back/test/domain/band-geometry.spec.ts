import type { ScopeRef } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import {
  ensureBandGeometry,
  isBandContainer,
} from '../../src/domain/document/commands/bandGeometry.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * Report Builder estira a toda la banda un item sin tamaño: al entrar en el
 * cuerpo, el encabezado o el pie (pegando o moviendo) el item tiene que quedar
 * con `Top`/`Left`/`Width`/`Height`. En otros contenedores no se le añade nada.
 */

const adapter = new TrueFormatXmlAdapter();

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

/** `Origen` guarda items sin geometría (como los que salen de una celda). */
const XML =
  '<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
  '<ReportSections><ReportSection><Body><ReportItems>' +
  '<Rectangle Name="Origen"><ReportItems>' +
  '<Textbox Name="Texto" /><Rectangle Name="Caja" /><Line Name="Raya" /><Image Name="Foto" /><Tablix Name="Tabla" /><Subreport Name="Sub" />' +
  '<Textbox Name="Colocado"><Top>1cm</Top><Left>2cm</Left><Height>3cm</Height><Width>4cm</Width></Textbox>' +
  '<Textbox Name="SoloAncho"><Width>8cm</Width></Textbox>' +
  '<Textbox Name="SoloAlto"><Height>7cm</Height></Textbox>' +
  '</ReportItems></Rectangle>' +
  '<Rectangle Name="Destino"><ReportItems /></Rectangle>' +
  '</ReportItems><Height>10cm</Height></Body><Width>15cm</Width>' +
  '<Page><PageHeader><Height>5cm</Height></PageHeader><PageFooter><Height>5cm</Height></PageFooter></Page>' +
  '</ReportSection></ReportSections></Report>';

function open(): { ctx: CommandContext; doc: ReturnType<TrueFormatXmlAdapter['parse']> } {
  const doc = adapter.parse(XML);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

/** `Tag=valor` de la geometría del item, en el orden en que está escrita. */
function geometry(node: RdlcNode): string[] {
  return node
    .children()
    .filter((child) => ['Top', 'Left', 'Width', 'Height'].includes(child.tagName))
    .map((child) => `${child.tagName}=${child.text()}`)
    .sort((a, b) => a.localeCompare(b));
}

const box = (top: string, left: string, width: string, height: string): string[] => [
  `Height=${height}`,
  `Left=${left}`,
  `Top=${top}`,
  `Width=${width}`,
];

function paste(ctx: CommandContext, name: string, scope: ScopeRef): RdlcNode {
  const applied = applyCommand(ctx, {
    cmd: 'insertClone',
    scope,
    index: 0,
    source: ctx.index.get(name)!.clone(),
  });
  expect(applied.isRight()).toBe(true);
  const id = applied.isRight() ? applied.value.createdId! : '';
  return DocumentIndex.build(ctx.root).get(id)!;
}

describe('geometría al pegar en una banda', () => {
  it.each([
    ['Texto', box('0cm', '0cm', '5cm', '1cm')],
    ['Caja', box('0cm', '0cm', '5cm', '1cm')],
    ['Raya', box('0cm', '0cm', '4cm', '0cm')],
    ['Foto', box('0cm', '0cm', '3cm', '2cm')],
    ['Tabla', box('0cm', '0cm', '7.5cm', '1.2cm')],
    // Sin tamaño por defecto conocido: solo la posición.
    ['Sub', ['Left=0cm', 'Top=0cm']],
  ])('%s sin geometría recibe la de un item recién creado de su tipo', (name, expected) => {
    const { ctx } = open();

    expect(geometry(paste(ctx, name, { kind: 'body' }))).toEqual(expected);
  });

  it.each(['body', 'pageHeader', 'pageFooter'] as const)('también en %s', (kind) => {
    const { ctx } = open();

    expect(geometry(paste(ctx, 'Texto', { kind }))).toEqual(box('0cm', '0cm', '5cm', '1cm'));
  });

  it.each([
    ['Colocado', box('1cm', '2cm', '4cm', '3cm')],
    ['SoloAncho', box('0cm', '0cm', '8cm', '1cm')],
    ['SoloAlto', box('0cm', '0cm', '5cm', '7cm')],
  ])('%s conserva lo que ya declaraba (sin duplicar etiquetas)', (name, expected) => {
    const { ctx } = open();

    expect(geometry(paste(ctx, name, { kind: 'body' }))).toEqual(expected);
  });

  it('en un rectángulo no se le añade geometría', () => {
    const { ctx } = open();

    expect(geometry(paste(ctx, 'Texto', { kind: 'rectangle', id: 'Destino' }))).toEqual([]);
  });
});

describe('geometría al mover a una banda', () => {
  function move(ctx: CommandContext, id: string, toScope: ScopeRef, top?: number) {
    return applyCommand(ctx, {
      cmd: 'moveItem',
      id,
      toScope,
      toIndex: 0,
      ...(top === undefined ? {} : { top: cm(top) }),
    });
  }

  it.each(['pageHeader', 'pageFooter'] as const)(
    'a %s materializa el tamaño y el undo lo quita',
    (kind) => {
      const { ctx, doc } = open();

      const applied = move(ctx, 'Raya', { kind });
      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(geometry(ctx.index.get('Raya')!)).toEqual(box('0cm', '0cm', '4cm', '0cm'));

      expect(undoAll(ctx, applied.value).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(XML);
    },
  );

  it('sin posición en el arrastre conserva la que traía', () => {
    const { ctx } = open();

    expect(move(ctx, 'Colocado', { kind: 'body' }).isRight()).toBe(true);

    expect(geometry(ctx.index.get('Colocado')!)).toEqual(box('1cm', '2cm', '4cm', '3cm'));
  });

  it('con posición parcial manda la dada y el resto se conserva', () => {
    const { ctx, doc } = open();

    const applied = move(ctx, 'Colocado', { kind: 'body' }, 6);
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(geometry(ctx.index.get('Colocado')!)).toEqual(box('6cm', '2cm', '4cm', '3cm'));

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(XML);
  });

  it('a un rectángulo no se le materializa tamaño', () => {
    const { ctx } = open();

    expect(move(ctx, 'Texto', { kind: 'rectangle', id: 'Destino' }).isRight()).toBe(true);

    expect(geometry(ctx.index.get('Texto')!)).toEqual([]);
  });
});

describe('contrato de `ensureBandGeometry` / `isBandContainer`', () => {
  const BANDS =
    '<Report><ReportSections><ReportSection>' +
    '<Body><ReportItems><Rectangle Name="R"><ReportItems /></Rectangle>' +
    '<Textbox Name="A"><Top>1cm</Top><Left>2cm</Left><Height>1cm</Height><Width>3cm</Width></Textbox>' +
    '</ReportItems><Style /></Body>' +
    '<Page><PageHeader><ReportItems /></PageHeader><PageFooter><ReportItems /></PageFooter></Page>' +
    '</ReportSection></ReportSections></Report>';

  function openBands() {
    const doc = adapter.parse(BANDS);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
    const section = doc.root.child('ReportSections')!.child('ReportSection')!;
    return { doc, ctx, section };
  }

  it('solo el `ReportItems` de cuerpo, encabezado y pie es contenedor de banda', () => {
    const { ctx, section } = openBands();
    const body = section.child('Body')!;
    const page = section.child('Page')!;

    expect(
      [
        body.child('ReportItems')!,
        page.child('PageHeader')!.child('ReportItems')!,
        page.child('PageFooter')!.child('ReportItems')!,
      ].map(isBandContainer),
    ).toEqual([true, true, true]);
    expect(
      [
        ctx.index.get('R')!.child('ReportItems')!,
        // Cuelga de la banda, pero no es su contenedor de items.
        body.child('Style')!,
        // Aún sin colgar de ningún sitio.
        body.createElement('ReportItems'),
      ].map(isBandContainer),
    ).toEqual([false, false, false]);
  });

  it('la posición dada pisa la existente y deshacer devuelve la anterior', () => {
    const { doc, ctx, section } = openBands();
    const container = section.child('Body')!.child('ReportItems')!;
    const node = ctx.index.get('A')!;

    const transaction = ctx.root.beginTransaction();
    ensureBandGeometry(node, container, cm(5), cm(6));
    const change = transaction.commit();

    expect(geometry(node)).toEqual(box('5cm', '6cm', '3cm', '1cm'));
    change.undo();
    expect(adapter.serialize(doc)).toBe(BANDS);
  });

  it('si la posición dada es la que ya tiene, no marca el documento', () => {
    const { doc, ctx, section } = openBands();
    const container = section.child('Body')!.child('ReportItems')!;

    const transaction = ctx.root.beginTransaction();
    ensureBandGeometry(ctx.index.get('A')!, container, cm(1), cm(2));
    expect(transaction.commit().isEmpty).toBe(true);
    expect(doc.isDirty()).toBe(false);
  });
});
