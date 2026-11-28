import { appEnv } from './launch.js';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Dos formas de perder trabajo: un guardado repetido que pisa un cambio externo,
 * y el editor de texto que pierde una expresión al insertar una línea encima.
 */

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const corpus = join(here, '..', '..', '..', 'fixtures', 'corpus');

interface Run {
  value: string;
  label?: string;
  style?: Record<string, unknown>;
}

interface Textbox {
  id: string;
  paragraphs: { runs: Run[] }[];
}

let app: ElectronApplication;
let page: Page;
let file: string;

async function launch(fixture: string): Promise<void> {
  const workspace = join(
    tmpdir(),
    `rdlc-e2e-loss-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(workspace, { recursive: true });
  file = join(workspace, fixture);
  copyFileSync(join(corpus, fixture), file);
  app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
}

test.afterEach(async () => {
  // El cierre pide confirmación si quedan cambios: se descartan.
  const closing = app.close().catch(() => undefined);
  await page
    .getByTestId('unsaved-changes-dialog')
    .getByRole('button', { name: 'Salir sin guardar' })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await closing;
});

/** Todos los textbox de la proyección viva. */
async function textboxes(): Promise<Textbox[]> {
  return page.evaluate(() => {
    const found: unknown[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') {
        if ((value as { kind?: string }).kind === 'textbox') found.push(value);
        Object.values(value).forEach(walk);
      }
    };
    walk((window as never as Record<string, unknown>)['__rdlcProjection']);
    return found as never;
  });
}

async function textbox(id: string): Promise<Textbox> {
  return (await textboxes()).find((candidate) => candidate.id === id)!;
}

test('repetir Guardar no pisa un cambio externo; «Guardar y sobrescribir» sí', async () => {
  await launch('PalletOutput.rdlc');
  await page.getByRole('button', { name: 'Insertar textbox' }).click();
  await expect.poll(() => page.title()).toContain('*');

  const external = readFileSync(file, 'utf8').replace(
    '<Value>(</Value>',
    '<Value>[EXTERNO]</Value>',
  );
  writeFileSync(file, external, 'utf8');
  const dialog = page.getByTestId('conflict-dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Ahora no' }).click();
  await expect(dialog).toBeHidden();

  // Dos Ctrl+S seguidos: el pie avisa del rechazo y el disco no se toca.
  const rejected = page.getByText('El fichero cambió en disco', { exact: false }).first();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.keyboard.press('Control+s');
    await expect(rejected).toBeVisible();
    await page.waitForTimeout(750);
    expect(readFileSync(file, 'utf8')).toBe(external);
  }

  await page.getByRole('button', { name: 'Resolver…' }).click();
  await dialog.getByRole('button', { name: 'Guardar y sobrescribir el fichero' }).click();

  await expect(dialog).toBeHidden();
  await expect.poll(() => readFileSync(file, 'utf8')).not.toContain('[EXTERNO]');
  await expect.poll(() => page.title()).not.toContain('*');
});

test('añadir una línea encima de una expresión conserva la expresión y su formato', async () => {
  await launch('SalesInvoiceESP.rdlc');
  const target = (await textboxes()).find(
    (candidate) =>
      candidate.paragraphs.length === 1 &&
      candidate.paragraphs[0]!.runs.some((run) => run.value.startsWith('=') && run.label),
  )!;
  expect(target, 'la fixture tiene una expresión con etiqueta').toBeTruthy();
  const before = target.paragraphs[0]!.runs;

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Buscar elemento, variable o acción…').fill(target.id);
  await page.locator(`[role="option"][data-value="${target.id}"]`).click();
  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();

  const area = page.getByLabel('Texto del textbox');
  await area.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Home');
  await area.pressSequentially('Nueva');
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect.poll(async () => (await textbox(target.id)).paragraphs.length).toBe(2);
  const [added, moved] = (await textbox(target.id)).paragraphs;
  expect(added!.runs.map((run) => run.value)).toEqual(['Nueva']);
  expect(moved!.runs).toEqual(before);
});
