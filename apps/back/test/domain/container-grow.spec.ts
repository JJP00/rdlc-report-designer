import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { readLength } from '../../src/domain/document/geometry/geometry.js';
import { toCm } from '../../src/domain/document/style/Length.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import { appliedOf, undoAll } from './command-test-utils.js';

/**
 * F1 — el contenedor crece para envolver a sus hijos (como el diseñador):
 * mover un hijo fuera de un rectángulo con tamaño explícito agranda el
 * rectángulo; los contenedores implícitos 0×0 (celdas) no se tocan.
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

describe('F1 · auto-crecimiento del contenedor', () => {
  it('mover un hijo fuera del rectángulo agranda el rectángulo (y el undo lo restaura)', () => {
    const { xml, doc, index } = open('SalesInvoiceESP.rdlc');

    // Rectangle1 del encabezado: 7.4752 × 3.04894 cm (tamaño explícito).
    const rectangle = index.get('Rectangle1')!;
    expect(readLength(rectangle, 'Width')).toBeDefined();

    // Hijo que se sale por la derecha: left 6cm + ancho 2.26cm = 8.26cm.
    const childId = 'Textbox4';
    const child = index.get(childId)!;
    expect(toCm(readLength(child, 'Left')!)).toBeLessThan(6);

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setLocation',
        id: childId,
        top: readLength(child, 'Top')!,
        left: { value: 6, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    // El contenedor ha crecido hasta envolverlo.
    const grownWidth = toCm(readLength(rectangle, 'Width')!);
    const childRight = 6 + toCm(readLength(child, 'Width')!);
    expect(grownWidth).toBeCloseTo(childRight, 6);

    // Los valores normalizados incluyen al contenedor.
    expect(appliedOf(applied.value, 'Rectangle1')).toMatchObject({
      width: { value: childRight, unit: 'cm' },
    });

    // Undo: bytes exactos (posición del hijo + tamaño del contenedor).
    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  it('los rectángulos 0×0 (implícitos, dentro de celdas) no crecen', () => {
    const { doc, index } = open('PalletOutput.rdlc');

    // Rectangle1 en PalletOutput: sin tamaño explícito (lo pone la celda).
    const implicit = index.get('Rectangle1')!;
    const implicitWidth = readLength(implicit, 'Width');
    expect(implicitWidth === undefined || toCm(implicitWidth) === 0).toBe(true);

    const child = index.get('Textbox25')!;
    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setLocation',
        id: 'Textbox25',
        top: { value: 1, unit: 'cm' },
        left: { value: 12, unit: 'cm' },
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    // El rectángulo no se toca (sigue sin tamaño); solo cambia el hijo.
    const afterWidth = readLength(implicit, 'Width');
    expect(afterWidth === undefined || toCm(afterWidth) === 0).toBe(true);
    expect(toCm(readLength(child, 'Left')!)).toBe(12);
    expect(appliedOf(applied.value, 'Rectangle1')).toBeUndefined();
  });

  it('agrandar un hijo también agranda el contenedor (setSize)', () => {
    const { doc, index } = open('SalesInvoiceESP.rdlc');
    const rectangle = index.get('Rectangle1')!;
    const before = toCm(readLength(rectangle, 'Width')!);

    const child = index.get('Textbox4')!;
    const childLeft = toCm(readLength(child, 'Left')!);
    const newWidth = before; // el hijo pasa a medir todo el ancho del contenedor + margen

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setSize',
        id: 'Textbox4',
        width: { value: newWidth, unit: 'cm' },
        height: readLength(child, 'Height')!,
      },
    );
    expect(applied.isRight()).toBe(true);

    const grownWidth = toCm(readLength(rectangle, 'Width')!);
    expect(grownWidth).toBeCloseTo(childLeft + newWidth, 6);
    expect(grownWidth).toBeGreaterThan(before);
  });
});

describe('F1 · auto-crecimiento · ejes y límites', () => {
  /** Rectángulo `Caja` con las medidas dadas y un hijo de 1 × 1 cm. */
  function openBox(size: string): {
    ctx: { root: ReturnType<TrueFormatXmlAdapter['parse']>['root']; index: DocumentIndex };
  } {
    const doc = adapter.parse(
      '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
        '<ReportSections><ReportSection><Body><ReportItems><Rectangle Name="Caja"><ReportItems>' +
        '<Textbox Name="Hijo"><Top>0cm</Top><Left>0cm</Left><Height>1cm</Height><Width>1cm</Width></Textbox>' +
        `</ReportItems>${size}</Rectangle></ReportItems><Height>20cm</Height></Body><Width>20cm</Width>` +
        '</ReportSection></ReportSections></Report>',
    );
    return { ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
  }

  /** Mueve el hijo y devuelve el tamaño anunciado del contenedor (si creció). */
  function moveChild(ctx: Parameters<typeof applyCommand>[0], top: number, left: number) {
    const applied = applyCommand(ctx, {
      cmd: 'setLocation',
      id: 'Hijo',
      top: { value: top, unit: 'cm' },
      left: { value: left, unit: 'cm' },
    });
    expect(applied.isRight()).toBe(true);
    return applied.isRight() ? appliedOf(applied.value, 'Caja') : undefined;
  }

  const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });
  const EXPLICIT = '<Height>3cm</Height><Width>4cm</Width>';

  it.each([
    ['hacia la derecha solo crece el ancho', 0, 5, { width: cm(6), height: cm(3) }],
    ['hacia abajo solo crece el alto', 5, 0, { width: cm(4), height: cm(6) }],
    ['en diagonal crecen los dos', 5, 5, { width: cm(6), height: cm(6) }],
  ])('%s', (_name, top, left, expected) => {
    expect(moveChild(openBox(EXPLICIT).ctx, top, left)).toEqual(expected);
  });

  it('un hijo justo en el borde no cambia el contenedor', () => {
    expect(moveChild(openBox(EXPLICIT).ctx, 2, 3)).toBeUndefined();
  });

  it.each([
    ['ancho 0', '<Height>3cm</Height><Width>0cm</Width>'],
    ['alto 0', '<Height>0cm</Height><Width>4cm</Width>'],
    ['sin ancho', '<Height>3cm</Height>'],
    ['sin alto', '<Width>4cm</Width>'],
  ])('un contenedor implícito (%s) no crece', (_name, size) => {
    const { ctx } = openBox(size);

    expect(moveChild(ctx, 8, 8)).toBeUndefined();
    const box = ctx.index.get('Caja')!;
    const written = box
      .children()
      .filter((child) => child.tagName === 'Width' || child.tagName === 'Height')
      .map((child) => `<${child.tagName}>${child.text()}</${child.tagName}>`)
      .join('');
    expect(written).toBe(size);
  });
});

describe('F1 · auto-crecimiento · contenedores defectuosos e inverso', () => {
  function openRectangle(rectangle: string) {
    const xml =
      '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
      `<ReportSections><ReportSection><Body><ReportItems>${rectangle}</ReportItems><Height>20cm</Height></Body><Width>20cm</Width>` +
      '</ReportSection></ReportSections></Report>';
    const doc = adapter.parse(xml);
    return { xml, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
  }

  const CHILD =
    '<Textbox Name="Hijo"><Top>0cm</Top><Left>0cm</Left><Height>1cm</Height><Width>1cm</Width></Textbox>';
  const SIZE = '<Height>3cm</Height><Width>4cm</Width>';
  const far = {
    cmd: 'setLocation',
    id: 'Hijo',
    top: { value: 8, unit: 'cm' },
    left: { value: 8, unit: 'cm' },
  } as const;

  it.each([
    // Sin nombre no habría forma de deshacer el crecimiento.
    ['sin `Name`', `<Rectangle><ReportItems>${CHILD}</ReportItems>${SIZE}</Rectangle>`],
    ['sin `ReportItems`', `<Rectangle Name="R">${CHILD}${SIZE}</Rectangle>`],
  ])('un rectángulo %s no crece y el undo sigue siendo exacto', (_name, rectangle) => {
    const { xml, doc, ctx } = openRectangle(rectangle);

    const applied = applyCommand(ctx, far);

    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(applied.value.applied?.map((entry) => entry.id)).toEqual(['Hijo']);
    expect(adapter.serialize(doc)).toContain(SIZE);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(xml);
  });

  // Regresión: el inverso del crecimiento era un `setSize`, que reescribía el
  // tamaño anterior en formato canónico (`4.00cm` volvía como `4cm`).
  it('el undo del crecimiento conserva el texto original del tamaño', () => {
    const { xml, doc, ctx } = openRectangle(
      `<Rectangle Name="R"><ReportItems>${CHILD}</ReportItems><Height>3.00cm</Height><Width>4.00cm</Width></Rectangle>`,
    );

    const applied = applyCommand(ctx, far);
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(xml);
  });
});
