import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appEnv } from './launch.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const fixture = join(here, '..', '..', '..', 'fixtures', 'corpus', 'PalletOutput.rdlc');

let app: ElectronApplication;
let page: Page;
let workspace: string;
let file: string;
let secondFile: string;

test.beforeAll(async () => {
  workspace = join(tmpdir(), `rdlc-e2e-lifecycle-${Date.now()}`);
  mkdirSync(workspace, { recursive: true });
  file = join(workspace, 'PalletOutput.rdlc');
  copyFileSync(fixture, file);
  secondFile = join(workspace, 'Segundo.rdlc');
  copyFileSync(
    join(here, '..', '..', '..', 'fixtures', 'corpus', 'SalesCreditMemoESP.rdlc'),
    secondFile,
  );

  app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
});

test.afterAll(async () => {
  if (!app) return;
  const closing = app.close().catch(() => undefined);
  await page
    .getByTestId('unsaved-changes-dialog')
    .getByRole('button', { name: 'Salir sin guardar' })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await closing;
});

async function projectionVersion(): Promise<number> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcProjection'] as { version: number })
        .version,
  );
}

async function itemCount(): Promise<number> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
      page: { body: { items: unknown[] } };
    };
    return projection.page.body.items.length;
  });
}

async function statusText(): Promise<string> {
  return (await page.locator('footer').first().innerText()).replace(/\s+/g, ' ');
}

async function isDirty(): Promise<boolean> {
  return page.evaluate(() => (document.querySelector('footer')?.innerText ?? '').includes('*'));
}

async function insertTextbox(): Promise<void> {
  const before = await itemCount();
  await page.getByRole('button', { name: 'Insertar textbox' }).click();
  await expect
    .poll(itemCount, { message: 'el textbox debe aparecer en la proyección' })
    .toBe(before + 1);
}

async function selectedId(): Promise<string | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcSelection'] as { id?: string } | null)
        ?.id ?? null,
  );
}

async function selectItemViaPalette(id: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Buscar elemento, variable o acción…').fill(id);
  await page.waitForTimeout(250);
  await page.getByRole('option', { name: new RegExp(`^${id}\\b`) }).click();
  await expect.poll(selectedId).toBe(id);
}

async function requestWindowClose(): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
}

test('Ctrl+S guarda (bytes idénticos) sin cambios', async () => {
  await page.keyboard.press('Control+s');
  await expect.poll(statusText).toContain('Guardado');
});

test('con cambios sin guardar, abrir el mismo reciente activa su pestaña sin preguntar', async () => {
  const before = await itemCount();
  await insertTextbox();
  await expect.poll(itemCount).toBe(before + 1);
  const versionAfterEdit = await projectionVersion();

  await page.getByRole('button', { name: 'Fichero' }).click();
  await page.getByRole('menuitem', { name: 'Recientes' }).click();
  const recent = page.getByRole('menuitem').and(page.getByTitle(file, { exact: true }));
  await expect(recent).toHaveAccessibleName(/^PalletOutput\.rdlc\s/);
  await recent.click();

  const dialog = page.getByTestId('unsaved-changes-dialog');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('tab-strip').getByTestId('tab-item')).toHaveCount(1);
  await expect(page.getByTestId('tab-item')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(itemCount).toBe(before + 1);
  expect(await projectionVersion(), 'el reciente no recarga ni reabre').toBe(versionAfterEdit);
  await expect.poll(isDirty).toBe(true);

  await page.keyboard.press('Control+s');
  await expect.poll(statusText).toContain('Guardado');
});

test('el conflicto ofrece recargar / sobrescribir / guardar como', async () => {
  const before = await itemCount();
  await insertTextbox();

  const currentBytes = readFileSync(file);
  writeFileSync(
    file,
    currentBytes.toString('utf8').replace('<Value>(</Value>', '<Value>[EXTERNO]</Value>'),
    'utf8',
  );

  const dialog = page.getByTestId('conflict-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Recargar desde disco/ }).click();
  await expect(dialog).toBeHidden();

  await expect.poll(itemCount).toBe(before);
  await expect.poll(statusText).toContain('Recargado');
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.stringify((window as never as Record<string, unknown>)['__rdlcProjection']).includes(
          '[EXTERNO]',
        ),
      ),
    )
    .toBe(true);

  writeFileSync(file, currentBytes);
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.stringify((window as never as Record<string, unknown>)['__rdlcProjection']).includes(
          '[EXTERNO]',
        ),
      ),
    )
    .toBe(false);
});

test('Guardar como… escribe en la ruta nueva y la sesión sigue ahí', async () => {
  const target = join(workspace, 'Copia.rdlc');

  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, target);

  const before = await itemCount();
  await insertTextbox();

  await page.getByRole('button', { name: 'Fichero' }).click();
  await page.getByRole('menuitem', { name: 'Guardar como…' }).click();
  await expect.poll(() => existsSync(target)).toBe(true);
  await expect.poll(statusText).toContain('Guardado como');

  await page.keyboard.press('Control+s');
  await expect.poll(statusText).toContain('Guardado');

  const savedXml = readFileSync(target, 'utf8');
  const originalXml = readFileSync(file, 'utf8');
  expect(savedXml).toContain('Textbox');
  expect(originalXml).not.toBe(savedXml);
  expect(await itemCount()).toBe(before + 1);
});

test('cerrar la ventana con cambios sin guardar pide confirmación', async () => {
  await insertTextbox();

  await requestWindowClose();

  const dialog = page.getByTestId('unsaved-changes-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();

  expect(await app.windows().length).toBe(1);
  await expect.poll(isDirty).toBe(true);
  await page.keyboard.press('Control+s');
  await expect.poll(isDirty).toBe(false);
});

test('pestañas: «guardar como» a una ruta abierta se aborta y la UI no viaja', async () => {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [filePath],
    })) as typeof dialog.showOpenDialog;
  }, secondFile);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+o');

  const tabs = page.getByTestId('tab-strip').getByTestId('tab-item');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toContainText('Segundo.rdlc');

  await app.evaluate(
    ({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    },
    join(workspace, 'Copia.rdlc'),
  );
  await page.getByRole('button', { name: 'Fichero' }).click();
  await page.getByRole('menuitem', { name: 'Guardar como…' }).click();
  await expect(page.getByRole('alert').first()).toContainText(
    'Esa ruta ya está abierta en otra pestaña',
  );
  await page.getByRole('button', { name: 'Cerrar el aviso' }).click();
  await expect(tabs).toHaveCount(2);

  await selectItemViaPalette('Tablix7');
  await tabs.nth(0).click();
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await selectItemViaPalette('Textbox25');
  await page.getByRole('button', { name: /^Zoom:/ }).click();
  await page.getByRole('menuitem', { name: '50 %', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zoom: 50 %' })).toBeVisible();

  await tabs.nth(1).click();
  await expect
    .poll(selectedId, { message: 'la segunda pestaña recupera su Tablix' })
    .toBe('Tablix7');
  await expect(page.getByRole('button', { name: 'Zoom: 60 %' })).toBeVisible();

  await tabs.nth(0).click();
  await expect
    .poll(selectedId, { message: 'la primera pestaña recupera su selección' })
    .toBe('Textbox25');
  await expect(page.getByRole('button', { name: 'Zoom: 50 %' })).toBeVisible();
});

test('cerrar la ventana con dos pestañas sucias: Guardar todas o Cancelar', async () => {
  const tabs = page.getByTestId('tab-strip').getByTestId('tab-item');

  await insertTextbox();
  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await insertTextbox();

  await requestWindowClose();
  const dialog = page.getByTestId('save-all-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Copia.rdlc');
  await expect(dialog).toContainText('Segundo.rdlc');

  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  expect(await app.windows().length).toBe(1);

  const copiaFile = join(workspace, 'Copia.rdlc');
  const copiaBefore = readFileSync(copiaFile);
  const segundoBefore = readFileSync(secondFile);
  await requestWindowClose();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar todas' }).click();
  await expect
    .poll(() => page.isClosed(), { message: 'la ventana se cierra tras guardar' })
    .toBe(true);
  expect(readFileSync(copiaFile)).not.toEqual(copiaBefore);
  expect(readFileSync(secondFile)).not.toEqual(segundoBefore);
});
