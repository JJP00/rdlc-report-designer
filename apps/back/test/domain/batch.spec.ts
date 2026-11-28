import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { CommandService } from '../../src/application/services/CommandService.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';
import { makeService, cleanupTempDirs, writeFixture } from '../application/test-utils.js';

/** U3 · comando `batch`: varios comandos en un solo paso de undo. */

afterEach(cleanupTempDirs);

async function openFixture(): Promise<{
  commands: CommandService;
  service: Awaited<ReturnType<typeof makeService>>['service'];
  sessionId: string;
  /** XML del documento **en memoria**: sin guardar, el fichero no cambia nunca. */
  xml: () => string;
  original: string;
}> {
  const { service, tmp } = await makeService();
  const path = await writeFixture(tmp, 'PalletOutput.rdlc');
  const opened = await service.open(path);
  if (!opened.isRight()) throw new Error('no abrió');
  const sessionId = opened.value.sessionId;
  const xml = (): string => {
    const target = service.getEditTarget(sessionId);
    if (!target.isRight()) throw new Error('sin sesión');
    return new TrueFormatXmlAdapter().serialize(target.value.document);
  };
  return {
    commands: new CommandService(service),
    service,
    sessionId,
    xml,
    original: await readFile(path, 'utf8'),
  };
}

const styled = (id: string, color: string): { cmd: 'setStyle'; id: string; style: object } => ({
  cmd: 'setStyle',
  id,
  style: { color },
});

describe('U3 · batch (edición en lote)', () => {
  it('aplica varios comandos con un único undo byte-exacto', async () => {
    const { commands, sessionId, xml, original } = await openFixture();

    const applied = commands.execute(sessionId, {
      cmd: 'batch',
      commands: [styled('Textbox25', '#ff0000'), styled('Textbox28', '#00ff00')],
    });
    expect(applied.isRight()).toBe(true);

    expect(xml()).not.toBe(original);

    // Deshacer una sola vez devuelve el documento a sus bytes originales.
    expect(commands.undo(sessionId).isRight()).toBe(true);
    expect(xml()).toBe(original);
  });

  it('si un comando de dentro falla, no deja nada aplicado (atómico)', async () => {
    const { commands, sessionId, xml, original } = await openFixture();

    const applied = commands.execute(sessionId, {
      cmd: 'batch',
      commands: [styled('Textbox25', '#ff0000'), styled('NoExiste', '#00ff00')],
    });
    expect(applied.isLeft()).toBe(true);

    // El primero se revirtió: bytes idénticos.
    expect(xml()).toBe(original);
  });

  it('el rehacer reaplica el lote completo', async () => {
    const { commands, service, sessionId } = await openFixture();

    expect(
      commands
        .execute(sessionId, {
          cmd: 'batch',
          commands: [styled('Textbox25', '#ff0000'), styled('Textbox28', '#00ff00')],
        })
        .isRight(),
    ).toBe(true);
    expect(commands.undo(sessionId).isRight()).toBe(true);
    expect(commands.redo(sessionId).isRight()).toBe(true);

    const target = service.getEditTarget(sessionId);
    expect(target.isRight()).toBe(true);
    if (!target.isRight()) return;
    expect(target.value.index.get('Textbox25')?.child('Style')?.child('Color')?.text()).toBe(
      '#ff0000',
    );
  });
});

/** Informe de laboratorio con los items indicados en el cuerpo. */
function openLab(items: string) {
  const source = `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  <ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems></Body></ReportSection></ReportSections>
</Report>`;
  const doc = new TrueFormatXmlAdapter().parse(source);
  return { source, doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

describe('U3 · batch en el dominio', () => {
  const adapter = new TrueFormatXmlAdapter();
  const ITEMS = `<Textbox Name="T"><Paragraphs><Paragraph><TextRuns><TextRun><Value>original</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;

  it('reúne los `applied` en orden, pide snapshot y no inventa ids creados', () => {
    const { source, doc, ctx } = openLab(ITEMS);

    const applied = applyCommand(ctx, {
      cmd: 'batch',
      commands: [
        { cmd: 'setZIndex', id: 'T', zIndex: 2 },
        { cmd: 'setName', id: 'T', name: 'U' },
      ],
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(applied.value.applied).toEqual([
      { id: 'T', values: { zIndex: 2 } },
      { id: 'T', values: { id: 'U' } },
    ]);
    expect(applied.value.createdIds).toBeUndefined();
    expect(applied.value.snapshotOut).toBe(true);

    expect(
      undoAll({ root: doc.root, index: DocumentIndex.build(doc.root) }, applied.value).isRight(),
    ).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('devuelve los ids creados por cada duplicado, sin repetir nombre', () => {
    const { source, doc, ctx } = openLab(ITEMS);

    const applied = applyCommand(ctx, {
      cmd: 'batch',
      commands: [
        { cmd: 'setZIndex', id: 'T', zIndex: 2 },
        { cmd: 'duplicateItem', id: 'T' },
        { cmd: 'duplicateItem', id: 'T' },
      ],
    });
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    const ids = applied.value.createdIds ?? [];
    expect(ids).toHaveLength(2);
    expect(new Set([...ids, 'T']).size).toBe(3);
    const index = DocumentIndex.build(doc.root);
    expect(ids.map((id) => index.get(id)?.tagName)).toEqual(['Textbox', 'Textbox']);

    expect(undoAll({ root: doc.root, index }, applied.value).isRight()).toBe(true);
    expect(adapter.serialize(doc)).toBe(source);
  });

  it('un fallo revierte en orden inverso lo ya aplicado y devuelve su motivo', () => {
    const { source, doc, ctx } = openLab(ITEMS);

    // Dos renombrados encadenados: revertirlos en orden de aplicación dejaría 'U'.
    const applied = applyCommand(ctx, {
      cmd: 'batch',
      commands: [
        { cmd: 'setName', id: 'T', name: 'U' },
        { cmd: 'setName', id: 'U', name: 'V' },
        { cmd: 'setZIndex', id: 'NoExiste', zIndex: 1 },
      ],
    });

    expect(applied.isLeft()).toBe(true);
    expect(applied.value).toMatchObject({ reason: 'itemMissing', params: { id: 'NoExiste' } });
    expect(adapter.serialize(doc)).toBe(source);
  });
});
