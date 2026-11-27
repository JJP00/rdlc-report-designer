import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * `duplicateItem` sobre un informe mínimo: nombres del clon (y de sus hijos),
 * `rd:DefaultName`, referencias internas, posición entre hermanos y rechazos.
 * El corpus real se cubre en `item-commands.spec.ts`.
 */

const adapter = new TrueFormatXmlAdapter();

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

function textbox(name: string, value: string, extra = ''): string {
  return `<Textbox Name="${name}">${extra}<Paragraphs><Paragraph><TextRuns><TextRun><Value>${value}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;
}

const defaultName = (name: string): string => `<rd:DefaultName>${name}</rd:DefaultName>`;

const toggledBy = (name: string): string =>
  `<Visibility><Hidden>true</Hidden><ToggleItem>${name}</ToggleItem></Visibility>`;

function report(items: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><Report xmlns:rd="http://schemas.microsoft.com/SQLServer/reporting/reportdesigner" xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
    `<ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>10cm</Height></Body><Width>15cm</Width></ReportSection></ReportSections></Report>`
  );
}

/** Rectángulo con referencias a sus propios hijos y a un item de fuera. */
const PANEL =
  '<Rectangle Name="Panel"><ReportItems>' +
  textbox(
    'Titulo',
    '=ReportItems!Detalle.Value &amp; ReportItems!DETALLE.Value &amp; ReportItems!Externo.Value',
    defaultName('Titulo'),
  ) +
  textbox('Detalle', 'x', defaultName('EtiquetaPropia') + toggledBy('titulo')) +
  textbox('Nota', 'y', toggledBy('Externo')) +
  '</ReportItems><Top>1cm</Top><Left>2cm</Left><Height>3cm</Height><Width>4cm</Width>' +
  `${defaultName('Panel')}</Rectangle>`;

const XML = report(PANEL + textbox('Externo', 'z'));

function open(xml = XML): {
  ctx: CommandContext;
  doc: ReturnType<TrueFormatXmlAdapter['parse']>;
} {
  const doc = adapter.parse(xml);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

function duplicate(ctx: CommandContext, id: string, name?: string) {
  return applyCommand(ctx, { cmd: 'duplicateItem', id, ...(name ? { name } : {}) });
}

const childrenOf = (rectangle: RdlcNode): RdlcNode[] => rectangle.child('ReportItems')!.children();

const valueOf = (node: RdlcNode): string | undefined =>
  node
    .child('Paragraphs')!
    .child('Paragraph')!
    .child('TextRuns')!
    .child('TextRun')!
    .child('Value')!
    .text();

const toggleOf = (node: RdlcNode): string | undefined =>
  node.child('Visibility')?.child('ToggleItem')?.text();

describe('duplicateItem · el clon de un contenedor', () => {
  function duplicatedPanel(): { clone: RdlcNode; children: RdlcNode[] } {
    const { ctx, doc } = open();
    const applied = duplicate(ctx, 'Panel');
    expect(applied.isRight() && applied.value.createdId).toBe('Rectangle1');
    const clone = DocumentIndex.build(doc.root).get('Rectangle1')!;
    return { clone, children: childrenOf(clone) };
  }

  it('el clon y sus hijos reciben nombres libres según su tipo, sin repetirse', () => {
    const { children } = duplicatedPanel();

    expect(children.map((node) => node.attribute('Name'))).toEqual([
      'Textbox1',
      'Textbox2',
      'Textbox3',
    ]);
  });

  it('`rd:DefaultName` acompaña al nombre nuevo, salvo si ya decía otra cosa', () => {
    const { clone, children } = duplicatedPanel();

    expect(clone.child('rd:DefaultName')?.text()).toBe('Rectangle1');
    expect(children[0]!.child('rd:DefaultName')?.text()).toBe('Textbox1');
    expect(children[1]!.child('rd:DefaultName')?.text()).toBe('EtiquetaPropia');
  });

  it('las referencias entre hijos apuntan a los clones; las de fuera no cambian', () => {
    const { children } = duplicatedPanel();

    expect(valueOf(children[0]!)).toBe(
      '=ReportItems!Textbox2.Value & ReportItems!Textbox2.Value & ReportItems!Externo.Value',
    );
    expect(toggleOf(children[1]!)).toBe('Textbox1');
    expect(toggleOf(children[2]!)).toBe('Externo');
  });

  it('un texto que coincide con el nombre pero no es una referencia no cambia', () => {
    const { ctx, doc } = open(
      report(textbox('Total', 'Total', `<ToolTip>Total</ToolTip>${defaultName('Total')}`)),
    );

    expect(duplicate(ctx, 'Total', 'Copia').isRight()).toBe(true);

    const clone = DocumentIndex.build(doc.root).get('Copia')!;
    expect(clone.child('ToolTip')?.text()).toBe('Total');
    expect(valueOf(clone)).toBe('Total');
    expect(clone.child('rd:DefaultName')?.text()).toBe('Copia');
  });

  it('el original no cambia y el undo deja el documento byte a byte', () => {
    const { ctx, doc } = open();
    const applied = duplicate(ctx, 'Panel');
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(adapter.serialize(doc)).toContain(PANEL);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(XML);
  });

  // Regresión (antes del arreglo): el filtro previo busca `ReportItems!` respetando mayúsculas (la
  // sustitución no, y VB tampoco distingue): la referencia del clon sigue
  // apuntando al original.
  it('reescribe también una referencia escrita en minúsculas', () => {
    const { ctx, doc } = open(
      XML.replace(/=ReportItems!Detalle.*?<\/Value>/, '=reportitems!Detalle.value</Value>'),
    );

    expect(duplicate(ctx, 'Panel').isRight()).toBe(true);

    const clone = DocumentIndex.build(doc.root).get('Rectangle1')!;
    expect(valueOf(childrenOf(clone)[0]!)).toBe('=reportitems!Textbox2.value');
  });
});

describe('duplicateItem · colocación y respuesta', () => {
  const THREE = report(textbox('A', 'a') + textbox('B', 'b') + textbox('C', 'c'));

  it.each([
    ['el primero', 'A', ['A', 'Copia', 'B', 'C']],
    ['el de en medio', 'B', ['A', 'B', 'Copia', 'C']],
    ['el último', 'C', ['A', 'B', 'C', 'Copia']],
  ])('al duplicar %s la copia queda justo detrás', (_name, id, expected) => {
    const { ctx } = open(THREE);
    const container = ctx.index.get('A')!.parent!;

    expect(duplicate(ctx, id, 'Copia').isRight()).toBe(true);

    expect(container.children().map((node) => node.attribute('Name'))).toEqual(expected);
  });

  it('devuelve la geometría del clon', () => {
    const { ctx } = open();

    const applied = duplicate(ctx, 'Panel', 'Copia');

    expect(applied.isRight() && applied.value.applied).toStrictEqual([
      { id: 'Copia', values: { top: cm(1), left: cm(2), width: cm(4), height: cm(3) } },
    ]);
  });

  it('de un item sin geometría (dentro de un rectángulo) no inventa ninguna', () => {
    const { ctx } = open();

    const applied = duplicate(ctx, 'Nota', 'Copia');

    expect(applied.isRight() && applied.value.applied).toStrictEqual([{ id: 'Copia', values: {} }]);
  });

  it('un tipo que el editor no crea (Subreport) se nombra `ItemN`', () => {
    const { ctx } = open(report('<Subreport Name="Sub"><ReportName>Otro</ReportName></Subreport>'));

    const applied = duplicate(ctx, 'Sub');

    expect(applied.isRight() && applied.value.createdId).toBe('Item1');
  });
});

describe('duplicateItem · rechazos', () => {
  const GROUPED = report(
    textbox('Existente', 'a') +
      '<Tablix Name="T"><TablixRowHierarchy><TablixMembers><TablixMember><Group Name="PorCliente" /></TablixMember></TablixMembers></TablixRowHierarchy></Tablix>',
  );

  it('un id que no existe', () => {
    const { ctx } = open(GROUPED);

    const applied = duplicate(ctx, 'Nadie');

    expect(applied.isLeft() && applied.value.reason).toBe('itemMissing');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'Nadie' });
  });

  it.each([
    ['de otro item', 'EXISTENTE'],
    ['de un grupo', 'porCliente'],
  ])('un nombre pedido que ya es el %s, sin tocar el documento', (_name, name) => {
    const { ctx, doc } = open(GROUPED);

    const applied = duplicate(ctx, 'Existente', name);

    expect(applied.isLeft() && applied.value.reason).toBe('nameTaken');
    expect(applied.isLeft() && applied.value.params).toEqual({ name });
    expect(adapter.serialize(doc)).toBe(GROUPED);
  });

  it('un item ya eliminado (índice sin reconstruir) se rechaza en vez de romper', () => {
    const { ctx } = open(GROUPED);
    expect(applyCommand(ctx, { cmd: 'deleteItem', id: 'Existente' }).isRight()).toBe(true);

    const applied = duplicate(ctx, 'Existente');

    expect(applied.isLeft() && applied.value.reason).toBe('itemHasNoContainer');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'Existente' });
  });
});

describe('clonado · casos límite', () => {
  it('lo que no apunta dentro del clon se copia byte a byte (entidades incluidas)', () => {
    const value = '=ReportItems!Externo.Value &amp; &quot;x&quot;';
    const { ctx, doc } = open(report(textbox('A', value) + textbox('Externo', 'z')));

    expect(duplicate(ctx, 'A', 'Copia').isRight()).toBe(true);

    // El original y la copia llevan el mismo texto, con sus entidades.
    expect(adapter.serialize(doc).split(`<Value>${value}</Value>`)).toHaveLength(3);
  });

  it('un `<ToggleItem />` vacío no impide duplicar', () => {
    const toggle = '<Visibility><ToggleItem /></Visibility>';
    const { ctx, doc } = open(report(textbox('A', 'a', toggle)));

    expect(duplicate(ctx, 'A', 'Copia').isRight()).toBe(true);

    expect(adapter.serialize(doc).split(toggle)).toHaveLength(3);
  });

  it('pegar un origen sin `Name` le pone uno libre', () => {
    const { ctx } = open(report(textbox('Textbox1', 'a')));
    const nameless = ctx.index.get('Textbox1')!.createElement('Textbox');

    const applied = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'body' },
      index: 0,
      source: nameless,
    });

    expect(applied.isRight() && applied.value.createdId).toBe('Textbox2');
    expect(DocumentIndex.build(ctx.root).get('Textbox2')).toBeDefined();
  });
});
