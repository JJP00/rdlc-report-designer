import { describe, expect, it } from 'vitest';
import {
  collectExpressions,
  expressionRefs,
  REPORT_ITEM_TAGS,
} from '../../../src/domain/lint/expressions.js';
import { bodySection, rawReport, textbox } from './support.js';

/**
 * Utilidades compartidas por las reglas del lint: qué es una expresión, a qué
 * item se le atribuye y qué referencias `Fields!` / `ReportItems!` contiene.
 */

/** `[kind, name]` de cada referencia de la expresión. */
const refsOf = (source: string): [string, string][] =>
  expressionRefs(source).map((ref) => [ref.kind, ref.name]);

describe('expressionRefs', () => {
  it.each<[string, string, [string, string][]]>([
    [
      'Fields! y ReportItems! en orden de aparición',
      '=Fields!A.Value & ReportItems!T1.Value',
      [
        ['field', 'A'],
        ['reportItem', 'T1'],
      ],
    ],
    ['nada dentro de una cadena', '="Fields!X" & Fields!Y.Value', [['field', 'Y']]],
    ['"" no cierra la cadena', '="di ""Fields!X"" ya" & Fields!Y.Value', [['field', 'Y']]],
    ['una cadena sin cerrar llega hasta el final', '="abc Fields!X', []],
    [
      'un nombre entre comillas, y sigue con lo que viene detrás',
      '=Fields!"Nombre con espacios".Value & Fields!B.Value',
      [
        ['field', 'Nombre con espacios'],
        ['field', 'B'],
      ],
    ],
    ['un nombre entre comillas sin cerrar no es referencia', '=Fields!"Abc', []],
    ['sin nombre tras la ! no hay referencia', '=Fields!.Value & ReportItems!', []],
    ['otras colecciones no cuentan', '=Parameters!P.Value & Globals!PageNumber', []],
    ['Fields sin ! no es referencia', '=Fields.Count + ReportItems', []],
    ['un identificador que solo termina en Fields no cuenta', '=MyFields!X.Value', []],
  ])('%s', (_title, source, expected) => {
    expect(refsOf(source)).toEqual(expected);
  });

  it.each<[string, string, string[][]]>([
    [
      'de fuera a dentro y en minúsculas; se cierran con su paréntesis',
      '=IIf(Sum(Fields!A.Value) > 0, Fields!B.Value, "") & Fields!C.Value',
      [['iif', 'sum'], ['iif'], []],
    ],
    ['un paréntesis de agrupar no es una función', '=Sum((Fields!A.Value))', [['sum']]],
    ['el espacio antes del paréntesis no cambia nada', '=Sum (Fields!A.Value)', [['sum']]],
    ['tras un operador el paréntesis agrupa', '=Total + (Fields!A.Value)', [[]]],
    ['sin = delante, el paréntesis inicial no es una función', '(Fields!A.Value)', [[]]],
    ['una cadena no es una función', '="a"(Fields!A.Value)', [[]]],
    ['una referencia no es una función', '=Fields!A(Fields!B.Value)', [[], []]],
    ['el resultado de una llamada no es una función', '=Choose(1)(Fields!A.Value)', [[]]],
  ])('indica las funciones que envuelven cada referencia: %s', (_title, source, expected) => {
    expect(expressionRefs(source).map((ref) => ref.enclosing)).toEqual(expected);
  });
});

/*
 * Bug sin corregir: el tokenizador (`expressionRefs`, lint/expressions.ts) corta
 * los identificadores en el primer carácter no ASCII (`\w`). Los nombres RDL son
 * identificadores CLS y admiten letras Unicode: `Fields!Año` se lee como `A` y el
 * lint informa de un campo inexistente que el informe nunca referencia.
 * Quitar `.fails` al corregirlo; el test debe pasar entonces.
 */
describe('expressionRefs · bug: nombres con letras no ASCII', () => {
  it.fails.each([
    ['=Fields!Año.Value', [['field', 'Año']]],
    ['=ReportItems!Größe.Value', [['reportItem', 'Größe']]],
  ])('%s conserva el nombre completo', (source, expected) => {
    expect(refsOf(source)).toEqual(expected);
  });
});

describe('collectExpressions', () => {
  const sitesOf = (inner: string) =>
    collectExpressions(rawReport(inner)).map((site) => [site.location, site.itemId, site.source]);

  it.each([
    'Line',
    'Rectangle',
    'Textbox',
    'Image',
    'Subreport',
    'Chart',
    'GaugePanel',
    'Map',
    'Tablix',
    'CustomReportItem',
  ])('atribuye la expresión al %s que la contiene', (tag) => {
    expect(REPORT_ITEM_TAGS.has(tag)).toBe(true);
    expect(sitesOf(bodySection(`<${tag} Name="X"><ToolTip>=1</ToolTip></${tag}>`))).toEqual([
      ['ToolTip', 'X', '=1'],
    ]);
  });

  it('un item sin Name no corta la búsqueda: se atribuye al contenedor con nombre', () => {
    const inner =
      '<Rectangle Name="R"><ReportItems><Textbox><ToolTip>=1</ToolTip></Textbox></ReportItems></Rectangle>';
    expect(sitesOf(bodySection(inner))).toEqual([['ToolTip', 'R', '=1']]);
  });

  it('gana el item más cercano', () => {
    const inner = `<Rectangle Name="R"><ReportItems>${textbox('T', '=1')}</ReportItems></Rectangle>`;
    expect(sitesOf(bodySection(inner))).toEqual([['Value', 'T', '=1']]);
  });

  it('un ancestro con Name que no es item no cuenta como itemId', () => {
    const sites = collectExpressions(
      rawReport(
        '<DataSets><DataSet Name="D"><Fields><Field Name="Calc"><Value>=1</Value></Field></Fields></DataSet></DataSets>',
      ),
    );
    expect(sites).toHaveLength(1);
    expect(sites[0]).not.toHaveProperty('itemId');
  });

  it('solo cuenta el texto que empieza por = (admite espacios delante)', () => {
    const items =
      textbox('A', '  =Fields!X.Value ') +
      textbox('B', 'Total = Fields!X.Value') +
      textbox('C', 'texto =');
    expect(sitesOf(bodySection(items))).toEqual([['Value', 'A', '  =Fields!X.Value ']]);
  });

  it('el bloque Code no es una expresión aunque empiece por =', () => {
    expect(sitesOf('<Code>=Fields!X.Value</Code>')).toEqual([]);
  });
});
