import { afterEach, describe, expect, it } from 'vitest';
import { CommandService } from '../../src/application/services/CommandService.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { makeService, cleanupTempDirs, writeFixture } from '../application/test-utils.js';

afterEach(cleanupTempDirs);

const TABLE_AND_CONTENT = ['Textbox28', 'Rectangle2', 'Tablix4', 'Textbox25'];

async function openFixture() {
  const { service, tmp } = await makeService();
  const opened = await service.open(await writeFixture(tmp, 'PalletOutput.rdlc'));
  if (!opened.isRight()) throw new Error('no abrió');
  const sessionId = opened.value.sessionId;
  const target = () => {
    const found = service.getEditTarget(sessionId);
    if (!found.isRight()) throw new Error('sin sesión');
    return found.value;
  };
  return {
    commands: new CommandService(service),
    sessionId,
    xml: (): string => new TrueFormatXmlAdapter().serialize(target().document),
    has: (id: string): boolean => target().index.has(id),
    position: (id: string): (string | undefined)[] =>
      ['Top', 'Left'].map((tag) => target().index.get(id)?.child(tag)?.text()),
  };
}

function succeeded(result: ReturnType<CommandService['execute']>) {
  expect(result.value).toMatchObject({ ok: true });
  return result.value as { ids?: string[] };
}

describe('comandos sobre un conjunto de elementos', () => {
  it('moveItems mueve el contenedor una vez y deja intacto su contenido', async () => {
    const { commands, sessionId, xml, position } = await openFixture();
    const original = xml();
    const nested = position('Textbox28');

    succeeded(
      commands.execute(sessionId, {
        cmd: 'moveItems',
        ids: TABLE_AND_CONTENT,
        dx: { value: -1, unit: 'cm' },
        dy: { value: -2, unit: 'cm' },
      }),
    );

    expect(position('Tablix4')).toEqual(['3.049cm', '2.0142cm']);
    expect(position('Textbox28')).toEqual(nested);
    commands.undo(sessionId);
    expect(xml()).toBe(original);
  });

  it('moveItems no mueve el contenido de celda pero sí lo que cuelga de él', async () => {
    const { commands, sessionId, position } = await openFixture();
    const cell = position('Rectangle1');

    succeeded(
      commands.execute(sessionId, {
        cmd: 'moveItems',
        ids: ['Rectangle1', 'Rectangle2'],
        dx: { value: 0, unit: 'cm' },
        dy: { value: 1, unit: 'cm' },
      }),
    );

    expect(position('Rectangle1')).toEqual(cell);
    expect(position('Rectangle2')[0]).toBe('2.3144cm');
  });

  it('deleteItems acepta un contenedor junto con su contenido', async () => {
    const { commands, sessionId, has } = await openFixture();

    succeeded(commands.execute(sessionId, { cmd: 'deleteItems', ids: TABLE_AND_CONTENT }));

    expect(TABLE_AND_CONTENT.filter(has)).toEqual([]);
  });

  it('duplicateItems copia solo los elementos de más arriba', async () => {
    const { commands, sessionId } = await openFixture();

    const result = succeeded(
      commands.execute(sessionId, { cmd: 'duplicateItems', ids: TABLE_AND_CONTENT }),
    );

    expect(result.ids).toHaveLength(1);
  });

  it('copiar y cortar informan solo de los elementos de más arriba', async () => {
    const { commands, sessionId, has } = await openFixture();

    expect(succeeded(commands.copy(sessionId, TABLE_AND_CONTENT))).toMatchObject({
      ids: ['Tablix4'],
    });
    expect(succeeded(commands.cut(sessionId, TABLE_AND_CONTENT))).toMatchObject({
      ids: ['Tablix4'],
    });
    expect(has('Tablix4')).toBe(false);
  });

  it('un id que no existe rechaza la operación entera', async () => {
    const { commands, sessionId, has } = await openFixture();

    const result = commands.execute(sessionId, { cmd: 'deleteItems', ids: ['Tablix4', 'nada'] });

    expect(result.isLeft()).toBe(true);
    expect(has('Tablix4')).toBe(true);
  });
});
