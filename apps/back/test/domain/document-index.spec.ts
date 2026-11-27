import { describe, expect, it } from 'vitest';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';

/** Índice por nombre: qué entra en él y qué límites tiene cada item. */

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

const XML =
  '<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
  '<ReportSections><ReportSection>' +
  '<Body><ReportItems><Textbox Name="EnCuerpo" /></ReportItems><Height>10cm</Height></Body>' +
  '<Width>15cm</Width>' +
  '<Page><PageHeader><Height>2cm</Height><ReportItems><Rectangle Name="EnCabecera"><ReportItems><Textbox Name="Anidado" /></ReportItems></Rectangle></ReportItems></PageHeader>' +
  '<PageFooter><Height>1cm</Height><ReportItems><Textbox Name="EnPie" /></ReportItems></PageFooter></Page>' +
  '</ReportSection></ReportSections>' +
  '<ReportParameters><ReportParameter Name="Parametro" /></ReportParameters>' +
  '</Report>';

const index = DocumentIndex.build(new TrueFormatXmlAdapter().parse(XML).root);

describe('DocumentIndex', () => {
  it('indexa solo report items (no otros nodos con `Name`)', () => {
    expect(index.names()).toEqual(['EnCuerpo', 'EnCabecera', 'Anidado', 'EnPie']);
    expect(index.has('Parametro')).toBe(false);
  });

  it('`has` ignora mayúsculas (como VB) y `get` es exacto', () => {
    expect(index.has('ENCUERPO')).toBe(true);
    expect(index.get('ENCUERPO')).toBeUndefined();
  });

  it.each([
    ['EnCuerpo', 'body', cm(10)],
    ['EnCabecera', 'pageHeader', cm(2)],
    ['EnPie', 'pageFooter', cm(1)],
  ])('%s está en %s y sus límites son los de esa banda', (name, region, height) => {
    expect(index.regionOf(name)).toBe(region);
    expect(index.boundsOf(name)).toEqual({ width: cm(15), height });
  });

  it('un item anidado no tiene límites de banda', () => {
    expect(index.regionOf('Anidado')).toBe('pageHeader');
    expect(index.boundsOf('Anidado')).toBeUndefined();
  });
});
