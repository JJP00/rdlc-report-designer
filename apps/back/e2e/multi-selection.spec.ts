import { appEnv } from './launch.js';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const fixture = join(here, '..', '..', '..', 'fixtures', 'corpus', 'PalletOutput.rdlc');
const NESTED = ['Textbox25', 'Rectangle2', 'Textbox28', 'Textbox30', 'Rectangle3', 'Textbox6'];

interface Item {
  id: string;
  top: { value: number };
  left: { value: number };
  children?: Item[];
  body?: { rows: { cells: { content: Item | null }[] }[] };
}

let app: ElectronApplication;
let page: Page;
let workspace = '';

test.beforeEach(async () => {
  workspace = join(tmpdir(), `rdlc-e2e-multimove-${Date.now()}`);
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, 'PalletOutput.rdlc');
  copyFileSync(fixture, file);
  app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1024, 728));
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcStage']),
  );
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
  await page.waitForFunction(() => window.innerWidth <= 1024);
  await zoomOutUntilTheTableFits();
});

async function zoomOutUntilTheTableFits(): Promise<void> {
  await expect
    .poll(async () => {
      const table = await screenBox('Tablix4');
      const visible = await page.evaluate(() => window.innerHeight);
      if (table.y + table.height + 40 < visible) return true;
      await page.getByRole('button', { name: 'Reducir zoom' }).click();
      return false;
    })
    .toBe(true);
}

test.afterEach(async () => {
  const closing = app.close().catch(() => undefined);
  await page
    .getByTestId('unsaved-changes-dialog')
    .getByRole('button', { name: 'Salir sin guardar' })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await closing;
  try {
    rmSync(workspace, { recursive: true, force: true });
  } catch {}
});

async function positions(): Promise<Record<string, [number, number]>> {
  const items = await page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
      page: { body: { items: unknown[] } };
    };
    return projection.page.body.items;
  });
  const result: Record<string, [number, number]> = {};
  const walk = (item: Item): void => {
    result[item.id] = [item.top.value, item.left.value];
    item.children?.forEach(walk);
    for (const row of item.body?.rows ?? []) {
      for (const cell of row.cells) if (cell.content) walk(cell.content);
    }
  };
  (items as Item[]).forEach(walk);
  return result;
}

async function screenBox(
  id: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  return page.evaluate((target) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      container(): HTMLElement;
      findOne(predicate: (node: { id(): string }) => boolean): {
        getClientRect(): { x: number; y: number; width: number; height: number };
      };
    };
    const rect = stage.findOne((node) => node.id() === target).getClientRect();
    const container = stage.container().getBoundingClientRect();
    return {
      x: container.left + rect.x,
      y: container.top + rect.y,
      width: rect.width,
      height: rect.height,
    };
  }, id);
}

async function selectEverything(): Promise<void> {
  const table = await screenBox('Tablix4');
  await page.mouse.move(table.x - 12, table.y - 12);
  await page.mouse.down();
  await page.mouse.move(table.x + table.width + 6, table.y + table.height + 6, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          ((window as never as Record<string, unknown>)['__rdlcSelectionIds'] as string[]).length,
      ),
    )
    .toBeGreaterThan(NESTED.length);
}

async function expectOnlyTheTableToMove(before: Record<string, [number, number]>): Promise<void> {
  await expect.poll(async () => (await positions())['Tablix4']).not.toEqual(before['Tablix4']);
  await page.waitForTimeout(800);
  const after = await positions();
  for (const id of NESTED) expect(after[id], id).toEqual(before[id]);
}

test('mover con el teclado todo lo seleccionado respeta las posiciones anidadas', async () => {
  const before = await positions();
  await selectEverything();
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowLeft');
  await expectOnlyTheTableToMove(before);
});

for (const grabbed of ['Textbox28', 'Textbox6']) {
  test(`arrastrar desde ${grabbed} con todo seleccionado mueve la tabla entera`, async () => {
    const before = await positions();
    const nodeBefore = await screenBox(grabbed);
    const tableBefore = await screenBox('Tablix4');
    await selectEverything();
    const x = nodeBefore.x + nodeBefore.width / 2;
    const y = nodeBefore.y + nodeBefore.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 30, y - 30, { steps: 8 });
    await page.mouse.up();
    await expectOnlyTheTableToMove(before);

    const nodeAfter = await screenBox(grabbed);
    const tableAfter = await screenBox('Tablix4');
    expect(nodeAfter.x - tableAfter.x).toBeCloseTo(nodeBefore.x - tableBefore.x, 0);
    expect(nodeAfter.y - tableAfter.y).toBeCloseTo(nodeBefore.y - tableBefore.y, 0);
  });
}

async function bodyIds(): Promise<string[]> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
      page: { body: { items: { id: string }[] } };
    };
    return projection.page.body.items.map((item) => item.id);
  });
}

async function expectOneMoreTable(
  before: string[],
  count: number,
  original: Record<string, [number, number]>,
): Promise<void> {
  await expect.poll(async () => (await bodyIds()).length).toBe(before.length + 1);
  const after = await positions();
  expect(Object.keys(after).length).toBe(count + Object.keys(original).length);
  for (const id of NESTED) expect(after[id], id).toEqual(original[id]);
}

test('duplicar con todo seleccionado duplica la tabla una sola vez', async () => {
  const ids = await bodyIds();
  const before = await positions();
  await selectEverything();
  await page.keyboard.press('Control+d');
  await expectOneMoreTable(ids, Object.keys(before).length, before);
});

test('copiar y pegar con todo seleccionado pega la tabla una sola vez', async () => {
  const ids = await bodyIds();
  const before = await positions();
  await selectEverything();
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(500);
  const table = await screenBox('Tablix4');
  await page.mouse.click(table.x - 12, table.y - 12);
  await page.keyboard.press('Control+v');
  await expectOneMoreTable(ids, Object.keys(before).length, before);
});

test('cortar con todo seleccionado quita la tabla y deshacer la devuelve', async () => {
  const ids = await bodyIds();
  const before = await positions();
  await selectEverything();
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await bodyIds()).length).toBe(ids.length - 1);
  await page.keyboard.press('Control+z');
  await expect.poll(positions).toEqual(before);
});

test('suprimir con todo seleccionado quita la tabla y deshacer la devuelve', async () => {
  const ids = await bodyIds();
  const before = await positions();
  await selectEverything();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await bodyIds()).length).toBe(ids.length - 1);
  await page.keyboard.press('Control+z');
  await expect.poll(positions).toEqual(before);
});
