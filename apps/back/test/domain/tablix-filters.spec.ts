import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ItemDto, TablixDto } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatProjectionAdapter } from '../../src/infrastructure/rdlc/TrueFormatProjectionAdapter.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { corpusByName } from '../golden/fixtures.js';
import { undoAll } from './command-test-utils.js';

/**
 * G10 · filtros del Tablix (`Filters > Filter`). Caso real: `Tablix7` de
 * `SalesCreditMemoESP` (`=Cstr(Len(Fields!VATIdentifier_VatAmountLine.Value))`
 * `NotEqual` `0`).
 */

const xmlAdapter = new TrueFormatXmlAdapter();
const projectionAdapter = new TrueFormatProjectionAdapter();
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
  const doc = xmlAdapter.parse(xml);
  return { xml, doc, index: DocumentIndex.build(doc.root) };
}

describe('G10 · setTablixFilters', () => {
  it('reemplaza los filtros del Tablix y el undo es byte-exacto', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'Tablix7',
        filters: [
          { expression: '=Fields!VATIdentifier_.Value', operator: 'Like', values: ['ES*'] },
          { expression: '=Fields!VATPct.Value', operator: 'Between', values: ['1', '27'] },
        ],
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    // La lista queda tal cual, en orden, en un único bloque `Filters` del Tablix.
    expect(index.get('Tablix7')!.children('Filters').map(filtersOf)).toEqual([
      [
        ['=Fields!VATIdentifier_.Value', 'Like', ['ES*']],
        ['=Fields!VATPct.Value', 'Between', ['1', '27']],
      ],
    ]);
    expect(applied.value.snapshotOut).toBe(true);
    expect(validator.validate(xmlAdapter.serialize(doc)).problems).toEqual([]);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(xmlAdapter.serialize(doc)).toBe(xml);
  });

  it('una lista vacía quita el bloque (y el undo lo reinserta)', () => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    const before = (xml.match(/<Filters>/g) ?? []).length;

    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setTablixFilters', id: 'Tablix7', filters: [] },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect((xmlAdapter.serialize(doc).match(/<Filters>/g) ?? []).length).toBe(before - 1);
    expect(index.get('Tablix7')!.child('Filters')).toBeUndefined();
    expect(applied.value.snapshotOut).toBe(true);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(xmlAdapter.serialize(doc)).toBe(xml);
  });

  it('crea los filtros en un Tablix que no los tenía', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'Tablix4',
        filters: [{ expression: '=Fields!Item_No.Value', operator: 'NotEqual', values: [''] }],
      },
    );
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const tablix = index.get('Tablix4')!;
    expect(tablix.children('Filters').map(filtersOf)).toEqual([
      [['=Fields!Item_No.Value', 'NotEqual', ['']]],
    ]);
    expect(applied.value.snapshotOut).toBe(true);
    expect(validator.validate(xmlAdapter.serialize(doc)).problems).toEqual([]);

    const undone = undoAll({ root: doc.root, index }, applied.value);
    expect(undone.isRight()).toBe(true);
    expect(xmlAdapter.serialize(doc)).toBe(xml);
  });

  it('el bloque nuevo va detrás de las jerarquías y delante de RepeatRowHeaders', () => {
    const { doc, index } = open('SalesCreditMemoESP.rdlc');
    expect(index.get('LinesTable')!.child('Filters')).toBeUndefined();

    const applied = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'LinesTable',
        filters: [{ expression: '=Fields!LineNo.Value', operator: 'Equal', values: ['1'] }],
      },
    );
    expect(applied.isRight()).toBe(true);

    const tags = index
      .get('LinesTable')!
      .children()
      .map((child) => child.tagName);
    const at = tags.indexOf('Filters');
    expect(tags.slice(at - 1, at + 2)).toEqual([
      'TablixRowHierarchy',
      'Filters',
      'RepeatRowHeaders',
    ]);
  });

  it('rechaza expresiones vacías y elementos que no son Tablix', () => {
    const { doc, index } = open('PalletOutput.rdlc');

    const blank = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'Tablix4',
        filters: [{ expression: '  ', operator: 'Equal', values: ['x'] }],
      },
    );
    expect(blank.isLeft()).toBe(true);
    if (blank.isLeft()) expect(blank.value.reason).toBe('filterExpressionEmpty');

    const notTablix = applyCommand(
      { root: doc.root, index },
      { cmd: 'setTablixFilters', id: 'Textbox25', filters: [] },
    );
    expect(notTablix.isLeft()).toBe(true);
    if (notTablix.isLeft()) {
      expect(notTablix.value).toMatchObject({ reason: 'notATablix', params: { id: 'Textbox25' } });
    }
  });

  it.each(['', ' = '])('la expresión «%s» en cualquier filtro rechaza la lista entera', (blank) => {
    const { xml, doc, index } = open('SalesCreditMemoESP.rdlc');
    const result = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'Tablix7',
        filters: [
          { expression: '=Fields!A.Value', operator: 'Equal', values: ['1'] },
          { expression: blank, operator: 'Equal', values: ['2'] },
        ],
      },
    );

    expect(result.isLeft() && result.value.reason).toBe('filterExpressionEmpty');
    expect(xmlAdapter.serialize(doc)).toBe(xml);
  });

  it('vaciar un Tablix sin filtros no cambia nada', () => {
    const { xml, doc, index } = open('PalletOutput.rdlc');
    const applied = applyCommand(
      { root: doc.root, index },
      { cmd: 'setTablixFilters', id: 'Tablix4', filters: [] },
    );

    expect(applied.isRight() && applied.value.change.isEmpty).toBe(true);
    expect(xmlAdapter.serialize(doc)).toBe(xml);
  });

  it('rechaza un id que no existe', () => {
    const { doc, index } = open('PalletOutput.rdlc');
    const result = applyCommand(
      { root: doc.root, index },
      { cmd: 'setTablixFilters', id: 'NoExiste', filters: [] },
    );

    expect(result.isLeft() && result.value).toMatchObject({
      reason: 'itemMissing',
      params: { id: 'NoExiste' },
    });
  });

  // El contrato admite `values: []`, pero el XSD exige un `FilterValue`.
  it('rechaza un filtro sin valores sin tocar el documento', () => {
    const { doc, index } = open('PalletOutput.rdlc');
    const before = xmlAdapter.serialize(doc);
    const result = applyCommand(
      { root: doc.root, index },
      {
        cmd: 'setTablixFilters',
        id: 'Tablix4',
        filters: [
          { expression: '=Fields!Item_No.Value', operator: 'Equal', values: ['1'] },
          { expression: '=Fields!Item_No.Value', operator: 'Equal', values: [] },
        ],
      },
    );

    expect(result.isLeft() && result.value).toMatchObject({ reason: 'filterValuesEmpty' });
    expect(xmlAdapter.serialize(doc)).toBe(before);
  });

  it('la proyección lee los filtros del Tablix', () => {
    const projection = projectionAdapter.project({
      sessionId: 'test',
      filePath: 'SalesCreditMemoESP.rdlc',
      document: xmlAdapter.parse(corpusByName('SalesCreditMemoESP.rdlc').xml),
      version: 1,
    });

    const tablix = findTablix(projection, 'Tablix7');
    expect(tablix?.filters).toEqual([
      {
        expression: '=Cstr(Len(Fields!VATIdentifier_VatAmountLine.Value))',
        operator: 'NotEqual',
        values: ['0'],
      },
    ]);
  });
});

/** `[expresión, operador, valores]` de cada `Filter` del bloque. */
function filtersOf(filters: RdlcNode) {
  return filters.children('Filter').map((filter) => [
    filter.child('FilterExpression')?.text(),
    filter.child('Operator')?.text(),
    filter
      .child('FilterValues')
      ?.children('FilterValue')
      .map((value) => value.text() ?? ''),
  ]);
}

function findTablix(
  projection: ReturnType<TrueFormatProjectionAdapter['project']>,
  id: string,
): TablixDto | undefined {
  const walk = (items: ItemDto[]): TablixDto | undefined => {
    for (const item of items) {
      if (item.kind === 'tablix') {
        if (item.id === id) return item;
        for (const row of item.body.rows) {
          for (const cell of row.cells) {
            if (!cell?.content) continue;
            const found = walk([cell.content]);
            if (found) return found;
          }
        }
      }
      if (item.kind === 'rectangle') {
        const found = walk(item.children);
        if (found) return found;
      }
    }
    return undefined;
  };

  return (
    walk(projection.page.body.items) ??
    walk(projection.page.header.items) ??
    walk(projection.page.footer.items)
  );
}
