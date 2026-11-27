import type { ScopeRef } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { fitClonesIntoRectangle } from '../../src/domain/document/commands/fitClones.js';
import { readLength } from '../../src/domain/document/geometry/geometry.js';
import { toCm } from '../../src/domain/document/style/Length.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { corpusByName } from '../golden/fixtures.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';

/**
 * Pegar dentro de un rectángulo: los clones conservan el `Top`/`Left` de su
 * origen, así que se desplazan (como grupo) para quedar dentro de él; si no
 * caben, a su esquina. Sin tamaño declarado en el rectángulo no se toca nada.
 */

const adapter = new TrueFormatXmlAdapter();

const XML = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Rectangle Name="Box"><ReportItems /><Top>1cm</Top><Left>1cm</Left><Height>3cm</Height><Width>4cm</Width></Rectangle>
          <Rectangle Name="Bare"><ReportItems /><Top>5cm</Top><Left>1cm</Left></Rectangle>
          <Rectangle Name="Far"><Top>6.7cm</Top><Left>11.6cm</Left><Height>0.3cm</Height><Width>0.5cm</Width></Rectangle>
          <Rectangle Name="FarToo"><Top>7.7cm</Top><Left>12.6cm</Left><Height>0.3cm</Height><Width>0.5cm</Width></Rectangle>
          <Rectangle Name="Huge"><Top>2cm</Top><Left>2cm</Left><Height>9cm</Height><Width>9cm</Width></Rectangle>
          <Rectangle Name="Inside"><Top>0.5cm</Top><Left>0.5cm</Left><Height>1cm</Height><Width>1cm</Width></Rectangle>
        </ReportItems>
        <Height>10cm</Height>
      </Body>
    </ReportSection>
  </ReportSections>
</Report>`;

function open(): { ctx: CommandContext; serialize: () => string } {
  const doc = adapter.parse(XML);
  const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
  return { ctx, serialize: () => adapter.serialize(doc) };
}

function source(ctx: CommandContext, name: string): RdlcNode {
  return ctx.index.get(name)!.clone();
}

/** Clones pegados en el rectángulo `container` (el índice no se refresca en el dominio). */
function pasted(ctx: CommandContext, container: string): RdlcNode[] {
  return ctx.index.get(container)!.child('ReportItems')!.children();
}

function pos(node: RdlcNode): { top: number; left: number } {
  return { top: toCm(readLength(node, 'Top')!), left: toCm(readLength(node, 'Left')!) };
}

describe('pegar dentro de un rectángulo', () => {
  it('mete un clon lejano en el rectángulo', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      source: source(ctx, 'Far'),
    });
    expect(result.isRight()).toBe(true);
    const { top, left } = pos(pasted(ctx, 'Box')[0]!);
    // 0,5 × 0,3 cm en un rectángulo de 4 × 3 cm: pegado a la esquina inferior derecha.
    expect(left).toBeCloseTo(4 - 0.5, 6);
    expect(top).toBeCloseTo(3 - 0.3, 6);
  });

  it('no mueve un clon que ya cabe', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      source: source(ctx, 'Inside'),
    });
    expect(result.isRight()).toBe(true);
    expect(pos(pasted(ctx, 'Box')[0]!)).toEqual({ top: 0.5, left: 0.5 });
  });

  it('si no cabe, lo deja en la esquina', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      source: source(ctx, 'Huge'),
    });
    expect(result.isRight()).toBe(true);
    expect(pos(pasted(ctx, 'Box')[0]!)).toEqual({ top: 0, left: 0 });
  });

  it('desplaza el lote entero y conserva su disposición relativa', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      sources: [source(ctx, 'Far'), source(ctx, 'FarToo')],
    });
    expect(result.isRight()).toBe(true);
    const ids = result.isRight() ? result.value.createdIds! : [];
    const [firstNode, secondNode] = pasted(ctx, 'Box');
    const first = pos(firstNode!);
    const second = pos(secondNode!);
    // Mismo desfase que en origen (1 cm abajo y a la derecha) y todo dentro de 4 × 3 cm.
    expect(second.top - first.top).toBeCloseTo(1, 6);
    expect(second.left - first.left).toBeCloseTo(1, 6);
    expect(second.left + 0.5).toBeCloseTo(4, 6);
    expect(second.top + 0.3).toBeCloseTo(3, 6);
    // La geometría que se devuelve al front es la ya ajustada.
    const applied = result.isRight() ? result.value.applied! : [];
    expect(applied.map((entry) => entry.id)).toEqual(ids);
  });

  it('no toca un rectángulo sin tamaño declarado', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Bare' },
      index: 0,
      source: source(ctx, 'Far'),
    });
    expect(result.isRight()).toBe(true);
    expect(pos(pasted(ctx, 'Bare')[0]!)).toEqual({ top: 6.7, left: 11.6 });
  });

  it('el undo del pegado devuelve el documento tal cual', () => {
    const { ctx, serialize } = open();
    const before = serialize();
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      source: source(ctx, 'Far'),
    });
    expect(result.isRight()).toBe(true);
    if (result.isRight()) undoAll(ctx, result.value);
    expect(serialize()).toBe(before);
  });
});

/** Clon de `Inside` (1 × 1 cm) con la geometría que se indique (y solo esa). */
function shaped(ctx: CommandContext, geometry: Record<string, string>): RdlcNode {
  const node = source(ctx, 'Inside');
  for (const tag of ['Top', 'Left', 'Height', 'Width']) node.child(tag)?.remove();
  for (const [tag, value] of Object.entries(geometry)) {
    node.appendChild(node.createElement(tag, value));
  }
  return node;
}

function geometryOf(node: RdlcNode): Record<string, string> {
  return Object.fromEntries(
    node
      .children()
      .filter((child) => ['Top', 'Left', 'Height', 'Width'].includes(child.tagName))
      .map((child) => [child.tagName, child.text()!]),
  );
}

describe('pegar dentro de un rectángulo · ajuste por eje', () => {
  // `Box` mide 4 × 3 cm.
  const unit = { Height: '1cm', Width: '1cm' };

  function pasteShaped(
    geometry: Record<string, string>,
    xml = XML,
  ): { node: RdlcNode; applied: unknown } {
    const doc = adapter.parse(xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      source: shaped(ctx, geometry),
    });
    expect(result.isRight()).toBe(true);
    return {
      node: pasted(ctx, 'Box')[0]!,
      applied: result.isRight() ? result.value.applied?.[0]?.values : undefined,
    };
  }

  it.each([
    ['solo por la derecha', { Top: '1cm', Left: '10cm' }, { Top: '1cm', Left: '3cm' }],
    ['solo por abajo', { Top: '10cm', Left: '1cm' }, { Top: '2cm', Left: '1cm' }],
    ['por arriba y por la izquierda', { Top: '-2cm', Left: '-1cm' }, { Top: '0cm', Left: '0cm' }],
  ])('un clon que se sale %s se mueve solo lo necesario', (_name, from, to) => {
    const { node } = pasteShaped({ ...from, ...unit });

    expect(geometryOf(node)).toEqual({ ...to, ...unit });
  });

  it('un clon sin tamaño llega como mucho hasta el borde', () => {
    const { node } = pasteShaped({ Top: '10cm', Left: '10cm' });

    expect(geometryOf(node)).toEqual({ Top: '3cm', Left: '4cm' });
  });

  it('a un clon sin posición que ya cabe no se le escribe ninguna', () => {
    const { node, applied } = pasteShaped(unit);

    expect(geometryOf(node)).toEqual(unit);
    expect(applied).toStrictEqual({
      width: { value: 1, unit: 'cm' },
      height: { value: 1, unit: 'cm' },
    });
  });

  it('un clon pegado al borde inferior no se reescribe (conserva sus unidades)', () => {
    // 29 mm + 1 mm = 3 cm justos, aunque en coma flotante no salga exacto.
    const flush = { Top: '29mm', Left: '0cm', Height: '1mm', Width: '1cm' };

    expect(geometryOf(pasteShaped(flush).node)).toEqual(flush);
  });

  it.each([
    ['sin ancho declarado', '<Width>4cm</Width>'],
    ['sin alto declarado', '<Height>3cm</Height>'],
  ])('en un rectángulo %s no se mueve nada', (_name, measure) => {
    const far = { Top: '10cm', Left: '10cm', ...unit };

    const { node } = pasteShaped(far, XML.replace(measure, ''));

    expect(geometryOf(node)).toEqual(far);
  });

  it('un grupo mayor que el rectángulo se alinea con su esquina sin deshacerse', () => {
    const { ctx } = open();
    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: { kind: 'rectangle', id: 'Box' },
      index: 0,
      sources: [
        shaped(ctx, { Top: '5cm', Left: '5cm', ...unit }),
        shaped(ctx, { Top: '9cm', Left: '10cm', ...unit }),
      ],
    });
    expect(result.isRight()).toBe(true);
    if (!result.isRight()) return;

    expect(pasted(ctx, 'Box').map(pos)).toEqual([
      { top: 0, left: 0 },
      { top: 4, left: 5 },
    ]);
    const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });
    // El front recibe la geometría final de cada clon, no la previa al ajuste.
    expect(result.value.applied?.map((entry) => entry.values)).toEqual([
      { top: cm(0), left: cm(0), width: cm(1), height: cm(1) },
      { top: cm(4), left: cm(5), width: cm(1), height: cm(1) },
    ]);
  });
});

describe('pegar · contenedor que hay que crear', () => {
  // `Huge` (9 × 9 cm) no tiene `<ReportItems>`.
  const HUGE = { kind: 'rectangle', id: 'Huge' } as const;

  it('el undo de un pegado quita también el <ReportItems> creado', () => {
    const { ctx, serialize } = open();

    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: HUGE,
      index: 0,
      source: source(ctx, 'Inside'),
    });
    expect(result.isRight()).toBe(true);
    if (!result.isRight()) return;

    expect(undoAll(ctx, result.value).isRight()).toBe(true);
    expect(serialize()).toBe(XML);
  });

  it('un pegado múltiple solo trata como pegados los clones, no el contenedor creado', () => {
    const { ctx, serialize } = open();

    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: HUGE,
      index: 0,
      sources: [source(ctx, 'Far'), source(ctx, 'FarToo')],
    });
    expect(result.isRight()).toBe(true);
    if (!result.isRight()) return;

    expect(result.value.applied?.map((entry) => entry.id)).toEqual(result.value.createdIds);
    const container = ctx.index.get('Huge')!.child('ReportItems')!;
    expect(container.children().map((child) => child.tagName)).toEqual(['Rectangle', 'Rectangle']);
    // Se desplazan juntos lo justo (aquí, solo en horizontal).
    expect(pasted(ctx, 'Huge').map(pos)).toEqual([
      { top: 6.7, left: 7.5 },
      { top: 7.7, left: 8.5 },
    ]);

    expect(undoAll(ctx, result.value).isRight()).toBe(true);
    expect(serialize()).toBe(XML);
  });

  it('un pegado múltiple vacío en una banda no crea su <ReportItems>', () => {
    const xml = XML.replace(
      '<Body>',
      '<Page><PageHeader><Height>1cm</Height></PageHeader></Page><Body>',
    );
    const doc = adapter.parse(xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };

    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: { kind: 'pageHeader' },
      index: 0,
      sources: [],
    });

    expect(result.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });
});

describe('pegar · rechazos', () => {
  it('en un rectángulo que no existe se rechaza sin tocar el documento', () => {
    const { ctx, serialize } = open();

    const result = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: 'Nadie' },
      index: 0,
      source: source(ctx, 'Inside'),
    });

    expect(result.isLeft() && result.value.reason).toBe('scopeContainerMissing');
    expect(serialize()).toBe(XML);
  });

  const HEADER_CELL =
    '<Tablix Name="T"><TablixColumnHierarchy><TablixMembers><TablixMember><TablixHeader><Size>1cm</Size><CellContents><ColSpan>1</ColSpan></CellContents></TablixHeader></TablixMember></TablixMembers></TablixColumnHierarchy></Tablix>';
  const SCOPE: ScopeRef = { kind: 'tablixHeader', id: 'T', axis: 'column', path: [0] };

  function openWithHeader(): { ctx: CommandContext; serialize: () => string; xml: string } {
    const xml = XML.replace('</ReportItems>\n        <Height>', `${HEADER_CELL}$&`);
    const doc = adapter.parse(xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
    return { ctx, serialize: () => adapter.serialize(doc), xml };
  }

  it('en una cabecera ya ocupada se rechaza', () => {
    const { ctx } = openWithHeader();
    const first = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: SCOPE,
      index: 0,
      source: source(ctx, 'Inside'),
    });
    expect(first.isRight()).toBe(true);

    const second = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: SCOPE,
      index: 0,
      source: source(ctx, 'Far'),
    });

    expect(second.isLeft() && second.value.reason).toBe('headerCellOccupied');
  });

  it('pegar varios en una cabecera se rechaza entero: no queda ni el primero', () => {
    const { ctx, serialize, xml } = openWithHeader();
    expect(xml).toContain(HEADER_CELL);

    const result = applyCommand(ctx, {
      cmd: 'insertClones',
      scope: SCOPE,
      index: 0,
      sources: [source(ctx, 'Inside'), source(ctx, 'Far')],
    });

    expect(result.isLeft() && result.value.reason).toBe('headerCellOccupied');
    expect(serialize()).toBe(xml);
  });
});

describe('pegar en un rectángulo dentro de una celda (informe real)', () => {
  it('SalesCreditMemoESP (fila 5, col 1 de LinesTable2): el clon de BTC_Header_Carrier queda dentro del rectángulo de la celda', () => {
    const real = new TrueFormatXmlAdapter();
    const doc = real.parse(corpusByName('SalesCreditMemoESP.rdlc').xml);
    const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };

    const deleted = applyCommand(ctx, { cmd: 'deleteItem', id: 'Textbox170' });
    expect(deleted.isRight()).toBe(true);
    ctx.index = DocumentIndex.build(doc.root);

    const scope = { kind: 'tablixCell', id: 'LinesTable2', row: 4, col: 0 } as const;
    const inserted = applyCommand(ctx, {
      cmd: 'insertItem',
      scope,
      index: 0,
      item: {
        kind: 'rectangle',
        top: { value: 0, unit: 'cm' },
        left: { value: 0, unit: 'cm' },
        width: { value: 2, unit: 'cm' },
        height: { value: 1, unit: 'cm' },
      },
    });
    expect(inserted.isRight()).toBe(true);
    const rectangleId = inserted.isRight() ? inserted.value.createdId! : '';
    ctx.index = DocumentIndex.build(doc.root);

    const pastedResult = applyCommand(ctx, {
      cmd: 'insertClone',
      scope: { kind: 'rectangle', id: rectangleId },
      index: 0,
      source: ctx.index.get('BTC_Header_Carrier')!.clone(),
    });
    expect(pastedResult.isRight()).toBe(true);

    const rectangle = ctx.index.get(rectangleId)!;
    const width = toCm(readLength(rectangle, 'Width')!);
    const height = toCm(readLength(rectangle, 'Height')!);
    const clone = rectangle.child('ReportItems')!.children()[0]!;
    const { top, left } = pos(clone);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(left + toCm(readLength(clone, 'Width')!)).toBeLessThanOrEqual(width + 1e-9);
    expect(top + toCm(readLength(clone, 'Height')!)).toBeLessThanOrEqual(height + 1e-9);
  });
});

describe('ajuste al rectángulo · solo en destinos que son rectángulos', () => {
  it.each<ScopeRef>([{ kind: 'body' }, { kind: 'tablixCell', id: 'T', row: 0, col: 0 }])(
    'en un scope $kind no recoloca, aunque el contenedor declare un tamaño',
    (scope) => {
      const { ctx } = open();
      const clone = source(ctx, 'Far');

      fitClonesIntoRectangle(ctx.index.get('Box')!.child('ReportItems')!, scope, [clone]);

      expect(pos(clone)).toEqual({ top: 6.7, left: 11.6 });
    },
  );
});
