import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMcpServer } from '../../src/mcp/createServer.js';
import { createHeadlessContext } from '../../src/mcp/headlessContext.js';
import {
  cleanupTempDirs,
  FakeWatcher,
  makeService,
  writeFixture,
} from '../application/test-utils.js';

interface Reply {
  [key: string]: unknown;
}

let client: Client;
let watcher: FakeWatcher;
let tmp: string;

async function call(
  name: string,
  args: Record<string, unknown> = {},
): Promise<Reply & { isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  const body = content[0]?.text ?? '';
  let parsed: Reply;
  try {
    parsed = JSON.parse(body) as Reply;
  } catch {
    parsed = { text: body };
  }
  return { ...parsed, isError: result.isError === true };
}

beforeEach(async () => {
  watcher = new FakeWatcher();
  tmp = (await makeService()).tmp;
  const ctx = createHeadlessContext({ fileWatcher: watcher });
  const server = createMcpServer(ctx);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

afterEach(async () => {
  await client.close();
  await cleanupTempDirs();
});

async function createBlank(name = 'new.rdlc'): Promise<{ sessionId: string; path: string }> {
  const path = join(tmp, name);
  const created = await call('rdlc_create', { path });
  expect(created.isError).toBe(false);
  return { sessionId: created['sessionId'] as string, path };
}

const textbox = (name: string, value: string): Record<string, unknown> => ({
  cmd: 'insertItem',
  scope: { kind: 'body' },
  index: 0,
  item: {
    kind: 'textbox',
    name,
    top: { value: 1, unit: 'cm' },
    left: { value: 1, unit: 'cm' },
    width: { value: 5, unit: 'cm' },
    height: { value: 1, unit: 'cm' },
    text: value,
  },
});

describe('servidor MCP rdlc', () => {
  it('expone las herramientas rdlc_*', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'rdlc_open',
        'rdlc_create',
        'rdlc_save',
        'rdlc_get_outline',
        'rdlc_find',
        'rdlc_apply_commands',
        'rdlc_list_commands',
        'rdlc_undo',
      ]),
    );
    const apply = tools.find((tool) => tool.name === 'rdlc_apply_commands');
    expect(JSON.stringify(apply?.inputSchema).length).toBeLessThan(2000);
  });

  it('crea, edita, guarda y el fichero resultante se reabre con los cambios', async () => {
    const { sessionId, path } = await createBlank();

    const applied = await call('rdlc_apply_commands', {
      sessionId,
      commands: [
        textbox('Title', 'Hello'),
        { cmd: 'setText', id: 'Title', p: 0, r: 0, value: '=Fields!No.Value' },
      ],
    });
    expect(applied.isError).toBe(false);
    expect(applied['applied']).toBe(2);
    expect((applied['results'] as { id?: string }[])[0]?.id).toBe('Title');

    const outline = await call('rdlc_get_outline', { sessionId });
    expect(outline['text']).toContain('textbox "Title"');
    expect(outline['text']).toContain('=Fields!No.Value');

    const saved = await call('rdlc_save', { sessionId });
    expect(saved.isError).toBe(false);
    expect(await readFile(path, 'utf8')).toContain('=Fields!No.Value');

    expect((await call('rdlc_close', { sessionId })).isError).toBe(false);
    const reopened = await call('rdlc_open', { path });
    const item = await call('rdlc_get_item', { sessionId: reopened['sessionId'], id: 'Title' });
    expect(item['isError']).toBe(false);
    expect(JSON.stringify(item['item'])).toContain('=Fields!No.Value');
  });

  it('setRunLabel escribe la etiqueta <Label> del run y null la quita', async () => {
    const { sessionId, path } = await createBlank();
    await call('rdlc_apply_commands', {
      sessionId,
      commands: [textbox('Title', '=Fields!No.Value')],
    });

    type Runs = { paragraphs: { runs: { value: string; label?: string }[] }[] };
    const runOf = async (): Promise<{ value: string; label?: string }> => {
      const item = await call('rdlc_get_item', { sessionId, id: 'Title' });
      return ((item['item'] as Runs).paragraphs[0]?.runs[0] ?? { value: '' }) as {
        value: string;
        label?: string;
      };
    };

    const labeled = await call('rdlc_apply_commands', {
      sessionId,
      commands: [{ cmd: 'setRunLabel', id: 'Title', p: 0, r: 0, label: 'OrderDate' }],
    });
    expect(labeled.isError).toBe(false);
    expect((await runOf()).label).toBe('OrderDate');

    expect(
      (
        await call('rdlc_apply_commands', {
          sessionId,
          commands: [{ cmd: 'setRunLabel', id: 'Title', p: 0, r: 0, label: null }],
        })
      ).isError,
    ).toBe(false);
    expect((await runOf()).label).toBeUndefined();
    expect((await call('rdlc_undo', { sessionId })).isError).toBe(false);
    expect((await runOf()).label).toBe('OrderDate');

    expect((await call('rdlc_save', { sessionId })).isError).toBe(false);
    expect(await readFile(path, 'utf8')).toContain(
      '<TextRun><Label>OrderDate</Label><Value>=Fields!No.Value</Value></TextRun>',
    );
  });

  it('insertItem aplica item.style y lo devuelve en applied (el agente no pierde estilo)', async () => {
    const { sessionId, path } = await createBlank();
    const length = (value: number, unit = 'cm'): Record<string, unknown> => ({ value, unit });

    const applied = await call('rdlc_apply_commands', {
      sessionId,
      commands: [
        {
          cmd: 'insertItem',
          scope: { kind: 'body' },
          index: 0,
          item: {
            kind: 'rectangle',
            name: 'OrderRect',
            top: length(0),
            left: length(0),
            width: length(15),
            height: length(5),
            style: { border: { top: { style: 'Solid' }, bottom: { style: 'Solid' } } },
          },
        },
        {
          cmd: 'insertItem',
          scope: { kind: 'rectangle', id: 'OrderRect' },
          index: 0,
          item: {
            kind: 'textbox',
            name: 'ReportTitle',
            top: length(0.3),
            left: length(0.2),
            width: length(13),
            height: length(1.1),
            text: '=Parameters!ReportCaption.Value',
            style: {
              fontFamily: 'Arial',
              fontSize: length(22, 'pt'),
              fontWeight: 'Bold',
              fontStyle: 'Italic',
              verticalAlign: 'Middle',
            },
          },
        },
      ],
    });
    expect(applied.isError).toBe(false);

    type Entry = { applied?: { id: string; values: { style?: Record<string, unknown> } }[] };
    const [rect, title] = applied['results'] as Entry[];
    expect(rect?.applied?.[0]?.values.style).toHaveProperty('border');
    expect(title?.applied?.[0]?.values.style).toMatchObject({
      fontFamily: 'Arial',
      fontWeight: 'Bold',
      verticalAlign: 'Middle',
    });

    const item = await call('rdlc_get_item', { sessionId, id: 'ReportTitle' });
    const json = JSON.stringify(item['item']);
    expect(json).toContain('"fontFamily":"Arial"');
    expect(json).toContain('"fontWeight":"Bold"');
    expect(json).toContain('"verticalAlign":"Middle"');

    expect((await call('rdlc_save', { sessionId })).isError).toBe(false);
    const saved = await readFile(path, 'utf8');
    expect(saved).toContain('<FontFamily>Arial</FontFamily>');
    expect(saved).toContain('<TopBorder>');

    expect((await call('rdlc_undo', { sessionId })).isError).toBe(false);
    expect((await call('rdlc_get_item', { sessionId, id: 'ReportTitle' })).isError).toBe(true);
  });

  it('un comando mal formado no aplica nada', async () => {
    const { sessionId } = await createBlank();
    const result = await call('rdlc_apply_commands', {
      sessionId,
      commands: [textbox('A', 'one'), { cmd: 'setText', id: 'A' }],
    });
    expect(result.isError).toBe(true);
    expect(result['code']).toBe('E_INVALID_COMMAND');
    expect(result['failedIndex']).toBe(1);
    const outline = await call('rdlc_get_outline', { sessionId });
    expect(outline['text']).not.toContain('"A"');
  });

  it('en modo atómico un comando rechazado deshace los ya aplicados', async () => {
    const { sessionId } = await createBlank();
    const result = await call('rdlc_apply_commands', {
      sessionId,
      commands: [textbox('A', 'one'), { cmd: 'deleteItem', id: 'NoExiste' }],
    });
    expect(result.isError).toBe(true);
    expect(result['failedIndex']).toBe(1);
    expect(result['appliedBeforeFailure']).toBe(1);
    expect(result['rolledBack']).toBe(true);

    const outline = await call('rdlc_get_outline', { sessionId });
    expect(outline['text']).not.toContain('"A"');
  });

  it('con atomic:false conserva lo aplicado antes del fallo', async () => {
    const { sessionId } = await createBlank();
    const result = await call('rdlc_apply_commands', {
      sessionId,
      atomic: false,
      commands: [textbox('A', 'one'), { cmd: 'deleteItem', id: 'NoExiste' }],
    });
    expect(result.isError).toBe(true);
    expect(result['rolledBack']).toBeUndefined();
    const outline = await call('rdlc_get_outline', { sessionId });
    expect(outline['text']).toContain('"A"');
  });

  it('undo y redo operan sobre el journal de la sesión', async () => {
    const { sessionId } = await createBlank();
    await call('rdlc_apply_commands', { sessionId, commands: [textbox('A', 'one')] });

    expect((await call('rdlc_undo', { sessionId })).isError).toBe(false);
    expect((await call('rdlc_get_outline', { sessionId }))['text']).not.toContain('"A"');
    expect((await call('rdlc_redo', { sessionId })).isError).toBe(false);
    expect((await call('rdlc_get_outline', { sessionId }))['text']).toContain('"A"');
  });

  it('undo/redo sin historial avisan de que no cambiaron nada', async () => {
    const { sessionId } = await createBlank();
    expect((await call('rdlc_undo', { sessionId }))['changed']).toBe(false);
    expect((await call('rdlc_redo', { sessionId }))['changed']).toBe(false);

    await call('rdlc_apply_commands', { sessionId, commands: [textbox('A', 'one')] });
    expect((await call('rdlc_undo', { sessionId }))['changed']).toBe(true);
    expect((await call('rdlc_redo', { sessionId }))['changed']).toBe(true);
  });

  it('el outline marca lo que recorta y fullText lo da entero', async () => {
    const { sessionId } = await createBlank();
    const long = `=IIF(Fields!Carrier.Value = "", "none", ${'Fields!X.Value & '.repeat(12)}"end")`;
    await call('rdlc_apply_commands', { sessionId, commands: [textbox('Long', long)] });

    const short = String((await call('rdlc_get_outline', { sessionId }))['text']);
    expect(short).toMatch(/…\[\+\d+ chars\]/);
    expect(short).toContain('rdlc_get_item');
    expect(short).not.toContain('"end")');

    const full = String((await call('rdlc_get_outline', { sessionId, fullText: true }))['text']);
    expect(full).toContain('"end")');
    expect(full).not.toMatch(/…\[\+/);

    const item = await call('rdlc_get_item', { sessionId, id: 'Long' });
    expect(JSON.stringify(item['item'])).toContain('\\"end\\")');
  });

  it('las instrucciones prefieren el MCP al XML pero admiten editarlo si no hay comando', () => {
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain('rdlc_find');
    expect(instructions).toContain('setVisibility');
    expect(instructions).toMatch(/Only if NO command or tool covers the action/);
  });

  it('rdlc_find localiza textos, etiquetas, visibilidad y código con el id y el sitio exactos', async () => {
    const { sessionId } = await createBlank();
    const long = `=IIF(Fields!Carrier.Value = "", "none", ${'Fields!X.Value & '.repeat(30)}"end")`;
    await call('rdlc_apply_commands', {
      sessionId,
      commands: [
        textbox('Title', 'Invoice Carrier'),
        textbox('Long', long),
        { cmd: 'setVisibility', id: 'Title', hidden: '=Code.SetData(Fields!Carrier.Value)' },
        {
          cmd: 'setReportCode',
          code: 'Function SetData(x)\n  Return x ' + '& "carrier"\nEnd Function',
        },
      ],
    });

    const found = await call('rdlc_find', { sessionId, query: 'carrier' });
    expect(found.isError).toBe(false);
    const hits = found['hits'] as { id?: string; region: string; where: string; text: string }[];
    expect(hits.map((h) => `${h.region}:${h.id ?? ''}:${h.where}`)).toEqual(
      expect.arrayContaining([
        'body:Title:text p0.r0',
        'body:Title:hidden',
        'body:Long:text p0.r0',
        'code::line 2',
      ]),
    );
    const longHit = hits.find((h) => h.id === 'Long');
    expect(longHit?.text.length).toBeLessThan(long.length);
    expect(longHit?.text).toContain('Carrier');

    const bodyOnly = await call('rdlc_find', { sessionId, query: 'carrier', region: 'body' });
    expect((bodyOnly['hits'] as { region: string }[]).some((h) => h.region === 'code')).toBe(false);

    const cased = await call('rdlc_find', { sessionId, query: 'Carrier', caseSensitive: true });
    expect(cased['total']).toBeLessThan(found['total'] as number);
    const re = await call('rdlc_find', { sessionId, query: '^Invoice\\s+Carr', regex: true });
    expect(re['total']).toBe(1);

    const none = await call('rdlc_find', { sessionId, query: 'no-such-text' });
    expect(none['total']).toBe(0);
    expect(none['hits']).toEqual([]);
  });

  it('rdlc_find recorta con maxResults e informa del total; una regex inválida da error', async () => {
    const { sessionId } = await createBlank();
    await call('rdlc_apply_commands', {
      sessionId,
      commands: [textbox('A1', 'dup'), textbox('A2', 'dup'), textbox('A3', 'dup')],
    });
    const limited = await call('rdlc_find', { sessionId, query: 'dup', maxResults: 2 });
    expect(limited['total']).toBe(3);
    expect(limited['hits']).toHaveLength(2);
    expect(String(limited['truncated'])).toContain('2 of 3');

    const bad = await call('rdlc_find', { sessionId, query: '(', regex: true });
    expect(bad.isError).toBe(true);
    expect(bad['code']).toBe('E_INVALID_QUERY');
  });

  it('reabrir una sesión limpia relee el disco; con cambios sin guardar no pisa nada', async () => {
    const a = await createBlank('a.rdlc');
    const b = await createBlank('b.rdlc');
    await call('rdlc_apply_commands', {
      sessionId: b.sessionId,
      commands: [textbox('FromDisk', 'x')],
    });
    await call('rdlc_save', { sessionId: b.sessionId });

    await copyFile(b.path, a.path);
    const refreshed = await call('rdlc_open', { path: a.path });
    expect(refreshed['sessionId']).toBe(a.sessionId);
    expect(refreshed['refreshedFromDisk']).toBe(true);
    const outline = String((await call('rdlc_get_outline', { sessionId: a.sessionId }))['text']);
    expect(outline).toContain('"FromDisk"');

    await call('rdlc_apply_commands', { sessionId: a.sessionId, commands: [textbox('Mine', 'y')] });
    const kept = await call('rdlc_open', { path: a.path });
    expect(kept['refreshedFromDisk']).toBe(false);
    expect(kept['unsavedChanges']).toBe(true);
    const after = String((await call('rdlc_get_outline', { sessionId: a.sessionId }))['text']);
    expect(after).toContain('"Mine"');
  });

  it('cerrar con cambios pide guardar o forzar', async () => {
    const { sessionId } = await createBlank();
    await call('rdlc_apply_commands', { sessionId, commands: [textbox('A', 'one')] });

    const refused = await call('rdlc_close', { sessionId });
    expect(refused.isError).toBe(true);
    expect(refused['code']).toBe('E_DIRTY');
    expect((await call('rdlc_close', { sessionId, force: true })).isError).toBe(false);
    expect((await call('rdlc_list_sessions'))['sessions']).toEqual([]);
  });

  it('abrir dos veces el mismo fichero devuelve la misma sesión', async () => {
    const path = await writeFixture(tmp, 'BTCLoadingOrder.rdlc');
    const first = await call('rdlc_open', { path });
    const second = await call('rdlc_open', { path });
    expect(second['alreadyOpen']).toBe(true);
    expect(second['sessionId']).toBe(first['sessionId']);
  });

  it('abre un informe real y resume su estructura', async () => {
    const path = await writeFixture(tmp, 'BTCLoadingOrder.rdlc');
    const opened = await call('rdlc_open', { path });
    expect(opened.isError).toBe(false);
    const report = opened['report'] as {
      fields: unknown[];
      regions: { body: { items: Record<string, number> } };
    };
    expect(report.fields.length).toBeGreaterThan(0);
    expect(Object.values(report.regions.body.items).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);

    const outline = await call('rdlc_get_outline', {
      sessionId: opened['sessionId'],
      maxLines: 30,
    });
    const content = String(outline['text'])
      .split('\n')
      .filter((line) => !line.startsWith('…'));
    expect(content.length).toBeLessThanOrEqual(30);
  });

  it('rdlc_lint devuelve hallazgos con mensaje y resumen por gravedad; severity filtra', async () => {
    const path = await writeFixture(tmp, 'SalesInvoiceESP.rdlc');
    const opened = await call('rdlc_open', { path });
    const sessionId = opened['sessionId'] as string;

    const all = await call('rdlc_lint', { sessionId });
    expect(all.isError).toBe(false);
    expect(all['ok']).toBe(true);
    expect(Array.isArray(all['findings'])).toBe(true);
    const findings = all['findings'] as { rule: string; severity: string; message: string }[];
    for (const finding of findings) expect(typeof finding.message).toBe('string');
    const summary = all['summary'] as Record<string, number>;
    expect((summary['error'] ?? 0) + (summary['warning'] ?? 0) + (summary['hint'] ?? 0)).toBe(
      findings.length,
    );

    const errorsOnly = await call('rdlc_lint', { sessionId, severity: 'error' });
    expect(errorsOnly.isError).toBe(false);
    for (const finding of errorsOnly['findings'] as { severity: string }[]) {
      expect(finding.severity).toBe('error');
    }

    const unknown = await call('rdlc_lint', { sessionId: 'no-such-session' });
    expect(unknown.isError).toBe(true);
  });

  it('rdlc_list_commands da firmas y esquemas exactos', async () => {
    const index = await call('rdlc_list_commands');
    expect(index['commands']).toEqual(
      expect.arrayContaining(['setText(id, p, r, value)', 'setRunLabel(id, p, r, label)']),
    );

    const detail = await call('rdlc_list_commands', { names: ['setText'] });
    const [schema] = detail['schemas'] as { properties: Record<string, unknown> }[];
    expect(Object.keys(schema?.properties ?? {})).toEqual(
      expect.arrayContaining(['cmd', 'id', 'p', 'r', 'value']),
    );

    const labelDetail = await call('rdlc_list_commands', { names: ['setRunLabel'] });
    const [labelSchema] = labelDetail['schemas'] as { properties: Record<string, unknown> }[];
    expect(Object.keys(labelSchema?.properties ?? {})).toEqual(
      expect.arrayContaining(['cmd', 'id', 'p', 'r', 'label']),
    );

    expect((await call('rdlc_list_commands', { names: ['nope'] })).isError).toBe(true);
  });

  it('moveItems, duplicateItems y deleteItems actúan una vez sobre lo anidado', async () => {
    const { sessionId } = await createBlank();
    const box = (value: number) => ({ value, unit: 'cm' });
    await call('rdlc_apply_commands', {
      sessionId,
      commands: [
        {
          cmd: 'insertItem',
          scope: { kind: 'body' },
          index: 0,
          item: {
            kind: 'rectangle',
            name: 'Box',
            top: box(0),
            left: box(1),
            width: box(8),
            height: box(1),
          },
        },
        {
          cmd: 'insertItem',
          scope: { kind: 'rectangle', id: 'Box' },
          index: 0,
          item: {
            kind: 'textbox',
            name: 'Inner',
            top: box(0),
            left: box(0),
            width: box(2),
            height: box(0.5),
            text: 'x',
          },
        },
      ],
    });
    const apply = async (command: Record<string, unknown>) => {
      const reply = await call('rdlc_apply_commands', { sessionId, commands: [command] });
      expect(reply.isError).toBe(false);
      return (reply['results'] as { ids?: string[]; applied?: { id: string }[] }[])[0]!;
    };
    const itemOf = async (id: string) =>
      (await call('rdlc_get_item', { sessionId, id }))['item'] as Record<string, unknown>;
    const ids = ['Inner', 'Box'];
    const inner = await itemOf('Inner');

    const moved = await apply({ cmd: 'moveItems', ids, dx: box(1), dy: box(0.5) });
    expect(moved.applied?.map((entry) => entry.id)).toEqual(['Box']);
    expect(await itemOf('Box')).toMatchObject({ top: box(0.5), left: box(2) });
    expect(await itemOf('Inner')).toEqual(inner);

    const duplicated = await apply({ cmd: 'duplicateItems', ids });
    expect(duplicated.ids).toHaveLength(1);

    await apply({ cmd: 'deleteItems', ids });
    const outline = (await call('rdlc_get_outline', { sessionId }))['text'] as string;
    expect(outline).not.toContain('"Box"');
    expect(outline).not.toContain('"Inner"');
  });

  it('rechaza rutas que no son .rdlc/.rdl y no pisa ficheros existentes', async () => {
    expect((await call('rdlc_create', { path: join(tmp, 'x.txt') }))['code']).toBe(
      'E_INVALID_PATH',
    );

    const path = join(tmp, 'exists.rdlc');
    await writeFile(path, 'keep me');
    const refused = await call('rdlc_create', { path });
    expect(refused.isError).toBe(true);
    expect(await readFile(path, 'utf8')).toBe('keep me');
  });
});
