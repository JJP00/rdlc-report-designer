import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { inverseCommands } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * `setReportCode`: casos límite del bloque `<Code>`. Crear, cambiar y quitar el
 * bloque están en `page-commands.spec.ts`.
 */

const adapter = new TrueFormatXmlAdapter();

function open(inner: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body /></ReportSection></ReportSections>${inner}
</Report>`;
  const doc = adapter.parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

describe('setReportCode · casos límite', () => {
  const WRITTEN = 'Sub A() : End Sub';

  function writeAndUndo() {
    const opened = open('<Code></Code>');
    const applied = applyCommand(opened.ctx, { cmd: 'setReportCode', code: WRITTEN });
    if (applied.isLeft()) throw new Error(applied.value.reason);
    expect(opened.ctx.root.child('Code')?.text()).toBe(WRITTEN);
    expect(undoAll(opened.ctx, applied.value).isRight()).toBe(true);
    return opened;
  }

  it('deshacer lo escrito sobre un <Code></Code> vacío no deja código', () => {
    const { ctx } = writeAndUndo();

    expect(ctx.root.child('Code')?.text() ?? '').toBe('');
  });

  /*
   * Regresión, antes del arreglo: el inverso es `setReportCode` con el texto anterior (''),
   * y un código vacío QUITA el bloque: el `<Code></Code>` que ya estaba en el
   * fichero desaparece al deshacer.
   */
  it('regresión: el undo conserva el <Code></Code> que ya existía (byte-exacto)', () => {
    const { source, doc } = writeAndUndo();

    expect(adapter.serialize(doc)).toBe(source);
  });

  it.each(['', ' \r\n\t '])(
    'vaciar (%j) un informe sin <Code> no crea el bloque ni deja nada que deshacer',
    (code) => {
      const { source, doc, ctx } = open('');

      const applied = applyCommand(ctx, { cmd: 'setReportCode', code });
      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;

      expect(inverseCommands(applied.value)).toEqual([]);
      expect(adapter.serialize(doc)).toBe(source);
    },
  );
});
