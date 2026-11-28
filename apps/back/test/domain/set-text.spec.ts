import { describe, expect, it } from 'vitest';
import type { RdlcCommand } from '@rdlc-designer/contracts';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * `setText`: edita el `<Value>` de un TextRun. El camino feliz sobre el corpus
 * está en `commands.spec.ts`; aquí, los rechazos y los valores vacíos.
 */

const adapter = new TrueFormatXmlAdapter();

function open(inner: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${inner}</ReportItems></Body></ReportSection></ReportSections>
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

const textbox = (value: string): string =>
  `<Textbox Name="T"><Paragraphs><Paragraph><TextRuns><TextRun>${value}</TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

describe('setText · rechazos', () => {
  const items = `${textbox('<Value>x</Value>')}<Rectangle Name="R" />`;

  it.each([
    ['un item inexistente', 'Nope', 0, 0, 'itemMissing', { id: 'Nope' }],
    ['un item sin párrafos', 'R', 0, 0, 'runMissing', { id: 'R', p: 0, r: 0 }],
    ['un párrafo que no existe', 'T', 1, 0, 'runMissing', { id: 'T', p: 1, r: 0 }],
    ['un run que no existe', 'T', 0, 1, 'runMissing', { id: 'T', p: 0, r: 1 }],
  ])('rechaza %s sin tocar el documento', (_title, id, p, r, reason, params) => {
    const { source, doc, ctx } = open(items);

    const result = applyCommand(ctx, { cmd: 'setText', id, p, r, value: 'y' });

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ code: 'E_COMMAND_REJECTED', reason, params });
    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setText · valores vacíos', () => {
  it('escribe sobre un <Value></Value> vacío y el undo lo deja vacío otra vez', () => {
    const { source, doc, ctx } = open(textbox('<Value></Value>'));

    const applied = applyCommand(ctx, { cmd: 'setText', id: 'T', p: 0, r: 0, value: 'hola' });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;
    expect(adapter.serialize(doc)).toContain('<Value>hola</Value>');

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });
});

/*
 * Regresión (PÉRDIDA DE DATOS), antes del arreglo: `TrueFormatNode.setText`
 * (src/infrastructure/rdlc/trueformat/TrueFormatDocument.ts) añade el texto a
 * un elemento autocerrado sin quitarle `selfClosing`. El comando responde con
 * éxito, `text()` devuelve el valor nuevo y el documento queda dirty, pero al
 * serializar sigue saliendo `<Value />`: lo editado no se guarda. BC escribe
 * `<Value />` en los textbox vacíos (hay muchos en el corpus).
 */
describe('regresión: escribir texto en un elemento autocerrado se pierde al serializar', () => {
  it.each<[string, string, RdlcCommand, string]>([
    [
      'setText sobre <Value />',
      textbox('<Value />'),
      { cmd: 'setText', id: 'T', p: 0, r: 0, value: 'hola' },
      '<Value>hola</Value>',
    ],
    [
      'setVisibility sobre <Hidden />',
      '<Textbox Name="T"><Visibility><Hidden /></Visibility></Textbox>',
      { cmd: 'setVisibility', id: 'T', hidden: true },
      '<Hidden>true</Hidden>',
    ],
  ])('%s: el XML guardado lleva el valor nuevo', (_title, items, command, expected) => {
    const { doc, ctx } = open(items);

    expect(applyCommand(ctx, command).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toContain(expected);
  });
});

describe('setText · lectura de entidades y CDATA', () => {
  // El undo byte-exacto no basta para comprobar esto: restaura los bytes aunque
  // el valor se lea mal.
  it.each([
    ['con nombre', '&quot;a&quot; &amp; &lt;b&gt; &apos;', '"a" & <b> \''],
    ['numérica decimal', 'Caf&#233;', 'Café'],
    ['numérica hexadecimal', '1&#xA;2&#x1F600;', '1\n2\u{1F600}'],
    ['ya escapada (una sola pasada)', '&amp;#65;', '&#65;'],
    ['fuera de rango, que se deja igual', '&#1114112;', '&#1114112;'],
    ['desconocida, que se deja igual', '&nbsp;', '&nbsp;'],
    ['en CDATA', '<![CDATA[a < b &amp; c]]>', 'a < b &amp; c'],
    ['en CDATA indentado', '\n  <![CDATA[x]]>\n', 'x'],
    ['texto y CDATA mezclados', 'a<![CDATA[b]]>c', 'abc'],
    ['partido por un comentario', 'a<!-- n -->b', 'ab'],
  ])('entidad o texto %s', (_title, raw, expected) => {
    const { ctx } = open(textbox(`<Value>${raw}</Value>`));
    const value = ctx.index
      .get('T')
      ?.child('Paragraphs')
      ?.child('Paragraph')
      ?.child('TextRuns')
      ?.child('TextRun')
      ?.child('Value');

    expect(value?.text()).toBe(expected);
  });

  it.each([
    ['en CDATA indentado', '\n  <![CDATA[x]]>\n', '<Value>otro</Value>'],
    ['partido por un comentario', 'a<!-- n -->b', '<Value>otro<!-- n --></Value>'],
  ])('sustituye entero un texto %s y el undo lo devuelve', (_title, raw, written) => {
    const { source, doc, ctx } = open(textbox(`<Value>${raw}</Value>`));

    const applied = applyCommand(ctx, { cmd: 'setText', id: 'T', p: 0, r: 0, value: 'otro' });
    if (applied.isLeft()) throw new Error(applied.value.reason);
    expect(adapter.serialize(doc)).toContain(written);

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });
});

/*
 * Regresión: el inverso guardaba el texto interpretado y lo volvía a escapar
 * (`&quot;` volvía como `"`; `&#233;`, sin decodificar, como `&amp;#233;`).
 */
describe('regresión: el undo restaura textos con entidades XML', () => {
  it.each([
    ['&quot;', '=&quot;Total&quot;'],
    ['referencia numérica', 'Caf&#233;'],
  ])('%s: setText + undo es byte-exacto', (_title, raw) => {
    const { source, doc, ctx } = open(textbox(`<Value>${raw}</Value>`));

    const applied = applyCommand(ctx, { cmd: 'setText', id: 'T', p: 0, r: 0, value: 'otro' });
    if (applied.isLeft()) throw new Error(applied.value.reason);
    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(source);
  });
});

describe('setText · textbox incompleto', () => {
  it('rechaza un párrafo sin <TextRuns> sin tocar el documento', () => {
    const { source, doc, ctx } = open(
      '<Textbox Name="T"><Paragraphs><Paragraph /></Paragraphs></Textbox>',
    );

    const result = applyCommand(ctx, { cmd: 'setText', id: 'T', p: 0, r: 0, value: 'y' });

    expect(result.isLeft()).toBe(true);
    expect(result.value).toMatchObject({ reason: 'runMissing', params: { id: 'T', p: 0, r: 0 } });
    expect(adapter.serialize(doc)).toBe(source);
  });
});
