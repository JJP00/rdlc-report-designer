import { appEnv } from './launch.js';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const mainEntry = join(here, '..', 'out', 'main', 'main.js');
const corpus = join(here, '..', '..', '..', 'fixtures', 'corpus');
const FIXTURE = 'SalesInvoiceESP.rdlc';

const CUSTOM_FORMAT = '#,##0.00;(#,##0.00);""';

interface Ctx {
  app: ElectronApplication;
  page: Page;
  file: string;
  original: Buffer;
}

async function launch(): Promise<Ctx> {
  const workspace = join(
    tmpdir(),
    `rdlc-e2e-format-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, FIXTURE);
  copyFileSync(join(corpus, FIXTURE), file);
  const original = readFileSync(file);
  const app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
  return { app, page, file, original };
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

async function statusText(page: Page): Promise<string> {
  return (await page.locator('footer').first().innerText()).replace(/\s+/g, ' ');
}

async function selectedId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcSelection'] as { id?: string } | null)
        ?.id ?? null,
  );
}

function escapeCssValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function paletteElementOption(page: Page, id: string) {
  return page.locator(`[role="option"][data-value="${escapeCssValue(id)}"]`);
}

async function selectItemViaPalette(page: Page, id: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Buscar elemento, variable o acción…').fill(id);
  await page.waitForTimeout(250);
  await paletteElementOption(page, id).click();
  await expect.poll(() => selectedId(page)).toBe(id);
}

async function save(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+s');
  await expect
    .poll(() => statusText(page), { message: 'el guardado debe confirmarse' })
    .toContain('Guardado');
}

async function undo(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
}

interface FormatCandidate {
  id: string;
  format: string;
}

async function findTextboxWithFormat(page: Page): Promise<FormatCandidate | null> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
    let found: { id: string; format: string } | null = null;

    const runLevelFormat = (node: Record<string, unknown>): string | null => {
      const itemStyle = node['style'] as { format?: string } | undefined;
      if (itemStyle?.format !== undefined) return null;

      const paragraphs =
        (node['paragraphs'] as
          | { runs?: { style?: { format?: string } }[]; style?: { format?: string } }[]
          | undefined) ?? [];
      const formats: (string | undefined)[] = [];
      for (const paragraph of paragraphs) {
        if (paragraph.style?.format !== undefined) return null;
        for (const run of paragraph.runs ?? []) formats.push(run.style?.format);
      }
      if (formats.length === 0 || formats.some((format) => format === undefined)) return null;
      const [first] = formats;
      return first !== undefined && formats.every((format) => format === first) ? first : null;
    };

    const walk = (value: unknown): void => {
      if (found || value === null || typeof value !== 'object') return;
      if (Array.isArray(value)) {
        for (const entry of value) walk(entry);
        return;
      }
      const node = value as Record<string, unknown>;
      if (node['kind'] === 'textbox' && typeof node['id'] === 'string') {
        const format = runLevelFormat(node);
        if (format !== null) {
          found = { id: node['id'], format };
          return;
        }
      }
      for (const entry of Object.values(node)) walk(entry);
    };

    walk(projection);
    return found;
  });
}

async function commonFormat(page: Page, id: string): Promise<string | 'mixed' | null> {
  return page.evaluate((itemId) => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
    interface ItemLike {
      id?: string;
      kind?: string;
      style?: { format?: string };
      paragraphs?: { runs: { style?: { format?: string } }[]; style?: { format?: string } }[];
    }
    let found: ItemLike | null = null;

    const walk = (value: unknown): void => {
      if (found || value === null || typeof value !== 'object') return;
      if (Array.isArray(value)) {
        for (const entry of value) walk(entry);
        return;
      }
      const node = value as Record<string, unknown>;
      if (node['id'] === itemId && node['kind'] === 'textbox') {
        found = node as ItemLike;
        return;
      }
      for (const entry of Object.values(node)) walk(entry);
    };

    walk(projection);
    if (!found) return null;

    const item = found as ItemLike;
    const formats: (string | undefined)[] = [];
    for (const paragraph of item.paragraphs ?? []) {
      for (const run of paragraph.runs) {
        formats.push(run.style?.format ?? paragraph.style?.format ?? item.style?.format);
      }
    }
    if (formats.length === 0) return null;
    const [first] = formats;
    return formats.every((format) => format === first) ? (first ?? null) : 'mixed';
  }, id);
}

function textboxXml(xml: string, id: string): string {
  const start = xml.indexOf(`Name="${id}"`);
  expect(start, `el textbox ${id} debe estar en el XML guardado`).toBeGreaterThanOrEqual(0);
  const end = xml.indexOf('</Textbox>', start);
  return end === -1 ? xml.slice(start) : xml.slice(start, end);
}

function runBlocks(textbox: string): string[] {
  return [...textbox.matchAll(/<TextRun>[\s\S]*?<\/TextRun>/g)].map((match) => match[0]);
}

function formatSelect(page: Page) {
  return page.getByLabel('Formato del textbox', { exact: true });
}

function formatLiteral(page: Page) {
  return page.locator('[data-rdlc-format-literal] .monaco-editor');
}

function formatExpression(page: Page) {
  return page.locator('[data-rdlc-format-expression] .monaco-editor');
}

async function monacoText(editor: Locator): Promise<string> {
  return (await editor.locator('.view-lines').innerText()).replace(/\s+/g, '');
}

test.describe('Formato (`<Format>`, 0003)', () => {
  const ctx = useApp();

  test('muestra la expresión del run, la cambia y el undo la deja byte a byte', async () => {
    const { page, file, original } = ctx();

    const candidate = await findTextboxWithFormat(page);
    expect(candidate, 'la fixture debe traer un textbox con <Format> en sus runs').not.toBeNull();
    expect(candidate!.format.startsWith('='), 'el <Format> de la fixture es una expresión').toBe(
      true,
    );

    await selectItemViaPalette(page, candidate!.id);
    await expect(formatSelect(page)).toHaveValue('expression');
    const editor = formatExpression(page);
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => (await editor.locator('.view-lines').innerText()).replace(/\s+/g, ' '), {
        message: 'Monaco muestra la expresión del run',
      })
      .toContain(candidate!.format.slice(0, 10));

    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(CUSTOM_FORMAT);
    await page.keyboard.press('Enter');
    await expect(formatSelect(page)).toHaveValue('custom');
    await expect.poll(() => monacoText(formatLiteral(page))).toBe(CUSTOM_FORMAT);
    await expect
      .poll(() => commonFormat(page, candidate!.id), {
        message: 'la proyección debe reflejar el formato nuevo',
      })
      .toBe(CUSTOM_FORMAT);

    await save(page);
    const written = readFileSync(file, 'utf8');
    const blocks = runBlocks(textboxXml(written, candidate!.id));
    expect(
      blocks.some((block) => block.includes(`<Format>${CUSTOM_FORMAT}</Format>`)),
      'el XML debe llevar el formato nuevo en el run',
    ).toBe(true);
    expect(
      blocks.every((block) => !block.includes(candidate!.format)),
      'ningún run debe conservar el formato anterior',
    ).toBe(true);

    await undo(page);
    await expect
      .poll(() => commonFormat(page, candidate!.id), {
        message: 'el undo debe devolver el formato original',
      })
      .toBe(candidate!.format);
    await expect(formatExpression(page)).toBeVisible({ timeout: 15_000 });
    await save(page);
    expect(
      readFileSync(file).equals(original),
      'el round-trip tras deshacer debe ser byte a byte',
    ).toBe(true);
  });

  test('«General» quita el <Format> (`null`) y el undo lo restaura', async () => {
    const { page, file, original } = ctx();

    const candidate = await findTextboxWithFormat(page);
    expect(candidate, 'la fixture debe traer un textbox con <Format> en sus runs').not.toBeNull();
    expect(candidate!.format.startsWith('='), 'el <Format> de la fixture es una expresión').toBe(
      true,
    );

    await selectItemViaPalette(page, candidate!.id);
    await expect(formatSelect(page)).toHaveValue('expression');
    const editor = formatExpression(page);
    await expect(editor).toBeVisible({ timeout: 15_000 });

    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    await expect(formatSelect(page)).toHaveValue('general');
    await expect.poll(() => monacoText(formatLiteral(page))).toBe('');
    await expect
      .poll(() => commonFormat(page, candidate!.id), {
        message: 'General debe dejar el textbox sin formato',
      })
      .toBe(null);

    await save(page);
    const blocks = runBlocks(textboxXml(readFileSync(file, 'utf8'), candidate!.id));
    expect(
      blocks.every((block) => !block.includes('<Format>')),
      'ningún run debe conservar el <Format>',
    ).toBe(true);

    await undo(page);
    await expect
      .poll(() => commonFormat(page, candidate!.id), {
        message: 'el undo debe devolver el <Format> original',
      })
      .toBe(candidate!.format);
    await expect(formatExpression(page)).toBeVisible({ timeout: 15_000 });
    await save(page);
    expect(
      readFileSync(file).equals(original),
      'el round-trip tras deshacer debe ser byte a byte',
    ).toBe(true);
  });
});
