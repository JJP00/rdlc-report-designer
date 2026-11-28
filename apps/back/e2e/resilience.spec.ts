import { appEnv } from './launch.js';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const corpus = join(here, '..', '..', '..', 'fixtures', 'corpus');

const TITLE = 'PalletOutput.rdlc — RDLC Report Designer';
const TITLE_DIRTY = 'PalletOutput.rdlc * — RDLC Report Designer';

interface Ctx {
  app: ElectronApplication;
  page: Page;
  workspace: string;
  file: string;
}

async function launch(fixtureName: string): Promise<Ctx> {
  const workspace = join(
    tmpdir(),
    `rdlc-e2e-res-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, fixtureName);
  copyFileSync(join(corpus, fixtureName), file);
  const app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
  return { app, page, workspace, file };
}

async function shutdown(ctx: Ctx | undefined): Promise<void> {
  if (!ctx) return;
  const closing = ctx.app.close().catch(() => undefined);
  await ctx.page
    .getByTestId('unsaved-changes-dialog')
    .getByRole('button', { name: 'Salir sin guardar' })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await closing;
}

function useApp(fixtureName: string): () => Ctx {
  let ctx: Ctx | undefined;
  test.beforeAll(async () => {
    ctx = await launch(fixtureName);
  });
  test.afterAll(async () => {
    await shutdown(ctx);
  });
  return () => ctx!;
}

async function projectionVersion(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcProjection'] as { version: number })
        .version,
  );
}

async function itemCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
      page: { body: { items: unknown[] } };
    };
    return projection.page.body.items.length;
  });
}

async function statusText(page: Page): Promise<string> {
  return (await page.locator('footer').first().innerText()).replace(/\s+/g, ' ');
}

async function insertTextbox(page: Page): Promise<void> {
  const before = await itemCount(page);
  await page.getByRole('button', { name: 'Insertar textbox' }).click();
  await expect
    .poll(() => itemCount(page), { message: 'el textbox debe aparecer en la proyección' })
    .toBe(before + 1);
}

async function conflictVisible(page: Page): Promise<boolean> {
  if (
    await page
      .getByTestId('conflict-dialog')
      .isVisible()
      .catch(() => false)
  )
    return true;
  return page
    .getByText(/cambió por fuera y hay cambios sin guardar/)
    .isVisible()
    .catch(() => false);
}

test.describe('BUG-59/58/51 la sesión y sus cambios sin guardar', () => {
  const ctx = useApp('PalletOutput.rdlc');

  test('BUG-59: el título muestra el informe y el * de cambios sin guardar', async () => {
    const { page, file } = ctx();
    const original = readFileSync(file);
    await expect.poll(() => page.title(), { message: 'título tras abrir' }).toBe(TITLE);

    await insertTextbox(page);
    await expect
      .poll(() => page.title(), { message: 'título con cambios sin guardar' })
      .toBe(TITLE_DIRTY);

    await page.keyboard.press('Control+s');
    await expect.poll(() => page.title(), { message: 'título tras guardar' }).toBe(TITLE);
    expect(readFileSync(file).equals(original), 'el guardado debe escribir el textbox').toBe(false);
  });

  test('BUG-58: insertar un textbox no deja insertItem/Comando/aplicado en el pie', async () => {
    const { page } = ctx();
    const before = await itemCount(page);
    await insertTextbox(page);
    await page.waitForTimeout(300);

    const footer = await statusText(page);
    expect(footer).not.toContain('insertItem');
    expect(footer).not.toContain('Comando');
    expect(footer).not.toContain('aplicado');

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.keyboard.press('Control+z');
    await expect.poll(() => itemCount(page)).toBe(before);
  });

  test('BUG-51: recargar la interfaz re-adopta la sesión viva', async () => {
    const { page } = ctx();
    const before = await itemCount(page);
    await insertTextbox(page);
    await expect.poll(() => page.title(), { message: 'sucio antes de recargar' }).toBe(TITLE_DIRTY);
    const versionBefore = await projectionVersion(page);

    await page.reload();
    await page.waitForFunction(() =>
      Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
    );

    await expect.poll(() => statusText(page)).toContain('Sesión recuperada');
    await expect.poll(() => projectionVersion(page)).toBe(versionBefore);
    expect(await itemCount(page)).toBe(before + 1);
    await expect.poll(() => page.title()).toBe(TITLE_DIRTY);

    await page.keyboard.press('Control+s');
    await expect.poll(() => page.title()).toBe(TITLE);
  });
});

test.describe('BUG-55/53 el fichero cambia por fuera', () => {
  const ctx = useApp('PalletOutput.rdlc');

  test('BUG-55: el fichero desaparecido avisa en ámbar y retira el aviso al volver', async () => {
    const { page, file } = ctx();
    const original = readFileSync(file);

    unlinkSync(file);
    const banner = page.getByTestId('file-missing-banner');
    await expect(banner, 'el borrado externo debe avisarse').toBeVisible({ timeout: 15_000 });
    await expect(banner).toContainText('ya no existe en disco');
    expect(await conflictVisible(page), 'un borrado no es un conflicto').toBe(false);

    writeFileSync(file, original);
    await expect(banner, 'el aviso debe retirarse al volver el fichero').toBeHidden({
      timeout: 15_000,
    });
    expect(await conflictVisible(page), 'seguir sin conflicto tras volver').toBe(false);
  });

  test('BUG-53: un cambio externo ilegible avisa en suave, sin conflicto, y se recupera', async () => {
    const { page, file } = ctx();
    const original = readFileSync(file);
    const versionBefore = await projectionVersion(page);

    writeFileSync(file, 'esto no es XML <Report', 'utf8');
    await expect.poll(() => statusText(page), { timeout: 15_000 }).toContain('no se pudo leer');
    expect(await conflictVisible(page), 'un fichero ilegible no es un conflicto').toBe(false);

    writeFileSync(file, original);
    await expect
      .poll(() => statusText(page), { timeout: 15_000 })
      .toContain('Recargado desde disco');
    await expect
      .poll(() => projectionVersion(page), { message: 'la recarga externa avanza la versión' })
      .toBeGreaterThan(versionBefore);
    expect(await conflictVisible(page), 'sin conflicto tras recuperarse').toBe(false);
  });
});
