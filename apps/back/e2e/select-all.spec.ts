import { appEnv } from './launch.js';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Ctrl+A es de los campos donde se escribe: fuera de ellos no debe seleccionar
 * (resaltar) los textos de la aplicación, como haría una página web.
 */

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const corpus = join(here, '..', '..', '..', 'fixtures', 'corpus');

const selectedText = (page: Page): Promise<string> =>
  page.evaluate(() => window.getSelection()?.toString() ?? '');

test('Ctrl+A no selecciona la interfaz, pero sí el texto de un campo', async () => {
  const workspace = join(
    tmpdir(),
    `rdlc-e2e-all-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, 'PalletOutput.rdlc');
  copyFileSync(join(corpus, 'PalletOutput.rdlc'), file);
  const app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() =>
      Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
    );

    await test.step('sin nada enfocado', async () => {
      await page.keyboard.press('Control+a');
      expect(await selectedText(page)).toBe('');
    });

    await test.step('con el foco en un botón', async () => {
      await page.getByRole('button', { name: 'Insertar textbox' }).focus();
      await page.keyboard.press('Control+a');
      expect(await selectedText(page)).toBe('');
    });

    await test.step('con el foco en un botón de un diálogo', async () => {
      await page.getByRole('button', { name: 'Insertar textbox' }).click();
      await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).focus();
      await page.keyboard.press('Control+a');
      expect(await selectedText(page)).toBe('');
    });

    await test.step('en el campo de texto selecciona su contenido', async () => {
      const area = page.getByLabel('Texto del textbox');
      await area.fill('uno\ndos');
      await page.keyboard.press('Control+a');
      expect(
        await area.evaluate((node: HTMLTextAreaElement) => [
          node.selectionStart,
          node.selectionEnd,
        ]),
      ).toEqual([0, 'uno\ndos'.length]);
    });
  } finally {
    const closing = app.close().catch(() => undefined);
    await app
      .windows()[0]
      ?.getByTestId('unsaved-changes-dialog')
      .getByRole('button', { name: 'Salir sin guardar' })
      .click({ timeout: 5000 })
      .catch(() => undefined);
    await closing;
  }
});
