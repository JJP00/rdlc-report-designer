import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * `deleteItem` sobre un informe mínimo: rechazos, posición al deshacer y qué
 * queda en el contenedor que se vacía (el corpus, en `item-commands.spec.ts`).
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

const textbox = (name: string): string =>
  `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${name}</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

const XML = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          ${textbox('A')}
          ${textbox('B')}
          <Rectangle Name="Caja">
            <ReportItems>
              ${textbox('Unico')}
            </ReportItems>
          </Rectangle>
        </ReportItems>
        <Height>5cm</Height>
      </Body>
      <Width>15cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;

function open(): { ctx: CommandContext; doc: ReturnType<TrueFormatXmlAdapter['parse']> } {
  const doc = adapter.parse(XML);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

describe('deleteItem', () => {
  it.each(['A', 'B', 'Caja', 'Unico'])(
    'quitar %s y deshacer lo devuelve a su sitio byte a byte',
    (id) => {
      const { ctx, doc } = open();

      const applied = applyCommand(ctx, { cmd: 'deleteItem', id });
      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(DocumentIndex.build(doc.root).get(id)).toBeUndefined();

      expect(undoAll(ctx, applied.value).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(XML);
    },
  );

  it('un id que no existe se rechaza indicando cuál', () => {
    const { ctx, doc } = open();

    const applied = applyCommand(ctx, { cmd: 'deleteItem', id: 'Nadie' });

    expect(applied.isLeft() && applied.value.code).toBe('E_COMMAND_REJECTED');
    expect(applied.isLeft() && applied.value.reason).toBe('itemMissing');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'Nadie' });
    expect(adapter.serialize(doc)).toBe(XML);
  });

  it('un item ya eliminado (índice sin reconstruir) se rechaza en vez de romper', () => {
    const { ctx } = open();
    expect(applyCommand(ctx, { cmd: 'deleteItem', id: 'A' }).isRight()).toBe(true);

    const applied = applyCommand(ctx, { cmd: 'deleteItem', id: 'A' });

    expect(applied.isLeft() && applied.value.reason).toBe('itemHasNoContainer');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'A' });
  });

  // Regresión (antes del arreglo): al vaciar un contenedor queda `<ReportItems>` sin hijos, que el XSD no
  // admite; como el guardado valida contra el XSD, el informe no se puede guardar.
  it('borrar el único item de un rectángulo deja un informe válido', () => {
    const { ctx, doc } = open();
    expect(validator.validate(XML).problems).toEqual([]);

    expect(applyCommand(ctx, { cmd: 'deleteItem', id: 'Unico' }).isRight()).toBe(true);

    expect(validator.validate(adapter.serialize(doc)).problems).toEqual([]);
  });

  // Regresión (antes del arreglo): mismo `<ReportItems>` vacío al **mover** fuera el último item.
  it('mover fuera el único item de un rectángulo deja un informe válido', () => {
    const { ctx, doc } = open();

    const moved = applyCommand(ctx, {
      cmd: 'moveItem',
      id: 'Unico',
      toScope: { kind: 'body' },
      toIndex: 0,
    });
    expect(moved.isRight()).toBe(true);

    expect(validator.validate(adapter.serialize(doc)).problems).toEqual([]);
  });
});
