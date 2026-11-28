import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appEnv } from './launch.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const corpus = join(here, '..', '..', '..', 'fixtures', 'corpus');

interface Ctx {
  app: ElectronApplication;
  page: Page;
  workspace: string;
  file: string;
  secondFile: string;
}

async function launch(): Promise<Ctx> {
  const workspace = join(
    tmpdir(),
    `rdlc-e2e-tabs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, 'PalletOutput.rdlc');
  copyFileSync(join(corpus, 'PalletOutput.rdlc'), file);
  const secondFile = join(workspace, 'Segundo.rdlc');
  copyFileSync(join(corpus, 'SalesCreditMemoESP.rdlc'), secondFile);

  const app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
  return { app, page, workspace, file, secondFile };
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

function useApp(): () => Ctx {
  let ctx: Ctx | undefined;
  test.beforeAll(async () => {
    ctx = await launch();
  });
  test.afterAll(async () => {
    await shutdown(ctx);
  });
  return () => ctx!;
}

function tabsOf(page: Page): Locator {
  return page.getByTestId('tab-strip').getByTestId('tab-item');
}

function closeButtonOf(tab: Locator): Locator {
  return tab.locator('..').getByTestId('tab-close');
}

function normalize(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

async function itemCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
      page: { body: { items: unknown[] } };
    };
    return projection.page.body.items.length;
  });
}

async function projectionVersion(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcProjection'] as { version: number })
        .version,
  );
}

async function selectedId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcSelection'] as { id?: string } | null)
        ?.id ?? null,
  );
}

async function insertTextbox(page: Page): Promise<void> {
  const before = await itemCount(page);
  await page.getByRole('button', { name: 'Insertar textbox' }).click();
  await expect
    .poll(() => itemCount(page), { message: 'el textbox debe aparecer en la proyección' })
    .toBe(before + 1);
}

async function selectItemViaPalette(page: Page, id: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Buscar elemento, variable o acción…').fill(id);
  await page.waitForTimeout(250);
  await page.getByRole('option', { name: new RegExp(`^${id}\\b`) }).click();
  await expect.poll(() => selectedId(page)).toBe(id);
}

async function setZoom(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: /^Zoom:/ }).click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
  await expect(page.getByRole('button', { name: `Zoom: ${label}` })).toBeVisible();
}

async function stubOpenDialog(app: ElectronApplication, filePath: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [path],
    })) as typeof dialog.showOpenDialog;
  }, filePath);
}

async function openViaToolbar(ctx: Ctx, path: string): Promise<void> {
  await stubOpenDialog(ctx.app, path);
  await ctx.page.getByRole('button', { name: 'Fichero' }).click();
  await ctx.page.getByRole('menuitem', { name: 'Abrir…' }).click();
}

async function closeTabDiscarding(page: Page, tab: Locator): Promise<void> {
  const dirty = (await tab.getAttribute('data-dirty')) === 'true';
  await closeButtonOf(tab).click();
  const dialog = page.getByTestId('unsaved-changes-dialog');
  if (dirty) {
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar sin guardar' }).click();
    await expect(dialog).toBeHidden();
    return;
  }
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole('button', { name: 'Cerrar sin guardar' }).click();
  }
}

async function resetWorkspace(ctx: Ctx): Promise<void> {
  const { page, file } = ctx;
  const tabs = tabsOf(page);
  if ((await tabs.count()) === 1 && (await tabs.nth(0).getAttribute('data-dirty')) === 'false') {
    const path = await tabs.nth(0).getAttribute('data-path');
    if (path !== null && normalize(path) === normalize(file)) return;
  }

  for (let guard = 0; guard < 8 && (await tabs.count()) > 0; guard += 1) {
    const before = await tabs.count();
    const last = tabs.last();
    await last.click();
    await closeTabDiscarding(page, last);
    await expect(tabs).toHaveCount(before - 1);
  }
  await expect(tabs).toHaveCount(0);

  await openViaToolbar(ctx, file);
  await expect(tabs).toHaveCount(1);
  await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'false');
}

async function requestWindowClose(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
}

async function ensureTwoDirtyTabs(ctx: Ctx): Promise<void> {
  const { page, secondFile } = ctx;
  const tabs = tabsOf(page);
  if ((await tabs.count()) < 2) await openViaToolbar(ctx, secondFile);
  await expect(tabs).toHaveCount(2);
  for (const index of [0, 1]) {
    await tabs.nth(index).click();
    if ((await tabs.nth(index).getAttribute('data-dirty')) !== 'true') {
      await insertTextbox(page);
    }
    await expect(tabs.nth(index)).toHaveAttribute('data-dirty', 'true');
  }
}

test.describe('pestañas · dos informes abiertos', () => {
  const ctx = useApp();

  test('dos pestañas con su nombre; activación por click y Ctrl+Tab con vuelta', async () => {
    const { page, file, secondFile } = ctx();
    const tabs = tabsOf(page);
    await resetWorkspace(ctx());

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toContainText('PalletOutput.rdlc');
    await expect(tabs.nth(1)).toContainText('Segundo.rdlc');
    expect(normalize((await tabs.nth(0).getAttribute('data-path')) ?? '')).toBe(normalize(file));
    expect(normalize((await tabs.nth(1).getAttribute('data-path')) ?? '')).toBe(
      normalize(secondFile),
    );
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'false');
    await expect.poll(() => page.title()).toBe('PalletOutput.rdlc — RDLC Report Designer');

    await page.keyboard.press('Control+Tab');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => page.title()).toBe('Segundo.rdlc — RDLC Report Designer');
    await page.keyboard.press('Control+Tab');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+Shift+Tab');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await closeTabDiscarding(page, tabs.nth(1));
    await expect(tabs).toHaveCount(1);
  });

  test('dirty y undo son independientes por pestaña', async () => {
    const { page, secondFile } = ctx();
    const tabs = tabsOf(page);
    await resetWorkspace(ctx());

    const a0 = await itemCount(page);
    await insertTextbox(page);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');
    await expect.poll(() => page.title()).toBe('PalletOutput.rdlc * — RDLC Report Designer');

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'false');
    await expect.poll(() => page.title()).toBe('Segundo.rdlc — RDLC Report Designer');
    const b0 = await itemCount(page);

    await insertTextbox(page);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'true');
    await expect.poll(() => page.title()).toBe('Segundo.rdlc * — RDLC Report Designer');
    await page.keyboard.press('Control+z');
    await expect.poll(() => itemCount(page)).toBe(b0);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'false');
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');

    await tabs.nth(0).click();
    await expect.poll(() => itemCount(page)).toBe(a0 + 1);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');
    await expect.poll(() => page.title()).toBe('PalletOutput.rdlc * — RDLC Report Designer');

    await page.keyboard.press('Control+z');
    await expect.poll(() => itemCount(page)).toBe(a0);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'false');
    await closeTabDiscarding(page, tabs.nth(1));
    await expect(tabs).toHaveCount(1);
  });

  test('selección y zoom de cada pestaña se conservan al cambiar', async () => {
    const { page, secondFile } = ctx();
    const tabs = tabsOf(page);
    await resetWorkspace(ctx());

    await tabs.nth(0).click();
    await selectItemViaPalette(page, 'Textbox25');
    await setZoom(page, '50 %');

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await selectItemViaPalette(page, 'Tablix7');
    await expect(page.getByRole('button', { name: 'Zoom: 60 %' })).toBeVisible();

    await tabs.nth(0).click();
    await expect
      .poll(() => selectedId(page), { message: 'A recupera Textbox25' })
      .toBe('Textbox25');
    await expect(page.getByRole('button', { name: 'Zoom: 50 %' })).toBeVisible();

    await tabs.nth(1).click();
    await expect.poll(() => selectedId(page), { message: 'B recupera Tablix7' }).toBe('Tablix7');
    await expect(page.getByRole('button', { name: 'Zoom: 60 %' })).toBeVisible();

    await closeTabDiscarding(page, tabs.nth(1));
    await expect(tabs).toHaveCount(1);
  });

  test('abrir la ruta ya abierta activa su pestaña sin recargar', async () => {
    const { page, secondFile } = ctx();
    const tabs = tabsOf(page);
    await resetWorkspace(ctx());

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    const b0 = await itemCount(page);
    await insertTextbox(page);
    const versionBefore = await projectionVersion(page);
    const sessionBefore = await tabs.nth(1).getAttribute('data-session-id');
    expect(sessionBefore, 'la pestaña tiene sesión').toBeTruthy();

    await tabs.nth(0).click();
    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toHaveAttribute('data-session-id', sessionBefore!);
    await expect
      .poll(() => projectionVersion(page), { message: 'no debe recargar el documento' })
      .toBe(versionBefore);
    await expect.poll(() => itemCount(page)).toBe(b0 + 1);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'true');

    await page.keyboard.press('Control+z');
    await expect.poll(() => itemCount(page)).toBe(b0);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'false');
    await closeTabDiscarding(page, tabs.nth(1));
    await expect(tabs).toHaveCount(1);
  });
});

test.describe('pestañas · cierre de pestaña con guarda', () => {
  const ctx = useApp();

  test('Ctrl+W con cambios: Cancelar la mantiene; Descartar la cierra y activa la vecina derecha', async () => {
    const { page, secondFile } = ctx();
    const tabs = tabsOf(page);
    const dialog = page.getByTestId('unsaved-changes-dialog');
    await resetWorkspace(ctx());

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);

    await tabs.nth(0).click();
    const a0 = await itemCount(page);
    await insertTextbox(page);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');

    await page.keyboard.press('Control+w');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('PalletOutput.rdlc');
    await expect(dialog).toContainText('cerrar su pestaña');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');
    await expect.poll(() => itemCount(page)).toBe(a0 + 1);

    await closeButtonOf(tabs.nth(0)).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar sin guardar' }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toContainText('Segundo.rdlc');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => page.title()).toBe('Segundo.rdlc — RDLC Report Designer');
  });

  test('cerrar la última sucia activa la vecina izquierda; la última limpia deja el editor vacío', async () => {
    const { page, secondFile } = ctx();
    const tabs = tabsOf(page);
    const dialog = page.getByTestId('unsaved-changes-dialog');
    await resetWorkspace(ctx());
    const a0 = await itemCount(page);

    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await insertTextbox(page);
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'true');

    await page.keyboard.press('Control+w');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Segundo.rdlc');
    await dialog.getByRole('button', { name: 'Cerrar sin guardar' }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toContainText('PalletOutput.rdlc');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => itemCount(page), { message: 'A conserva su contenido' }).toBe(a0);

    await page.keyboard.press('Control+w');
    await expect(dialog).toHaveCount(0);
    await expect(tabs).toHaveCount(0);
    await expect(page.locator('footer').first()).toContainText('Informe cerrado');
    expect(await ctx().app.windows().length).toBe(1);
  });
});

test.describe('pestañas · cierre de ventana con varias sucias', () => {
  const ctx = useApp();

  test('Cancelar mantiene la ventana y las pestañas sucias', async () => {
    const { page, app } = ctx();
    const tabs = tabsOf(page);
    await resetWorkspace(ctx());

    await ensureTwoDirtyTabs(ctx());
    await requestWindowClose(app);

    const dialog = page.getByTestId('save-all-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('PalletOutput.rdlc');
    await expect(dialog).toContainText('Segundo.rdlc');

    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    expect(await app.windows().length).toBe(1);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'true');
  });

  test('Descartar todas sale sin escribir y cierra la ventana', async () => {
    const { page, app, file, secondFile } = ctx();
    await ensureTwoDirtyTabs(ctx());
    const beforeA = readFileSync(file);
    const beforeB = readFileSync(secondFile);

    await requestWindowClose(app);
    const dialog = page.getByTestId('save-all-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Descartar todas' }).click();
    await expect
      .poll(() => page.isClosed(), { message: 'la ventana se cierra al descartar' })
      .toBe(true);

    expect(readFileSync(file).equals(beforeA), 'el primer fichero no cambia').toBe(true);
    expect(readFileSync(secondFile).equals(beforeB), 'el segundo fichero no cambia').toBe(true);
  });
});

test.describe('pestañas · el conflicto pertenece a su pestaña', () => {
  const ctx = useApp();

  test('el conflicto de A no viaja a B y vuelve a la vista al volver a A', async () => {
    const { page, file, secondFile } = ctx();
    const tabs = tabsOf(page);
    const dialog = page.getByTestId('conflict-dialog');
    await resetWorkspace(ctx());

    const a0 = await itemCount(page);
    await insertTextbox(page);
    await openViaToolbar(ctx(), secondFile);
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    const current = readFileSync(file, 'utf8');
    writeFileSync(file, current.replace('<Value>(</Value>', '<Value>[EXTERNO]</Value>'), 'utf8');
    await expect(tabs.nth(0)).toHaveAttribute('data-conflict', 'true', { timeout: 15_000 });
    await expect(tabs.nth(1)).toHaveAttribute('data-conflict', 'false');
    await expect(dialog, 'el diálogo es de la pestaña activa').toBeHidden();

    await tabs.nth(0).click();
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: /Recargar desde disco/ }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs.nth(0)).toHaveAttribute('data-conflict', 'false');
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'false');
    await expect.poll(() => itemCount(page)).toBe(a0);

    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'false');
    await closeTabDiscarding(page, tabs.nth(1));
    await expect(tabs).toHaveCount(1);
  });
});

test.describe('pestañas · reordenar y menú contextual', () => {
  const ctx = useApp();

  async function names(page: Page): Promise<string[]> {
    const all = await tabsOf(page).allInnerTexts();
    return all.map((text) => text.replace(/\s*\*\s*$/, '').trim());
  }

  async function twoTabs(): Promise<void> {
    await resetWorkspace(ctx());
    await openViaToolbar(ctx(), ctx().secondFile);
    await expect(tabsOf(ctx().page)).toHaveCount(2);
    await expect(ctx().page.getByRole('menu')).toHaveCount(0);
  }

  test('arrastrar una pestaña la reordena sin cambiar la activa ni ensuciar nada', async () => {
    const { page } = ctx();
    const tabs = tabsOf(page);
    await twoTabs();
    expect(await names(page)).toEqual(['PalletOutput.rdlc', 'Segundo.rdlc']);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    const box = (await tabs.nth(1).boundingBox())!;
    await tabs
      .nth(0)
      .dragTo(tabs.nth(1), { targetPosition: { x: box.width - 4, y: box.height / 2 } });

    await expect.poll(() => names(page)).toEqual(['Segundo.rdlc', 'PalletOutput.rdlc']);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'false');
    await expect(tabs.nth(1)).toHaveAttribute('data-dirty', 'false');
  });

  test('Ctrl+Shift+AvPág / RePág mueven la pestaña activa; Alt+← mueve la enfocada', async () => {
    const { page } = ctx();
    const tabs = tabsOf(page);
    await twoTabs();
    await page.keyboard.press('Control+Shift+PageUp');
    await expect.poll(() => names(page)).toEqual(['Segundo.rdlc', 'PalletOutput.rdlc']);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+Shift+PageDown');
    await expect.poll(() => names(page)).toEqual(['PalletOutput.rdlc', 'Segundo.rdlc']);
    await page.keyboard.press('Control+Shift+PageDown');
    expect(await names(page)).toEqual(['PalletOutput.rdlc', 'Segundo.rdlc']);

    await tabs.nth(1).focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect.poll(() => names(page)).toEqual(['Segundo.rdlc', 'PalletOutput.rdlc']);
  });

  test('menú contextual: Cerrar otras y Cerrar a la derecha', async () => {
    const { page } = ctx();
    const tabs = tabsOf(page);
    await twoTabs();

    await tabs.nth(1).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Cerrar a la derecha' })).toBeDisabled();
    await page.keyboard.press('Escape');

    await tabs.nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Cerrar a la derecha' }).click();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toContainText('PalletOutput.rdlc');

    await tabs.nth(0).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Cerrar otras' })).toBeDisabled();
    await page.keyboard.press('Escape');

    await openViaToolbar(ctx(), ctx().secondFile);
    await expect(tabs).toHaveCount(2);
    await tabs.nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Cerrar otras' }).click();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toContainText('Segundo.rdlc');
  });

  test('Cerrar las que no tienen cambios deja las sucias; Cerrar todas con sucias pregunta y Cancelar no cierra nada', async () => {
    const { page } = ctx();
    const tabs = tabsOf(page);
    await twoTabs();

    await tabs.nth(0).click();
    await insertTextbox(page);
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');

    await tabs.nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Cerrar las que no tienen cambios' }).click();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toContainText('PalletOutput.rdlc');
    await expect(tabs.nth(0)).toHaveAttribute('data-dirty', 'true');

    await openViaToolbar(ctx(), ctx().secondFile);
    await expect(tabs).toHaveCount(2);
    const dialog = page.getByTestId('save-all-dialog');
    await tabs.nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Cerrar todas' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Vas a cerrar pestañas');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs).toHaveCount(2);

    await tabs.nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Cerrar todas' }).click();
    await dialog.getByRole('button', { name: 'Descartar todas' }).click();
    await expect(tabs).toHaveCount(0);
  });
});
