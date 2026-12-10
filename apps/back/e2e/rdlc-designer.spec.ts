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
const fixture = join(here, '..', '..', '..', 'fixtures', 'corpus', 'SalesCreditMemoESP.rdlc');

let app: ElectronApplication;
let page: Page;
let reportPath = '';
let initialFingerprint = '';

test.beforeAll(async () => {
  const workspace = join(tmpdir(), `rdlc-e2e-${Date.now()}`);
  mkdirSync(workspace, { recursive: true });
  const file = join(workspace, 'SalesCreditMemoESP.rdlc');
  copyFileSync(fixture, file);
  reportPath = file;

  app = await electron.launch({
    args: [mainEntry, file, `--user-data-dir=${join(workspace, 'user-data')}`],
    env: appEnv(),
  });
  page = await app.firstWindow();
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcStage']),
  );
  await page.waitForFunction(() =>
    Boolean((window as never as Record<string, unknown>)['__rdlcProjection']),
  );
  initialFingerprint = await projectionFingerprint();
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
  const proj = await projection();
  return proj.version;
}

async function projectionFingerprint(): Promise<string> {
  return page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as
      Record<string, unknown> | null | undefined;
    if (!projection) return '';
    const copy = { ...projection };
    delete copy.version;
    return JSON.stringify(copy);
  });
}

async function resetDocument(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Escape');

  for (let round = 0; round < 3; round += 1) {
    let stalls = 0;
    let undone = false;
    for (let index = 0; index < 40 && stalls < 4; index += 1) {
      if ((await projectionFingerprint()) === initialFingerprint) break;
      const before = await projectionVersion();
      await page.keyboard.press('Control+z');
      const changed = await page
        .waitForFunction(
          (version) => {
            const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
              version?: number;
            } | null;
            return Boolean(projection) && projection?.version !== version;
          },
          before,
          { timeout: 1000 },
        )
        .then(() => true)
        .catch(() => false);
      stalls = changed ? 0 : stalls + 1;
      undone = undone || changed;
    }

    const version = await projectionVersion();
    await page.waitForTimeout(undone ? 450 : 100);
    if (
      (await projectionVersion()) === version &&
      (await projectionFingerprint()) === initialFingerprint
    ) {
      return;
    }
  }

  const status = await page
    .locator('footer')
    .first()
    .textContent()
    .catch(() => null);
  throw new Error(
    `resetDocument no convergió al estado inicial (v${await projectionVersion()}): ${
      status ?? 'sin estado'
    }`,
  );
}

test.afterEach(async () => {
  await resetDocument();
});

interface RegionLike {
  items: ItemLike[];
  width?: { value: number; unit: string };
  height?: { value: number; unit: string };
  printOnFirstPage?: boolean;
  printOnLastPage?: boolean;
}

interface Projection {
  reportName: string;
  version: number;
  page: {
    width: { value: number; unit: string };
    height: { value: number; unit: string };
    margins: {
      top: { value: number; unit: string };
      bottom: { value: number; unit: string };
      left: { value: number; unit: string };
      right: { value: number; unit: string };
    };
    header: RegionLike;
    body: RegionLike;
    footer: RegionLike;
  };
}

interface CellLike {
  colSpan?: number;
  rowSpan?: number;
  content?: ItemLike;
}

interface ItemLike {
  id: string;
  kind: string;
  top?: { value: number; unit: string };
  left?: { value: number; unit: string };
  width?: { value: number; unit: string };
  height?: { value: number; unit: string };
  hidden?: boolean | string;
  style?: {
    backgroundColor?: string;
    border?: Record<string, { style?: string; color?: string }>;
    padding?: Record<string, { value: number; unit: string }>;
  };
  paragraphs?: { runs: { value: string; label?: string }[] }[];
  canGrow?: boolean;
  keepTogether?: boolean;
  zIndex?: number;
  pageBreak?: string;
  rowHierarchy?: MemberLike[];
  columnHierarchy?: MemberLike[];
  body?: {
    columns: { value: number; unit: string }[];
    rows: { height: { value: number; unit: string }; cells: (CellLike | null)[] }[];
  };
  headers?: {
    columns: { size: { value: number; unit: string }; cells: (ItemLike | null)[] }[];
    rows: { size: { value: number; unit: string }; cells: (ItemLike | null)[] }[];
  };
  filters?: { expression: string; operator: string; values: string[] }[];
  children?: ItemLike[];
}

interface MemberLike {
  path: number[];
  expression?: string;
  hidden?: boolean | string;
  sortExpressions?: { value: string; direction?: string }[];
  pageBreaks?: string[];
  children: MemberLike[];
}

async function projection(): Promise<Projection> {
  return page.evaluate(
    () => (window as never as Record<string, unknown>)['__rdlcProjection'] as Projection,
  );
}

function findItem(items: ItemLike[], id: string): ItemLike | undefined {
  for (const item of items) {
    const found = findItemDeep(item, id);
    if (found) return found;
  }
  return undefined;
}

function findItemDeep(item: ItemLike, id: string): ItemLike | undefined {
  if (item.id === id) return item;
  for (const child of item.children ?? []) {
    const found = findItemDeep(child, id);
    if (found) return found;
  }
  for (const row of item.body?.rows ?? []) {
    for (const cell of row.cells ?? []) {
      if (!cell?.content) continue;
      const found = findItemDeep(cell.content, id);
      if (found) return found;
    }
  }
  return undefined;
}

async function tablixColumns(id: string): Promise<number[]> {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, id);
  const columns = tablix?.body?.columns ?? [];
  return columns.map((column) => column.value);
}

async function tablixBorderPoint(id: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((tablixId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
      container(): HTMLElement;
      scaleX(): number;
    };
    const borders = stage.find(
      (node) => node.className === 'Rect' && typeof node.getAttr('hitFunc') === 'function',
    );
    const border = borders.find((candidate) => candidate.getParent().id() === tablixId);
    if (!border) return null;
    const container = stage.container().getBoundingClientRect();
    const point = border.getAbsoluteTransform().point({ x: border.width() / 2, y: 0 });
    return { x: container.left + point.x, y: container.top + point.y + stage.scaleX() / 2 };
  }, id);
}

async function clearSelection(): Promise<void> {
  const point = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      container(): HTMLElement;
      scaleX(): number;
      x(): number;
      y(): number;
    };
    const container = stage.container().getBoundingClientRect();
    const zoom = stage.scaleX();
    return {
      x: container.left + stage.x() + 4 * zoom,
      y: container.top + stage.y() + 4 * zoom,
    };
  });
  await page.mouse.click(point.x, point.y);
  await page
    .waitForFunction(
      () =>
        !((window as never as Record<string, unknown>)['__rdlcSelection'] as { id?: string } | null)
          ?.id,
      undefined,
      { timeout: 2000 },
    )
    .catch(() => undefined);
}

async function selectTablix(id: string): Promise<void> {
  await clearSelection();
  const point = await tablixBorderPoint(id);
  expect(point, `borde de ${id}`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await expect.poll(selectedId, { message: `${id} debe quedar seleccionada` }).toBe(id);
}

async function nodeCenter(
  id: string,
  fx = 0.5,
  fy = 0.5,
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ nodeId, fx, fy }) => {
      const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
        findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
        container(): HTMLElement;
        scaleX(): number;
        x(): number;
        y(): number;
      };
      const node = stage.findOne((candidate) => candidate.id() === nodeId);
      if (!node) return null;
      const box = node.getClientRect({ relativeTo: stage as unknown as never });
      const container = stage.container().getBoundingClientRect();
      const zoom = stage.scaleX();
      return {
        x: container.left + stage.x() + (box.x + box.width * fx) * zoom,
        y: container.top + stage.y() + (box.y + box.height * fy) * zoom,
      };
    },
    { nodeId: id, fx, fy },
  );
}

async function namedNodeCenter(name: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((nodeName) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
      container(): HTMLElement;
    };
    const node = stage.find((candidate) => candidate.name() === nodeName)[0];
    if (!node) return null;
    const container = stage.container().getBoundingClientRect();
    const point = node.getAbsoluteTransform().point({ x: node.width() / 2, y: node.height() / 2 });
    return { x: container.left + point.x, y: container.top + point.y };
  }, name);
}

interface KonvaLike {
  className?: string;
  id(): string;
  name(): string;
  width(): number;
  height(): number;
  x(): number;
  y(): number;
  opacity?(): number;
  points?(): number[];
  getAttr(name: string): unknown;
  getParent(): KonvaLike;
  getChildren(filter?: (node: KonvaLike) => boolean): KonvaLike[];
  find?(selector: (node: KonvaLike) => boolean): KonvaLike[];
  findOne?(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
  getAbsoluteTransform(): { point(point: { x: number; y: number }): { x: number; y: number } };
  getClientRect(options: { relativeTo: unknown }): {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

async function itemOpacityOnStage(id: string): Promise<number> {
  return page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = stage.findOne((candidate) => candidate.id() === nodeId);
    return node?.opacity?.() ?? -1;
  }, id);
}

async function itemBoxFill(id: string): Promise<string | null> {
  return page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = stage.findOne((candidate) => candidate.id() === nodeId);
    const box = node?.findOne?.((candidate) => candidate.name() === 'item-box');
    const fill = box?.getAttr('fill');
    return typeof fill === 'string' ? fill : null;
  }, id);
}

async function setBackgroundColor(value: string): Promise<void> {
  await page.locator('input[aria-label="Color de fondo"]').evaluate((el, color) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, color);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function memberAtPath(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<MemberLike | undefined> {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, tablixId);
  let level = axis === 'row' ? tablix?.rowHierarchy : tablix?.columnHierarchy;
  let member: MemberLike | undefined;
  for (const index of path) {
    member = level?.[index];
    if (!member) return undefined;
    level = member.children;
  }
  return member;
}

async function memberHidden(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<boolean | string | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.hidden;
}

async function tablixFilters(
  id: string,
): Promise<{ expression: string; operator: string; values: string[] }[] | undefined> {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, id);
  return tablix?.filters;
}

async function memberName(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<string | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.name;
}

async function memberExpression(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<string | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.expression;
}

async function memberChildCount(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<number | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.children.length;
}

async function memberSort(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<{ value: string; direction?: string }[] | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.sortExpressions;
}

async function memberPageBreaks(
  tablixId: string,
  axis: 'row' | 'column',
  path: number[],
): Promise<string[] | undefined> {
  return (await memberAtPath(tablixId, axis, path))?.pageBreaks;
}

async function itemLabel(id: string): Promise<string | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found.paragraphs?.[0]?.runs[0]?.label;
  }
  return undefined;
}

async function applyExpressionInDialog(title: string, expression: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: title })).toBeVisible();
  const editor = dialog.locator('.monaco-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.type(expression);
  await dialog.getByRole('button', { name: 'Aplicar' }).click();
  await expect(dialog).toBeHidden();
}

async function itemHidden(id: string): Promise<boolean | string | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found.hidden;
  }
  return undefined;
}

async function itemLocation(id: string): Promise<{ top: number; left: number } | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found?.top && found.left) return { top: found.top.value, left: found.left.value };
  }
  return undefined;
}

async function itemSize(id: string): Promise<{ width: number; height: number } | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found?.width && found.height) {
      return { width: toCm(found.width), height: toCm(found.height) };
    }
  }
  return undefined;
}

async function resizeHandle(): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcResizeHandle'] as {
        x: number;
        y: number;
      } | null) ?? null,
  );
}

async function itemPadding(
  id: string,
  side: 'top' | 'left' | 'bottom' | 'right',
): Promise<{ value: number; unit: string } | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found.style?.padding?.[side];
  }
  return undefined;
}

async function itemPageBreak(id: string): Promise<string | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found.pageBreak;
  }
  return undefined;
}

async function headerCellId(
  tablixId: string,
  axis: 'column' | 'row',
  band: number,
  cell = 0,
): Promise<string | undefined> {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, tablixId);
  const bands = axis === 'column' ? tablix?.headers?.columns : tablix?.headers?.rows;
  return bands?.[band]?.cells[cell]?.id;
}

function containsId(item: ItemLike | undefined, id: string): boolean {
  if (!item) return false;
  if (item.id === id) return true;
  return (item.children ?? []).some((child) => containsId(child, id));
}

async function itemBorderSide(
  id: string,
  side: 'top' | 'left' | 'bottom' | 'right',
): Promise<{ style?: string; color?: string } | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found.style?.border?.[side];
  }
  return undefined;
}

async function itemBorderStrokes(id: string): Promise<string[]> {
  return page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
    };
    const strokes: string[] = [];
    for (const node of stage.find((candidate) => candidate.name() === 'item-border')) {
      let current: KonvaLike | undefined = node.getParent();
      while (current) {
        if (current.id() === nodeId) {
          strokes.push(String(node.getAttr('stroke')));
          break;
        }
        current = current.getParent();
      }
    }
    return strokes;
  }, id);
}

async function regionHeight(region: 'header' | 'footer'): Promise<number | undefined> {
  const proj = await projection();
  return proj.page[region].height?.value;
}

async function regionFlag(
  region: 'header' | 'footer',
  flag: 'printOnFirstPage' | 'printOnLastPage',
): Promise<boolean | undefined> {
  const proj = await projection();
  return proj.page[region][flag];
}

async function itemOption(
  id: string,
  option: 'canGrow' | 'keepTogether',
): Promise<boolean | undefined> {
  const proj = await projection();
  for (const items of [proj.page.header.items, proj.page.body.items, proj.page.footer.items]) {
    const found = findItem(items, id);
    if (found) return found[option];
  }
  return undefined;
}

test('abre el informe y pinta el lienzo', async () => {
  await expect(page.locator('canvas').first()).toBeVisible();
  const proj = await projection();
  expect(proj.reportName).toContain('SalesCreditMemoESP');
  expect(proj.page.body.items.length).toBeGreaterThan(0);
  await expect(page.getByText(/\d+ elementos ·/)).toBeVisible();
});

test('inserta un Tablix nuevo desde la toolbar (2×3 con celdas) y el undo lo quita', async () => {
  const before = await projection();
  const idsBefore = new Set(before.page.body.items.map((item) => item.id));

  await page.getByRole('button', { name: 'Insertar tabla (Tablix)' }).click();

  await expect
    .poll(async () => (await projection()).page.body.items.length, { message: 'nace el Tablix' })
    .toBe(before.page.body.items.length + 1);

  const created = (await projection()).page.body.items.find((item) => !idsBefore.has(item.id));
  expect(created?.kind).toBe('tablix');
  expect(created?.body?.columns.map((column) => column.value)).toEqual([2.5, 2.5, 2.5]);
  expect(created?.body?.rows.map((row) => row.height.value)).toEqual([0.6, 0.6]);
  expect(created?.body?.rows[0]?.cells).toHaveLength(3);
  expect(created?.body?.rows[1]?.cells).toHaveLength(3);
  expect(created?.rowHierarchy).toHaveLength(2);
  expect(created?.columnHierarchy).toHaveLength(3);
  for (const row of created?.body?.rows ?? []) {
    for (const cell of row.cells) expect(cell?.content?.kind).toBe('textbox');
  }

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await projection()).page.body.items.length, { message: 'el undo lo quita' })
    .toBe(before.page.body.items.length);
});

test('ningún color del lienzo es una expresión RDL (no se pintan en negro)', async () => {
  const offenders = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
    };
    const found: { id: string; attr: string; value: string }[] = [];
    for (const node of stage.find(() => true)) {
      for (const attr of ['fill', 'stroke']) {
        const value = node.getAttr(attr);
        if (typeof value === 'string' && value.startsWith('=')) {
          found.push({ id: node.id() || node.name(), attr, value });
        }
      }
    }
    return found;
  });
  expect(offenders).toEqual([]);
});

test('selecciona la tabla por su borde y muestra los separadores de la rejilla', async () => {
  await selectTablix('LinesTable2');

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'la tabla debe quedar seleccionada' },
    )
    .toBe('LinesTable2');

  const headers = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
    };
    return {
      columns: stage.find((node) => node.name() === 'tablix-column-header').length,
      rows: stage.find((node) => node.name() === 'tablix-row-header').length,
    };
  });
  expect(headers.columns).toBe(await tablixColumnCount('LinesTable2'));
  expect(headers.rows).toBe(await tablixRowCount('LinesTable2'));
});

test('un click dentro de la tabla selecciona el elemento de dentro y Esc sube al contenedor', async () => {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, 'LinesTable2') as
    (ItemLike & { body: { rows: { cells: (CellLike | null)[] }[] } }) | undefined;
  const cellContent = tablix?.body.rows
    .flatMap((row) => row.cells ?? [])
    .map((cell) => cell?.content)
    .find((content): content is ItemLike => Boolean(content));
  expect(cellContent, 'la tabla debe tener contenido en las celdas').toBeTruthy();

  const point = await nodeCenter(cellContent!.id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'el click debe llegar al contenido de la celda, no a la tabla' },
    )
    .toBe(cellContent!.id);

  await page.keyboard.press('Escape');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'Esc debe subir el nivel de selección' },
    )
    .toBe('LinesTable2');
});

async function tablixRowCount(id: string): Promise<number> {
  const proj = await projection();
  return findItem(proj.page.body.items, id)?.body?.rows.length ?? 0;
}

async function tablixColumnCount(id: string): Promise<number> {
  const proj = await projection();
  return findItem(proj.page.body.items, id)?.body?.columns.length ?? 0;
}

async function itemZIndex(id: string): Promise<number> {
  const proj = await projection();
  return findItem(proj.page.body.items, id)?.zIndex ?? 0;
}

async function textAlignOf(id: string): Promise<{ item: string | null; paragraph: string | null }> {
  return page.evaluate((itemId) => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
    let found:
      | { paragraphs?: { style?: { textAlign?: string } }[]; style?: { textAlign?: string } }
      | undefined;
    const walk = (value: unknown): void => {
      if (found) return;
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      if (value && typeof value === 'object') {
        const node = value as Record<string, unknown>;
        if (node['id'] === itemId && node['kind'] === 'textbox') {
          found = node as never;
          return;
        }
        Object.values(node).forEach(walk);
      }
    };
    walk(projection);
    return {
      item: found?.style?.textAlign ?? null,
      paragraph: found?.paragraphs?.[0]?.style?.textAlign ?? null,
    };
  }, id);
}

function textboxXml(xml: string, id: string): string {
  const at = xml.indexOf(`<Textbox Name="${id}">`);
  if (at === -1) throw new Error(`No está '${id}' en el XML guardado`);
  const end = xml.indexOf('</Textbox>', at);
  return xml.slice(at, end === -1 ? at + 8000 : end);
}

async function selectedCell(): Promise<{
  id: string;
  row: number;
  col: number;
  endRow?: number;
  endCol?: number;
} | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcCell'] as {
        id: string;
        row: number;
        col: number;
      } | null) ?? null,
  );
}

async function selectedId(): Promise<string | null> {
  return page.evaluate(
    () =>
      ((window as never as Record<string, unknown>)['__rdlcSelection'] as { id?: string } | null)
        ?.id ?? null,
  );
}

async function selectionIds(): Promise<string[]> {
  return page.evaluate(
    () => ((window as never as Record<string, unknown>)['__rdlcSelectionIds'] as string[]) ?? [],
  );
}

async function selectItemViaPalette(id: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Buscar elemento, variable o acción…').fill(id);
  await page.waitForTimeout(250);
  await page.getByRole('option', { name: new RegExp(`^${id}\\b`) }).click();
  await expect.poll(selectedId).toBe(id);
  await expect(page.getByPlaceholder('Buscar elemento, variable o acción…')).toHaveCount(0);
  await waitCanvasScrollSettled();
}

async function waitCanvasScrollSettled(): Promise<void> {
  let previous = '';
  let stable = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const current = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const scroller = canvas?.closest('.overflow-auto');
      return scroller instanceof HTMLElement
        ? `${scroller.scrollLeft}:${scroller.scrollTop}`
        : 'none';
    });
    stable = current === previous ? stable + 1 : 0;
    if (stable >= 2) return;
    previous = current;
    await page.waitForTimeout(50);
  }
}

async function scrollNodeIntoView(id: string): Promise<void> {
  await page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
      container(): HTMLElement;
      scaleX(): number;
      x(): number;
      y(): number;
    };
    const node = stage.findOne((candidate) => candidate.id() === nodeId);
    const canvas = stage.container();
    const scroller = canvas.closest('.overflow-auto');
    if (!node || !(scroller instanceof HTMLElement)) return;
    const box = node.getClientRect({ relativeTo: stage as unknown as never });
    const zoom = stage.scaleX();
    const container = canvas.getBoundingClientRect();
    const centerY = container.top + stage.y() + (box.y + box.height / 2) * zoom;
    const deltaY = centerY - (scroller.getBoundingClientRect().top + scroller.clientHeight / 2);
    scroller.scrollLeft = 0;
    scroller.scrollTop = Math.max(
      0,
      Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop + deltaY),
    );
  }, id);
  await waitCanvasScrollSettled();
}

async function pointInCanvasViewport(point: { x: number; y: number }): Promise<boolean> {
  return page.evaluate(({ x, y }) => {
    const scroller = document.querySelector('canvas')?.closest('.overflow-auto');
    if (!(scroller instanceof HTMLElement)) return true;
    const rect = scroller.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }, point);
}

async function waitNodeSettled(id: string): Promise<{ x: number; y: number }> {
  let previous = '';
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const point = await nodeCenter(id);
    const current = JSON.stringify(point);
    if (point && current === previous) return point;
    previous = current;
    await page.waitForTimeout(50);
  }
  throw new Error(`el nodo ${id} no se asienta`);
}

async function monacoText(editor: Locator): Promise<string> {
  return (await editor.locator('.view-lines').innerText()).replace(/\u00a0/g, ' ').trim();
}

async function suggestWidgetInfo(): Promise<{
  onTop: boolean;
  width: number;
  height: number;
  rows: string[];
} | null> {
  return page.evaluate(() => {
    const widget = document.querySelector('.suggest-widget');
    if (!widget) return null;
    const rect = widget.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      onTop: hit?.closest('.suggest-widget') !== null,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      rows: [...widget.querySelectorAll('.monaco-list-row')].map(
        (row) => row.textContent?.trim() ?? '',
      ),
    };
  });
}

function toCm(length: { value: number; unit: string }): number {
  if (length.unit === 'mm') return length.value / 10;
  if (length.unit === 'in') return length.value * 2.54;
  if (length.unit === 'pt') return (length.value * 2.54) / 72;
  return length.value;
}

async function itemPosition(id: string): Promise<{ top: number; left: number } | null> {
  const proj = await projection();
  const item = findItem(proj.page.body.items, id);
  if (!item?.top || !item?.left) return null;
  return { top: toCm(item.top), left: toCm(item.left) };
}

async function nodePosition(id: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = stage.findOne((candidate) => candidate.id() === nodeId);
    return node ? { x: node.x(), y: node.y() } : null;
  }, id);
}

function firstCellContent(proj: Projection, tablixId: string): ItemLike | undefined {
  const tablix = findItem(proj.page.body.items, tablixId);
  return tablix?.body?.rows
    .flatMap((row) => row.cells ?? [])
    .map((cell) => cell?.content)
    .find((content): content is ItemLike => Boolean(content));
}

function cellAt(tablix: ItemLike | undefined, row: number, col: number): CellLike | undefined {
  const cells = tablix?.body?.rows[row]?.cells ?? [];
  let current = 0;
  for (const cell of cells) {
    if (current === col) return cell ?? undefined;
    current += cell?.colSpan ?? 1;
  }
  return undefined;
}

async function cellContentAt(
  tablixId: string,
  row: number,
  col: number,
): Promise<ItemLike | undefined> {
  const proj = await projection();
  return cellAt(findItem(proj.page.body.items, tablixId), row, col)?.content;
}

async function cellSpans(
  tablixId: string,
  row: number,
  col: number,
): Promise<{ colSpan: number; rowSpan: number }> {
  const proj = await projection();
  const cell = cellAt(findItem(proj.page.body.items, tablixId), row, col);
  return { colSpan: cell?.colSpan ?? 1, rowSpan: cell?.rowSpan ?? 1 };
}

async function headerPoint(
  kind: 'column' | 'row',
  index: number,
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ kind, index }) => {
      const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
        find(selector: (node: KonvaLike) => boolean): KonvaLike[];
        container(): HTMLElement;
      };
      const name = kind === 'column' ? 'tablix-column-header' : 'tablix-row-header';
      const node = stage.find((candidate) => candidate.name() === name)[index];
      if (!node) return null;
      const container = stage.container().getBoundingClientRect();
      const point = node
        .getAbsoluteTransform()
        .point({ x: node.width() / 2, y: node.height() / 2 });
      return { x: container.left + point.x, y: container.top + point.y };
    },
    { kind, index },
  );
}

async function columnHeaderEdgePoint(index: number): Promise<{ x: number; y: number } | null> {
  return page.evaluate((index) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
      container(): HTMLElement;
    };
    const node = stage.find((candidate) => candidate.name() === 'tablix-column-header')[index];
    if (!node) return null;
    const container = stage.container().getBoundingClientRect();
    const point = node.getAbsoluteTransform().point({ x: node.width(), y: node.height() / 2 });
    return { x: container.left + point.x, y: container.top + point.y };
  }, index);
}

test('la estructura del Tablix cablea celdas, filas, columnas y visibilidad (con undo)', async () => {
  await selectTablix('Tablix3');

  await expect(page.getByRole('region', { name: 'Estructura del Tablix' })).toBeVisible();
  await expect(page.getByText('2 filas × 6 columnas')).toBeVisible();

  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'Tablix3', row: 0, col: 0 });

  const rowsBefore = await tablixRowCount('Tablix3');
  await page.getByRole('button', { name: 'Añadir fila al final' }).click();
  await expect.poll(() => tablixRowCount('Tablix3')).toBe(rowsBefore + 1);
  await expect(page.getByText(/3 filas × 6 columnas/)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixRowCount('Tablix3')).toBe(rowsBefore);

  await page.getByRole('button', { name: 'Eliminar fila 2' }).click();
  await expect.poll(() => tablixRowCount('Tablix3')).toBe(rowsBefore - 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixRowCount('Tablix3')).toBe(rowsBefore);

  const columnsBefore = await tablixColumnCount('Tablix3');
  await page.getByRole('button', { name: 'Eliminar columna 1' }).click();
  await expect.poll(() => tablixColumnCount('Tablix3')).toBe(columnsBefore - 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixColumnCount('Tablix3')).toBe(columnsBefore);

  await page.getByRole('button', { name: 'Ocultar fila 1' }).click();
  await expect.poll(() => memberHidden('Tablix3', 'row', [0])).toBe(true);
  await expect(page.getByRole('button', { name: 'Mostrar fila 1' })).toBeVisible();

  await page.getByRole('button', { name: 'Expresión de visibilidad de la columna 1' }).click();
  await applyExpressionInDialog('Visibilidad de la columna 1', '=Fields!BTCJobNo.Value <> ""');
  await expect
    .poll(() => memberHidden('Tablix3', 'column', [0]))
    .toBe('=Fields!BTCJobNo.Value <> ""');

  await page.getByRole('button', { name: 'Mostrar fila 1' }).click();
  await expect.poll(() => memberHidden('Tablix3', 'row', [0])).toBeUndefined();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberHidden('Tablix3', 'row', [0])).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberHidden('Tablix3', 'column', [0])).toBeUndefined();
});

test('al añadir una fila, las celdas nuevas nacen con un textbox seleccionable', async () => {
  await selectTablix('Tablix2');
  await expect.poll(selectedId).toBe('Tablix2');

  const rowsBefore = await tablixRowCount('Tablix2');
  await page.getByRole('button', { name: 'Añadir fila al final' }).click();
  await expect.poll(() => tablixRowCount('Tablix2')).toBe(rowsBefore + 1);

  const added = findItem((await projection()).page.body.items, 'Tablix2')?.body?.rows[rowsBefore];
  const ids = (added?.cells ?? []).map((cell) => cell?.content?.id);
  expect(ids).toHaveLength(1);
  expect(ids[0]).toMatch(/^Textbox\d+$/);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await scrollNodeIntoView(ids[0]!);
    let center: { x: number; y: number };
    try {
      center = await waitNodeSettled(ids[0]!);
    } catch {
      await page.waitForTimeout(150);
      continue;
    }
    if (await pointInCanvasViewport(center)) {
      await page.mouse.click(center.x, center.y);
    }
    if ((await selectedId()) === ids[0]) break;
    await page.waitForTimeout(150);
  }
  await expect.poll(selectedId).toBe(ids[0]);

  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixRowCount('Tablix2')).toBe(rowsBefore);
});

test('el menú contextual de una celda inserta filas y columnas', async () => {
  const c00 = await cellContentAt('LinesTable2', 0, 0);
  const c01 = await cellContentAt('LinesTable2', 0, 1);
  const c11 = await cellContentAt('LinesTable2', 1, 1);
  expect(c00).toBeTruthy();
  expect(c01).toBeTruthy();
  expect(c11).toBeTruthy();

  await selectTablix('LinesTable2');
  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const p01 = await nodeCenter(c01!.id);
  await page.keyboard.down('Shift');
  await page.mouse.click(p01!.x, p01!.y);
  await page.keyboard.up('Shift');
  await expect
    .poll(selectedCell)
    .toEqual({ id: 'LinesTable2', row: 0, col: 0, endRow: 0, endCol: 1 });
  const panel = page.getByTestId('multi-selection-panel');
  await expect(panel).toContainText('2 celdas');
  await panel.getByLabel('Borde superior: estilo').selectOption('Dashed');
  await expect.poll(async () => (await itemBorderSide(c00!.id, 'top'))?.style).toBe('Dashed');
  await expect.poll(async () => (await itemBorderSide(c01!.id, 'top'))?.style).toBe('Dashed');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await itemBorderSide(c00!.id, 'top'))?.style).not.toBe('Dashed');
  await expect.poll(async () => (await itemBorderSide(c01!.id, 'top'))?.style).not.toBe('Dashed');

  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  const p11 = await nodeCenter(c11!.id);
  await page.keyboard.down('Shift');
  await page.mouse.click(p11!.x, p11!.y);
  await page.keyboard.up('Shift');
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    endRow: 1,
    endCol: 1,
  });
  const p00 = await nodeCenter(c00!.id);
  await page.mouse.click(p00!.x, p00!.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Combinar celdas' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Eliminar filas 1–2' })).toHaveCount(1);
  await page.keyboard.press('Escape');

  const rowsBefore = await tablixRowCount('LinesTable2');
  const columnsBefore = await tablixColumnCount('LinesTable2');
  const point = await nodeCenter(c00!.id);
  await page.mouse.click(point!.x, point!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar fila o columna' }).click();
  await clickMenuItem('Fila debajo');
  await expect.poll(() => tablixRowCount('LinesTable2')).toBe(rowsBefore + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixRowCount('LinesTable2')).toBe(rowsBefore);
  await expect(page.getByRole('menuitem', { name: 'Insertar fila o columna' })).toBeHidden();

  const again = await nodeCenter(c00!.id);
  await page.mouse.click(again!.x, again!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar fila o columna' }).click();
  await clickMenuItem('Columna a la derecha');
  await expect.poll(() => tablixColumnCount('LinesTable2')).toBe(columnsBefore + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixColumnCount('LinesTable2')).toBe(columnsBefore);
});

test('el click derecho en el marco de la tabla abre el menú de la tabla (borde y cabeceras)', async () => {
  await clearSelection();
  await scrollNodeIntoView('LinesTable2');
  const border = await tablixBorderPoint('LinesTable2');
  expect(border, 'borde de LinesTable2').not.toBeNull();
  await page.mouse.click(border!.x, border!.y, { button: 'right' });
  await expect(page.getByRole('menu')).toContainText('LinesTable2');
  await expect(page.getByRole('menuitem', { name: 'Orden' })).toBeVisible();
  await expect.poll(selectedId).toBe('LinesTable2');

  const zBefore = await itemZIndex('LinesTable2');
  await page.getByRole('menuitem', { name: 'Orden' }).click();
  await clickMenuItem('Traer al frente');
  await expect(page.getByRole('menuitem', { name: 'Orden' })).toBeHidden();
  await expect.poll(() => itemZIndex('LinesTable2')).toBeGreaterThan(zBefore);
  await page.keyboard.press('Control+z');
  await expect.poll(() => itemZIndex('LinesTable2')).toBe(zBefore);

  await selectTablix('LinesTable2');
  for (const name of ['tablix-column-header', 'tablix-row-header']) {
    await expect.poll(() => namedNodeCenter(name)).not.toBeNull();
    const strip = await namedNodeCenter(name);
    await page.mouse.click(strip!.x, strip!.y, { button: 'right' });
    await expect(page.getByRole('menu')).toContainText('LinesTable2');
    await expect.poll(selectedId, { message: `${name} debe mandar la tabla` }).toBe('LinesTable2');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Orden' })).toBeHidden();
  }
});

test('el contenido de una celda está anclado: no se arrastra ni se sale de la celda', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content).toBeTruthy();

  const point = await nodeCenter(content!.id);
  expect(point).not.toBeNull();
  const before = await itemPosition(content!.id);
  const nodeBefore = await nodePosition(content!.id);

  await page.mouse.move(point!.x, point!.y);
  await page.mouse.down();
  await page.mouse.move(point!.x + 160, point!.y + 100, { steps: 12 });
  await page.mouse.up();

  expect(await itemPosition(content!.id)).toEqual(before);
  expect(await nodePosition(content!.id)).toEqual(nodeBefore);

  const clipWidth = await page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = stage.findOne((candidate) => candidate.id() === nodeId);
    const clip = node?.getParent().getAttr('clip') as { width?: number } | undefined;
    return clip?.width ?? null;
  }, content!.id);
  expect(clipWidth).toBeGreaterThan(0);
});

test('la selección de la tabla mide su rejilla (el contenido no la infla)', async () => {
  await selectTablix('LinesTable2');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'LinesTable2 debe quedar seleccionada' },
    )
    .toBe('LinesTable2');

  const sizes = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const selection = (window as never as Record<string, unknown>)['__rdlcSelection'] as {
      id: string;
      rect: { width: number; height: number };
    };
    const node = stage.findOne((candidate) => candidate.id() === selection.id);
    const border = node?.getChildren((child) => child.name() === 'tablix-border')[0];
    const grid = border?.getClientRect({ relativeTo: stage });
    return {
      frameWidth: selection.rect.width,
      frameHeight: selection.rect.height,
      gridWidth: grid?.width ?? 0,
      gridHeight: grid?.height ?? 0,
    };
  });

  expect(Math.abs(sizes.frameWidth - sizes.gridWidth)).toBeLessThan(1.5);
  expect(Math.abs(sizes.frameHeight - sizes.gridHeight)).toBeLessThan(1.5);
});

test('la rejilla renderizada se actualiza al añadir y deshacer una columna', async () => {
  await selectTablix('LinesTable2');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'LinesTable2 debe quedar seleccionada' },
    )
    .toBe('LinesTable2');

  const gridEdges = (): Promise<{
    vertical: number[];
    horizontal: number[];
    verticalNodes: number;
    horizontalNodes: number;
  }> =>
    page.evaluate(() => {
      const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
        find(selector: (node: KonvaLike) => boolean): KonvaLike[];
      };
      const vertical = new Set<number>();
      const horizontal = new Set<number>();
      let verticalNodes = 0;
      let horizontalNodes = 0;
      for (const node of stage.find((candidate) => candidate.name() === 'tablix-grid')) {
        const points = node.points?.();
        if (!points || points.length < 4) continue;
        if (points[0] === points[2]) {
          vertical.add(Math.round(points[0]! * 100) / 100);
          verticalNodes += 1;
        } else {
          horizontal.add(Math.round(points[1]! * 100) / 100);
          horizontalNodes += 1;
        }
      }
      return {
        vertical: [...vertical],
        horizontal: [...horizontal],
        verticalNodes,
        horizontalNodes,
      };
    });

  const before = await gridEdges();
  expect(before.verticalNodes).toBeGreaterThan(before.vertical.length);

  await page.getByRole('button', { name: 'Añadir columna al final' }).click();
  await expect
    .poll(async () => (await gridEdges()).vertical.length)
    .toBe(before.vertical.length + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await gridEdges()).vertical.length).toBe(before.vertical.length);
});

test('las cabeceras del Tablix seleccionan columnas y el menú borra en lote', async () => {
  await selectTablix('LinesTable2');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              (window as never as Record<string, unknown>)['__rdlcSelection'] as {
                id?: string;
              } | null
            )?.id ?? null,
        ),
      { message: 'LinesTable2 debe quedar seleccionada' },
    )
    .toBe('LinesTable2');

  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const columnsBefore = await tablixColumnCount('LinesTable2');
  const rowsCount = await tablixRowCount('LinesTable2');
  const headers = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      find(selector: (node: KonvaLike) => boolean): KonvaLike[];
    };
    return {
      columns: stage.find((node) => node.name() === 'tablix-column-header').length,
      rows: stage.find((node) => node.name() === 'tablix-row-header').length,
    };
  });
  expect(headers).toEqual({ columns: columnsBefore, rows: rowsCount });

  const firstHeader = await headerPoint('column', 0);
  expect(firstHeader).not.toBeNull();
  await page.mouse.click(firstHeader!.x, firstHeader!.y);
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    endRow: rowsCount - 1,
    endCol: 0,
  });

  const secondHeader = await headerPoint('column', 1);
  expect(secondHeader).not.toBeNull();
  await page.keyboard.down('Shift');
  await page.mouse.click(secondHeader!.x, secondHeader!.y);
  await page.keyboard.up('Shift');
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    endRow: rowsCount - 1,
    endCol: 1,
  });

  const content = await cellContentAt('LinesTable2', 0, 0);
  const contentPoint = await nodeCenter(content!.id);
  await page.mouse.click(contentPoint!.x, contentPoint!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Eliminar columnas 1–2' }).click();
  await expect.poll(() => tablixColumnCount('LinesTable2')).toBe(columnsBefore - 2);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixColumnCount('LinesTable2')).toBe(columnsBefore);
});

test('Shift+click extiende el rango y el menú combina/separa celdas', async () => {
  const c00 = await cellContentAt('LinesTable2', 0, 0);
  const c01 = await cellContentAt('LinesTable2', 0, 1);
  expect(c00).toBeTruthy();
  expect(c01).toBeTruthy();

  await selectTablix('LinesTable2');
  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const p01 = await nodeCenter(c01!.id);
  expect(p01).not.toBeNull();
  await page.keyboard.down('Shift');
  await page.mouse.click(p01!.x, p01!.y);
  await page.keyboard.up('Shift');
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    endRow: 0,
    endCol: 1,
  });

  const p00 = await nodeCenter(c00!.id);
  await page.mouse.click(p00!.x, p00!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Combinar celdas' }).click();
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 2, rowSpan: 1 });

  await page.mouse.click(p00!.x, p00!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Separar celdas' }).click();
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 1, rowSpan: 1 });

  await page.keyboard.press('Control+z');
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 2, rowSpan: 1 });
  await page.keyboard.press('Control+z');
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 1, rowSpan: 1 });
});

test('el marco de selección selecciona los items que intersecta', async () => {
  await scrollNodeIntoView('Textbox4');
  const box = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      container(): HTMLElement;
      scaleX(): number;
      x(): number;
      y(): number;
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = (id: string): KonvaLike | undefined =>
      stage.findOne((candidate) => candidate.id() === id);
    const rectOf = (id: string): { x: number; y: number; width: number; height: number } => {
      const measured = node(id)?.getClientRect({ relativeTo: stage as unknown as never });
      if (!measured) throw new Error(`sin nodo ${id}`);
      return measured;
    };
    const container = stage.container().getBoundingClientRect();
    const zoom = stage.scaleX();
    const a = rectOf('Textbox4');
    const b = rectOf('Textbox17');
    const maxX = Math.max(a.x + a.width, b.x + b.width);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y + a.height, b.y + b.height);
    return {
      start: {
        x: container.left + stage.x() + 6,
        y: container.top + stage.y() + (minY - 5) * zoom,
      },
      end: {
        x: container.left + stage.x() + (maxX + 16) * zoom,
        y: container.top + stage.y() + (maxY + 16) * zoom,
      },
    };
  });

  await page.mouse.move(box.start.x, box.start.y);
  await page.mouse.down();
  await page.mouse.move(box.end.x, box.end.y, { steps: 10 });
  await page.mouse.up();

  await expect
    .poll(selectionIds, { message: 'el marco debe seleccionar Textbox4 y Textbox17' })
    .toEqual(expect.arrayContaining(['Textbox4', 'Textbox17']));
  await expect(page.getByTestId('multi-selection-panel')).toBeVisible();
});

test('duplicar y portapapeles en lote (un undo por operación)', async () => {
  const total = async (): Promise<number> =>
    page.evaluate(() => {
      const projection = (window as never as Record<string, unknown>)['__rdlcProjection'] as {
        page: {
          header: { items: unknown[] };
          body: { items: unknown[] };
          footer: { items: unknown[] };
        };
      };
      const count = (items: unknown[]): number =>
        items.reduce<number>((sum, raw) => {
          const item = raw as {
            children?: unknown[];
            body?: { rows?: { cells?: ({ content?: unknown } | null)[] }[] };
          };
          const children = item.children ?? [];
          const cells = (item.body?.rows ?? []).flatMap((row) => row.cells ?? []);
          const contents = cells.flatMap((cell) => (cell?.content ? [cell.content] : []));
          return sum + 1 + count(children) + count(contents);
        }, 0);
      return (
        count(projection.page.header.items) +
        count(projection.page.body.items) +
        count(projection.page.footer.items)
      );
    });

  await selectItemViaPalette('Textbox4');
  const center = await nodeCenter('Textbox17');
  await page.keyboard.down('Control');
  await page.mouse.click(center!.x, center!.y);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('multi-selection-panel')).toContainText('2 elementos');

  const before = await total();
  await page.keyboard.press('Control+d');
  await expect.poll(total).toBe(before + 2);
  await expect.poll(async () => (await selectionIds()).length).toBe(2);
  await page.keyboard.press('Control+z');
  await expect.poll(total).toBe(before);

  await selectItemViaPalette('Textbox4');
  const again = await nodeCenter('Textbox17');
  await page.keyboard.down('Control');
  await page.mouse.click(again!.x, again!.y);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('multi-selection-panel')).toContainText('2 elementos');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(total).toBe(before + 2);
  await page.keyboard.press('Control+z');
  await expect.poll(total).toBe(before);
});

test('arrastrar el borde de una cabecera redimensiona la columna', async () => {
  await selectTablix('LinesTable2');
  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const before = (await tablixColumns('LinesTable2'))[0]!;
  const edge = await columnHeaderEdgePoint(0);
  expect(edge).not.toBeNull();

  await page.mouse.move(edge!.x, edge!.y);
  await page.mouse.down();
  await page.mouse.move(edge!.x - 60, edge!.y, { steps: 10 });

  const preview = await page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const group = stage.findOne((node) => node.name() === 'edge-preview');
    const label = stage.findOne((node) => node.name() === 'edge-preview-label');
    return {
      visible: (group?.getAttr('visible') as boolean | undefined) ?? false,
      text: (label as unknown as { text?: () => string } | undefined)?.text?.() ?? null,
    };
  });
  expect(preview.visible, 'durante el drag debe verse la previsualización del borde').toBe(true);
  const previewWidth = Number((preview.text ?? '').replace(' cm', ''));
  expect(Number.isFinite(previewWidth), `etiqueta con el tamaño: ${preview.text}`).toBe(true);
  expect(
    previewWidth,
    'la previsualización muestra un tamaño menor al arrastrar a la izquierda',
  ).toBeLessThan(before);

  await page.mouse.up();

  await expect
    .poll(() => tablixColumns('LinesTable2').then((columns) => columns[0]), {
      message: 'la columna debe encogerse desde la cabecera',
    })
    .not.toBeCloseTo(before, 3);

  await page.keyboard.press('Control+z');
  await expect
    .poll(() => tablixColumns('LinesTable2').then((columns) => columns[0]))
    .toBeCloseTo(before, 3);
});

test('el panel Estructura edita el tamaño con flechas, arrastre y tecleo', async () => {
  await selectTablix('LinesTable2');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            (window as never as Record<string, unknown>)['__rdlcSelection'] as {
              id?: string;
            } | null
          )?.id ?? null,
      ),
    )
    .toBe('LinesTable2');

  const contentWidthAt = async (row: number, col: number): Promise<number | null> => {
    const content = await cellContentAt('LinesTable2', row, col);
    const width = content?.width;
    if (!width) return null;
    switch (width.unit) {
      case 'cm':
        return width.value;
      case 'mm':
        return width.value / 10;
      case 'in':
        return width.value * 2.54;
      case 'pt':
        return (width.value * 2.54) / 72;
    }
  };
  const columnWidth = (index: number): Promise<number | undefined> =>
    tablixColumns('LinesTable2').then((columns) => columns[index]);

  const widthInput = page.getByLabel('Ancho de la columna 1', { exact: true });
  await expect(widthInput).toBeVisible();
  const originalContentWidth = await contentWidthAt(0, 0);
  expect(originalContentWidth).not.toBeNull();

  await widthInput.fill('3');
  await widthInput.press('Enter');
  await expect.poll(() => columnWidth(0)).toBeCloseTo(3, 3);
  await expect
    .poll(() => contentWidthAt(0, 0), { message: 'el contenido sigue a la columna' })
    .toBeCloseTo(3, 3);

  await widthInput.blur();
  await page.keyboard.press('Control+z');
  await expect.poll(() => columnWidth(0)).not.toBeCloseTo(3, 3);
  await expect.poll(() => contentWidthAt(0, 0)).toBeCloseTo(originalContentWidth!, 3);

  const before2 = (await tablixColumns('LinesTable2'))[1]!;
  await page.getByLabel('Ancho de la columna 2: aumentar').click();
  await expect.poll(() => columnWidth(1)).toBeCloseTo(before2 + 0.1, 3);
  await page.getByLabel('Ancho de la columna 2: reducir').click();
  await expect.poll(() => columnWidth(1)).toBeCloseTo(before2, 3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => columnWidth(1)).toBeCloseTo(before2 + 0.1, 3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => columnWidth(1)).toBeCloseTo(before2, 3);

  const before1 = (await tablixColumns('LinesTable2'))[0]!;
  await expect(widthInput).toHaveValue(before1.toFixed(2));
  await expect(widthInput).not.toBeFocused();
  const box = await widthInput.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 30, box!.y + box!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() => columnWidth(0), { message: 'el arrastre sobre el valor ajusta el tamaño' })
    .toBeCloseTo(before1 + 3, 3);

  await page.keyboard.press('Control+z');
  await expect.poll(() => columnWidth(0)).toBeCloseTo(before1, 3);
  await expect.poll(() => contentWidthAt(0, 0)).toBeCloseTo(originalContentWidth!, 3);
});

test('el editor de texto añade runs y el undo lo revierte', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content).toBeTruthy();
  const id = content!.id;

  const point = await nodeCenter(id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            (window as never as Record<string, unknown>)['__rdlcSelection'] as {
              id?: string;
            } | null
          )?.id ?? null,
      ),
    )
    .toBe(id);

  const runsOf = (): Promise<string[]> =>
    page.evaluate((itemId) => {
      const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
      let found: { paragraphs?: { runs: { value: string }[] }[] } | undefined;
      const walk = (value: unknown): void => {
        if (found) return;
        if (Array.isArray(value)) {
          value.forEach(walk);
          return;
        }
        if (value && typeof value === 'object') {
          const node = value as Record<string, unknown>;
          if (node['id'] === itemId && node['kind'] === 'textbox') {
            found = node as never;
            return;
          }
          Object.values(node).forEach(walk);
        }
      };
      walk(projection);
      return (found?.paragraphs ?? []).flatMap((paragraph) =>
        paragraph.runs.map((run) => run.value),
      );
    }, id);

  const before = (await runsOf()).length;
  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();

  const area = page.getByLabel('Texto del textbox');
  await area.click();
  await page.keyboard.press('Control+End');
  await area.pressSequentially('⟨=Fields!Total.Value⟩');
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect.poll(async () => (await runsOf()).length).toBe(before + 1);
  expect(await runsOf()).toContain('=Fields!Total.Value');

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await runsOf()).length).toBe(before);
});

test('el editor de texto deshace/rehace el borrador completo (textarea, Monaco y botones)', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content).toBeTruthy();
  const point = await nodeCenter(content!.id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  const dialogMonaco = page.locator('[role="dialog"] .monaco-editor');
  await expect(dialogMonaco.first()).toBeVisible();
  const area = page.getByLabel('Texto del textbox');
  const original = await area.inputValue();

  await dialogMonaco.first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('AAA');
  await expect(area).toHaveValue(new RegExp('AAA'));
  await area.click();
  await page.keyboard.press('Control+z');
  await expect(area).toHaveValue(original);
  await page.keyboard.press('Control+Shift+z');
  await expect(area).toHaveValue(new RegExp('AAA'));
  await page.keyboard.press('Control+z');
  await expect(area).toHaveValue(original);

  await page.waitForTimeout(1100);
  await area.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('BBB');
  await expect(area).toHaveValue(original + 'BBB');
  await dialogMonaco.first().click();
  await page.keyboard.press('Control+z');
  await expect(area).toHaveValue(original);

  const editors = await dialogMonaco.count();
  await page.getByRole('button', { name: 'Añadir texto' }).click();
  await expect(dialogMonaco).toHaveCount(editors + 2);
  await page.keyboard.press('Control+z');
  await expect(dialogMonaco).toHaveCount(editors);
  await page.keyboard.press('Control+y');
  await expect(dialogMonaco).toHaveCount(editors + 2);

  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
});

test('el editor de texto monta Monaco en el párrafo activo y sugiere', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content).toBeTruthy();
  const point = await nodeCenter(content!.id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            (window as never as Record<string, unknown>)['__rdlcSelection'] as {
              id?: string;
            } | null
          )?.id ?? null,
      ),
    )
    .toBe(content!.id);

  const started = Date.now();
  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const elapsed = Date.now() - started;

  await expect(page.locator('[role="dialog"] .monaco-editor')).toHaveCount(2);
  expect(elapsed).toBeLessThan(2500);

  const editor = page.locator('[role="dialog"] .monaco-editor').first();
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('=Code.');
  await expect(page.locator('.suggest-widget')).toBeVisible();

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

test('el marco mide la caja del textbox aunque su texto sobresalga', async () => {
  const id = await page.evaluate(() => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
    let found: string | null = null;
    const walk = (value: unknown): void => {
      if (found) return;
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      if (value && typeof value === 'object') {
        const node = value as Record<string, unknown>;
        if (node['kind'] === 'textbox' && typeof node['id'] === 'string') {
          const paragraphs = (node['paragraphs'] ?? []) as {
            runs?: { label?: string }[];
          }[];
          if (paragraphs.some((p) => (p.runs ?? []).some((r) => r.label === 'BTCMyCompanyName'))) {
            found = node['id'] as string;
            return;
          }
        }
        Object.values(node).forEach(walk);
      }
    };
    walk(projection);
    return found;
  });
  expect(id).toBeTruthy();

  const point = await nodeCenter(id!);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);

  const rects = await page.evaluate((itemId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
    };
    const node = stage.findOne((candidate) => candidate.id() === itemId);
    const groupRect = node?.getClientRect({ relativeTo: stage });
    const boxRect = node
      ?.getChildren()
      .flatMap((child) => child.getChildren((candidate) => candidate.name() === 'item-box'))
      .find((candidate) => Boolean(candidate))
      ?.getClientRect({ relativeTo: stage });
    const selection = (
      (window as never as Record<string, unknown>)['__rdlcSelection'] as {
        rect?: { width: number; height: number };
      } | null
    )?.rect;
    return {
      group: groupRect?.width ?? 0,
      box: boxRect?.width ?? 0,
      boxHeight: boxRect?.height ?? 0,
      selection: selection?.width ?? 0,
      selectionHeight: selection?.height ?? 0,
    };
  }, id!);

  expect(rects.group).toBeGreaterThan(rects.box + 1);
  expect(rects.selection).toBeCloseTo(rects.box, 0);
  expect(rects.selectionHeight).toBeCloseTo(rects.boxHeight, 0);

  await page.keyboard.press('Escape');
});

test('la alineación del párrafo se refleja en el lienzo', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content).toBeTruthy();
  const id = content!.id;
  const point = await nodeCenter(id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            (window as never as Record<string, unknown>)['__rdlcSelection'] as {
              id?: string;
            } | null
          )?.id ?? null,
      ),
    )
    .toBe(id);

  const firstRunX = (): Promise<number | null> =>
    page.evaluate((itemId) => {
      const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
        findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
      };
      const item = stage.findOne((candidate) => candidate.id() === itemId);
      const run = item?.find?.((candidate) => candidate.name() === 'textbox-run')[0];
      return run ? run.x() : null;
    }, id);

  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
  await page.getByRole('button', { name: 'Alinear izquierda (párrafo 1)' }).click();
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect.poll(async () => (await firstRunX()) ?? Number.POSITIVE_INFINITY).toBeLessThan(30);
  const left = await firstRunX();
  expect(left).not.toBeNull();

  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
  await page.getByRole('button', { name: 'Centrar (párrafo 1)' }).click();
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect.poll(firstRunX).toBeGreaterThan(left! + 5);

  const alignment = await page.evaluate((itemId) => {
    const projection = (window as never as Record<string, unknown>)['__rdlcProjection'];
    let found: { paragraphs?: { style?: { textAlign?: string } }[] } | undefined;
    const walk = (value: unknown): void => {
      if (found) return;
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      if (value && typeof value === 'object') {
        const node = value as Record<string, unknown>;
        if (node['id'] === itemId && node['kind'] === 'textbox') {
          found = node as never;
          return;
        }
        Object.values(node).forEach(walk);
      }
    };
    walk(projection);
    return found?.paragraphs?.[0]?.style?.textAlign ?? null;
  }, id);
  expect(alignment).toBe('Center');

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(firstRunX).toBeGreaterThan(left! + 5);
});

test('la barra de formato escribe la alineación en el párrafo (BC solo lo lee ahí) y el XML lo refleja', async () => {
  const proj = await projection();
  const content = firstCellContent(proj, 'LinesTable2');
  expect(content, 'LinesTable2 debe tener contenido en sus celdas').toBeTruthy();
  const id = content!.id;

  await selectItemViaPalette(id);
  const before = await textAlignOf(id);
  expect(before.item, 'la fixture no declara TextAlign en el item').toBeNull();
  expect(before.paragraph, 'la fixture trae el párrafo centrado').toBe('Center');

  await page.getByRole('button', { name: 'Alinear derecha' }).click();
  await expect.poll(() => textAlignOf(id)).toEqual({ item: null, paragraph: 'Right' });

  await page.keyboard.press('Control+s');
  await expect(page.getByText(/Guardado/)).toBeVisible();
  const textbox = textboxXml(readFileSync(reportPath, 'utf8'), id);
  expect(textbox).toMatch(/<Paragraph>[\s\S]*<TextAlign>Right<\/TextAlign>/);
  const itemTail = textbox.slice(textbox.lastIndexOf('</Paragraphs>'));
  expect(itemTail, 'el <Style> del item no debe declarar TextAlign').not.toContain('<TextAlign>');

  await page.keyboard.press('Control+z');
  await expect.poll(() => textAlignOf(id)).toEqual(before);
});

test('el click derecho sobre una celda suelta no pierde la selección', async () => {
  await selectTablix('LinesTable2');

  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const c02 = await cellContentAt('LinesTable2', 0, 2);
  expect(c02).toBeTruthy();
  const p02 = await nodeCenter(c02!.id);
  await page.keyboard.down('Control');
  await page.mouse.click(p02!.x, p02!.y);
  await page.keyboard.up('Control');
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    extra: [{ row: 0, col: 2 }],
  });

  await page.mouse.click(p02!.x, p02!.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Eliminar columnas 1, 3' })).toHaveCount(1);
  await expect(page.getByRole('menuitem', { name: 'Eliminar columna 3' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Combinar celdas' })).toHaveCount(0);
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    extra: [{ row: 0, col: 2 }],
  });
  await page.keyboard.press('Escape');
});

test('Ctrl+click en celdas contiguas de una fila permite combinar', async () => {
  await selectTablix('LinesTable2');

  await page.getByRole('button', { name: 'Seleccionar fila 1' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 0, col: 0 });

  const c01 = await cellContentAt('LinesTable2', 0, 1);
  expect(c01).toBeTruthy();
  const p01 = await nodeCenter(c01!.id);
  await page.keyboard.down('Control');
  await page.mouse.click(p01!.x, p01!.y);
  await page.keyboard.up('Control');
  await expect.poll(selectedCell).toEqual({
    id: 'LinesTable2',
    row: 0,
    col: 0,
    extra: [{ row: 0, col: 1 }],
  });

  const c00 = await cellContentAt('LinesTable2', 0, 0);
  expect(c00).toBeTruthy();
  const p00 = await nodeCenter(c00!.id);
  await page.mouse.click(p00!.x, p00!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Combinar celdas' }).click();
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 2, rowSpan: 1 });

  await page.getByRole('button', { name: 'Seleccionar fila 3' }).click();
  await page.getByRole('button', { name: 'Seleccionar columna 4' }).click();
  await expect.poll(selectedCell).toEqual({ id: 'LinesTable2', row: 2, col: 3 });

  await page.mouse.click(p01!.x, p01!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Separar celdas' }).click();
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 1, rowSpan: 1 });

  await page.keyboard.press('Control+z');
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 2, rowSpan: 1 });
  await page.keyboard.press('Control+z');
  await expect.poll(() => cellSpans('LinesTable2', 0, 0)).toEqual({ colSpan: 1, rowSpan: 1 });
});

test('el autocompletado de expresiones muestra el desplegable y elige con ratón y Tab', async () => {
  await selectItemViaPalette('Textbox4');

  const container = page.locator('[aria-label="Expresión del fragmento 1.1"]').first();
  const editor = container.locator('.monaco-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.press('Control+Space');

  const widget = page.locator('.suggest-widget');
  await expect(widget).toBeVisible({ timeout: 10_000 });

  const info = await suggestWidgetInfo();
  expect(info).not.toBeNull();
  expect(info!.onTop).toBe(true);
  expect(info!.width).toBeGreaterThan(100);
  expect(info!.height).toBeGreaterThan(40);
  expect(info!.rows.length).toBeGreaterThan(0);

  const before = await monacoText(editor);
  await widget.locator('.monaco-list-row').first().click();
  await expect.poll(() => monacoText(editor)).not.toBe(before);
  expect(await monacoText(editor)).toContain('Fields!');

  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Control+Space');
  await expect(widget).toBeVisible();
  const afterClick = await monacoText(editor);
  await page.keyboard.press('Tab');
  await expect.poll(() => monacoText(editor)).not.toBe(afterClick);
});

test('el autocompletado del editor de texto se ve por encima del diálogo', async () => {
  await selectItemViaPalette('TextboxVATClauseLbl');
  await page.getByRole('button', { name: 'Abrir editor de texto' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.getByRole('button', { name: 'Añadir expresión' }).click();
  const editor = page
    .locator('[role="dialog"] [aria-label^="Expresión del fragmento"] .monaco-editor')
    .last();
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.press('Control+Space');

  await expect(page.locator('.suggest-widget')).toBeVisible({ timeout: 10_000 });
  const info = await suggestWidgetInfo();
  expect(info).not.toBeNull();
  expect(info!.onTop).toBe(true);

  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('seleccionar un Tablix mide su rejilla, no la de un Tablix anidado', async () => {
  await selectItemViaPalette('Tablix2');

  const selection = await page.evaluate(
    () =>
      (window as never as Record<string, unknown>)['__rdlcSelection'] as {
        id: string;
        rect: { width: number; height: number };
      } | null,
  );
  expect(selection?.id).toBe('Tablix2');
  expect(selection!.rect.width).toBeGreaterThan(700);
  expect(selection!.rect.height).toBeGreaterThan(400);
});

test('el panel de propiedades cablea el item (etiqueta, opciones, padding, borde, fondo, visibilidad y nombre)', async () => {
  await selectItemViaPalette('Textbox4');

  const label = page.getByLabel('Etiqueta del fragmento 1.1');
  await expect(label).toHaveValue('BTCNifCifLbl');
  await label.fill('MiEtiqueta');
  await label.press('Enter');
  await expect.poll(() => itemLabel('Textbox4')).toBe('MiEtiqueta');

  const canGrow = page.getByRole('checkbox', { name: 'Crecer con el texto' });
  await expect(canGrow).toBeChecked();
  await canGrow.click();
  await expect.poll(() => itemOption('Textbox4', 'canGrow')).toBeUndefined();

  const padding = page.getByLabel('Padding superior', { exact: true });
  await expect(padding).toHaveValue('2.00');
  await padding.fill('5');
  await padding.press('Enter');
  await expect.poll(() => itemPadding('Textbox4', 'top')).toEqual({ value: 5, unit: 'pt' });

  const topStyle = page.getByLabel('Borde superior: estilo');
  await expect(topStyle).toHaveValue('None');
  await topStyle.selectOption('Solid');
  await expect.poll(async () => (await itemBorderSide('Textbox4', 'top'))?.style).toBe('Solid');
  await expect.poll(() => itemBorderStrokes('Textbox4')).toEqual(['#111827']);

  await setBackgroundColor('#ff0000');
  await expect.poll(() => itemBoxFill('Textbox4')).toBe('#FF0000');
  await setBackgroundColor('#aa0000');
  await setBackgroundColor('#bb0000');
  await setBackgroundColor('#cc0000');
  await expect.poll(() => itemBoxFill('Textbox4')).toBe('#CC0000');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect.poll(() => itemBoxFill('Textbox4')).toBe('#FF0000');

  const visibility = page.getByLabel('Visibilidad del elemento');
  await expect(visibility).toHaveValue('visible');
  await visibility.selectOption('hidden');
  await expect.poll(() => itemHidden('Textbox4')).toBe(true);
  await expect.poll(() => itemOpacityOnStage('Textbox4')).toBeLessThan(0.5);
  await visibility.selectOption('visible');
  await expect.poll(() => itemHidden('Textbox4')).toBeUndefined();

  const name = page.getByLabel('Nombre del elemento');
  await expect(name).toHaveValue('Textbox4');
  await name.fill('Textbox4Renombrado');
  await name.press('Enter');
  await expect.poll(selectedId).toBe('Textbox4Renombrado');
  await name.fill('Tablix2');
  await name.press('Enter');
  await expect(page.getByText(/Ya existe un elemento o grupo con el nombre/)).toBeVisible();
  await expect.poll(selectedId).toBe('Textbox4Renombrado');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await selectItemViaPalette('Textbox4');
  await expect(page.getByLabel('Nombre del elemento')).toHaveValue('Textbox4');

  await selectItemViaPalette('Rectangle2');
  const pageBreak = page.getByLabel('Salto de página');
  await expect(pageBreak).toHaveValue('None');
  await pageBreak.selectOption('Start');
  await expect.poll(() => itemPageBreak('Rectangle2')).toBe('Start');
});

test('una cabecera vacía recibe un item insertado (y el undo lo quita)', async () => {
  await selectItemViaPalette('Textbox73');
  const point = await nodeCenter('Textbox73');
  expect(point).not.toBeNull();

  await page.keyboard.press('Delete');
  await expect.poll(() => headerCellId('Tablix7', 'column', 0)).toBeUndefined();

  await page.mouse.click(point!.x, point!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar' }).click();
  await page.getByRole('menuitem', { name: 'Textbox' }).click();

  await expect.poll(() => headerCellId('Tablix7', 'column', 0)).toBeDefined();

  await page.keyboard.press('Control+z');
  await expect.poll(() => headerCellId('Tablix7', 'column', 0)).toBeUndefined();
});

test('mover un rectángulo un poco no intenta reparentarlo (sin error)', async () => {
  await selectItemViaPalette('Rectangle2');
  const before = await itemLocation('Rectangle2');

  let moved = false;
  for (let attempt = 0; attempt < 4 && !moved; attempt += 1) {
    await scrollNodeIntoView('Rectangle2');
    let from: { x: number; y: number };
    try {
      from = await waitNodeSettled('Rectangle2');
    } catch {
      await page.waitForTimeout(150);
      continue;
    }
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 14, from.y + 10, { steps: 6 });
    await page.mouse.up();
    const now = await itemLocation('Rectangle2');
    moved = now?.top !== before?.top || now?.left !== before?.left;
    if (!moved) await page.waitForTimeout(150);
  }

  await expect(page.getByText(/dentro de sí mismo/)).toHaveCount(0);
  await expect.poll(() => itemLocation('Rectangle2')).not.toEqual(before);
  await expect(page.getByRole('contentinfo')).not.toContainText('setLocation');
});

test('un Tablix seleccionado se elimina desde el menú contextual', async () => {
  await selectItemViaPalette('Tablix3');
  await expect.poll(() => tablixRowCount('Tablix3')).toBeGreaterThan(0);

  const stageBox = await page.locator('canvas').first().boundingBox();
  const scrollerBox = await page.evaluate(() => {
    const scroller = document.querySelector('canvas')?.closest('.overflow-auto');
    if (!(scroller instanceof HTMLElement)) return null;
    const rect = scroller.getBoundingClientRect();
    return { left: rect.left, top: rect.top, height: rect.height };
  });
  const clickX = Math.max(stageBox!.x - 8, (scrollerBox?.left ?? 0) + 4);
  const clickY = (scrollerBox?.top ?? 0) + (scrollerBox?.height ?? 0) / 2;
  await page.mouse.click(clickX, clickY, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();

  await expect
    .poll(async () => {
      const proj = await projection();
      return Boolean(findItem(proj.page.body.items, 'Tablix3'));
    })
    .toBe(false);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => {
      const proj = await projection();
      return Boolean(findItem(proj.page.body.items, 'Tablix3'));
    })
    .toBe(true);
});

test('arrastrar un textbox a otro contenedor lo reparenta (con undo)', async () => {
  await selectItemViaPalette('Textbox4');
  const from = await nodeCenter('Textbox4');
  const target = await nodeCenter('Rectangle2');
  expect(from).not.toBeNull();
  expect(target).not.toBeNull();

  await page.mouse.move(from!.x, from!.y);
  await page.mouse.down();
  await page.mouse.move(target!.x, target!.y, { steps: 12 });
  await page.mouse.up();

  await expect
    .poll(async () => {
      const proj = await projection();
      const r1 = findItem(proj.page.header.items, 'Rectangle1');
      const r2 = findItem(proj.page.header.items, 'Rectangle2');
      return {
        inSource: Boolean(r1?.children?.some((child) => child.id === 'Textbox4')),
        inTarget: containsId(r2, 'Textbox4'),
      };
    })
    .toEqual({ inSource: false, inTarget: true });

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => {
      const proj = await projection();
      const r1 = findItem(proj.page.header.items, 'Rectangle1');
      return Boolean(r1?.children?.some((child) => child.id === 'Textbox4'));
    })
    .toBe(true);
});

test('un hijo de un rectángulo no se escapa al arrastrarlo fuera (como la página)', async () => {
  await selectItemViaPalette('Textbox4');
  const before = await projection();
  const rect = findItem(before.page.header.items, 'Rectangle1')!;
  const rectWidth = lengthToCm(rect.width);
  const rectHeight = lengthToCm(rect.height);

  const from = await nodeCenter('Textbox4');
  expect(from).not.toBeNull();
  await page.mouse.move(from!.x, from!.y);
  await page.mouse.down();
  await page.mouse.move(from!.x + 500, from!.y + 400, { steps: 15 });
  await page.mouse.up();

  await expect
    .poll(async () => {
      const proj = await projection();
      const moved = findItem(proj.page.header.items, 'Textbox4');
      const r1 = findItem(proj.page.header.items, 'Rectangle1');
      return {
        nested: Boolean(r1?.children?.some((child) => child.id === 'Textbox4')),
        right: moved?.left && moved?.width ? lengthToCm(moved.left) + lengthToCm(moved.width) : 99,
        bottom: moved?.top && moved?.height ? lengthToCm(moved.top) + lengthToCm(moved.height) : 99,
      };
    })
    .toEqual(
      expect.objectContaining({
        nested: true,
      }),
    );
  const moved = findItem((await projection()).page.header.items, 'Textbox4')!;
  expect(lengthToCm(moved.left) + lengthToCm(moved.width)).toBeLessThanOrEqual(rectWidth + 0.05);
  expect(lengthToCm(moved.top) + lengthToCm(moved.height)).toBeLessThanOrEqual(rectHeight + 0.05);
});

test('el diálogo «Informe…» y el inspector cablean la página (con undo)', async () => {
  await page.keyboard.press('Control+s');
  await expect(page.getByText(/Guardado/)).toBeVisible();

  await page.getByRole('button', { name: 'Informe…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Propiedades del informe' });
  await expect(dialog.getByRole('heading', { name: 'Propiedades del informe' })).toBeVisible();

  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder('Buscar elemento, variable o acción…')).toBeHidden();

  const page0 = await projection();
  const contentBottom = (region: 'header' | 'footer'): number =>
    Math.max(
      0,
      ...page0.page[region].items.map((item) => lengthToCm(item.top) + lengthToCm(item.height)),
    );
  const headerTarget = Math.round((contentBottom('header') + 1) * 100) / 100;
  const footerTarget = Math.round((contentBottom('footer') + 1) * 100) / 100;
  const requested = Math.round((lengthToCm(page0.page.body.width) - 0.5) * 100) / 100;

  await dialog.getByLabel('Alto del encabezado (cm)', { exact: true }).fill(String(headerTarget));
  await dialog.getByLabel('Alto del pie (cm)', { exact: true }).fill(String(footerTarget));
  await dialog
    .getByRole('checkbox', { name: 'Imprimir el encabezado en la primera página' })
    .click();
  await dialog.getByLabel('Ancho del cuerpo (cm)', { exact: true }).fill(String(requested));
  await dialog.getByRole('button', { name: 'Aplicar' }).click();

  await expect.poll(() => regionHeight('header')).toBeCloseTo(headerTarget, 2);
  await expect.poll(() => regionHeight('footer')).toBeCloseTo(footerTarget, 2);
  await expect.poll(() => regionFlag('header', 'printOnFirstPage')).toBe(false);
  await expect.poll(() => regionFlag('header', 'printOnLastPage')).toBe(true);
  await expect.poll(() => regionFlag('footer', 'printOnFirstPage')).toBe(true);

  const expectedWidth = Math.max(contentRightCm(page0), requested);
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.width))
    .toBeCloseTo(expectedWidth, 2);
  const afterWidth = await projection();
  expect(lengthToCm(afterWidth.page.header.width)).toBeCloseTo(expectedWidth, 2);
  expect(lengthToCm(afterWidth.page.footer.width)).toBeCloseTo(expectedWidth, 2);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Informe…' }).click();
  const reopened = page.getByRole('dialog', { name: 'Propiedades del informe' });
  await reopened.getByRole('button', { name: 'Quitar el encabezado' }).click();
  await reopened.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(async () => (await projection()).page.header.present).toBe(false);
  await page.keyboard.press('Escape');
  await expect(reopened).toBeHidden();

  await page.getByRole('button', { name: 'Informe…' }).click();
  const inserted = page.getByRole('dialog', { name: 'Propiedades del informe' });
  await expect(inserted.getByRole('button', { name: 'Insertar el encabezado' })).toBeVisible();
  await inserted.getByRole('button', { name: 'Insertar el encabezado' }).click();
  await inserted.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(async () => (await projection()).page.header.present).toBe(true);
  await expect
    .poll(async () => lengthToCm((await projection()).page.header.height))
    .toBeCloseTo(1.25, 2);
  await page.keyboard.press('Escape');
  await expect(inserted).toBeHidden();

  const panel = page.getByRole('region', { name: 'Propiedades del informe' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Propiedades del informe' })).toBeVisible();
  await panel.getByLabel('Alto del encabezado (cm)', { exact: true }).fill('2.00');
  await panel.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => regionHeight('header')).toBeCloseTo(2, 2);
});

test('no hay scroll de página al seleccionar un elemento (el panel no desborda)', async () => {
  await selectItemViaPalette('Textbox93');
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1),
    )
    .toBe(true);
});

test('las cabeceras del Tablix (TablixHeader/TablixCorner) se proyectan y seleccionan', async () => {
  await selectItemViaPalette('Tablix7');

  for (const id of ['Textbox72', 'Textbox73', 'Textbox75', 'VATIdentifier_VatAmountLine']) {
    await expect
      .poll(
        () =>
          page.evaluate((nodeId) => {
            const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
              findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
            };
            return Boolean(stage.findOne((candidate) => candidate.id() === nodeId));
          }, id),
        { message: `${id} debe estar en el lienzo` },
      )
      .toBe(true);
  }

  const selection = await page.evaluate(
    () =>
      (window as never as Record<string, unknown>)['__rdlcSelection'] as {
        id: string;
        rect: { width: number; height: number };
      } | null,
  );
  expect(selection?.id).toBe('Tablix7');
  expect(selection!.rect.width).toBeGreaterThan(290);
  expect(selection!.rect.height).toBeGreaterThan(40);

  const header = await nodeCenter('VATIdentifier_VatAmountLine');
  expect(header).not.toBeNull();
  await page.mouse.click(header!.x, header!.y);
  await expect.poll(selectedId).toBe('VATIdentifier_VatAmountLine');
  await expect(page.getByText('La celda controla la posición y el tamaño.')).toBeVisible();
  await expect(page.getByLabel('Nombre del elemento')).toHaveValue('VATIdentifier_VatAmountLine');
});

test('la estructura cablea el grupo hoja, sus propiedades y los filtros del Tablix (con undo)', async () => {
  await selectItemViaPalette('Tablix7');
  await expect(page.getByRole('region', { name: 'Estructura del Tablix' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Propiedades del grupo de la fila 1' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seleccionar fila 1' })).toBeVisible();
  await expect.poll(() => memberChildCount('Tablix7', 'row', [0])).toBe(0);
  await expect
    .poll(() => memberExpression('Tablix7', 'row', [0]))
    .toBe('=Fields!VATPct_VatAmountLine.Value');
  await expect
    .poll(() => memberSort('Tablix7', 'row', [0]))
    .toEqual([{ value: '=Fields!VATIdentifier_VatAmountLine.Value' }]);

  const expected = {
    expression: '=Cstr(Len(Fields!VATIdentifier_VatAmountLine.Value))',
    operator: 'NotEqual',
    values: ['0'],
  };
  await expect.poll(() => tablixFilters('Tablix7')).toEqual([expected]);
  await page.getByRole('button', { name: 'Filtros (1)' }).click();
  const filters = page.getByRole('dialog', { name: 'Filtros del Tablix' });
  await filters.getByLabel('Operador del filtro 1').selectOption('Equal');
  await filters.getByRole('button', { name: 'Aplicar' }).click();
  await expect(filters).toBeHidden();
  await expect.poll(() => tablixFilters('Tablix7')).toEqual([{ ...expected, operator: 'Equal' }]);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixFilters('Tablix7')).toEqual([expected]);

  await page.getByRole('button', { name: 'Propiedades del grupo de la fila 1' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Propiedades del grupo · VATIdentifier_VatAmountLine' }),
  ).toBeVisible();
  await dialog.getByLabel('Expresión de grupo').selectOption('=Fields!DocumentNo.Value');
  await dialog.getByLabel('Nombre').fill('VATGrupoNuevo');
  await dialog.getByRole('tab', { name: 'Ordenación' }).click();
  await dialog.getByLabel('Dirección de la ordenación 1').selectOption('Descending');
  await dialog.getByRole('tab', { name: 'Saltos de página' }).click();
  await dialog.getByLabel('Entre cada instancia del grupo').check();
  await dialog.getByRole('button', { name: 'Aplicar' }).click();
  await expect(dialog).toBeHidden();

  await expect.poll(() => memberExpression('Tablix7', 'row', [0])).toBe('=Fields!DocumentNo.Value');
  await expect.poll(() => memberName('Tablix7', 'row', [0])).toBe('VATGrupoNuevo');
  await expect
    .poll(() => memberSort('Tablix7', 'row', [0]))
    .toEqual([{ value: '=Fields!VATIdentifier_VatAmountLine.Value', direction: 'Descending' }]);
  await expect.poll(() => memberPageBreaks('Tablix7', 'row', [0])).toEqual(['Between']);
  expect(await tablixRowCount('Tablix7')).toBe(1);
  expect(await memberChildCount('Tablix7', 'row', [0])).toBe(0);
});

test('agrupar una fila estática y quitar el grupo hoja desde la estructura', async () => {
  await selectItemViaPalette('Tablix3');
  const rowsBefore = await tablixRowCount('Tablix3');

  await page.getByRole('button', { name: 'Agrupar la fila 1…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Agrupar la fila 1' });
  await expect(dialog.getByRole('heading', { name: 'Agrupar la fila 1' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cerrar' })).toBeVisible();
  const editor = dialog.locator('.monaco-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.type('=Fields!BTCNo_BTCHeader.Value');
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeHidden();

  await expect
    .poll(() => memberExpression('Tablix3', 'row', [0]))
    .toBe('=Fields!BTCNo_BTCHeader.Value');
  expect(await tablixRowCount('Tablix3')).toBe(rowsBefore);
  await expect(page.getByRole('button', { name: 'Propiedades del grupo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seleccionar fila 1' })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberExpression('Tablix3', 'row', [0])).toBeUndefined();

  await selectItemViaPalette('Tablix7');
  await expect
    .poll(() => memberExpression('Tablix7', 'row', [0]))
    .toBe('=Fields!VATPct_VatAmountLine.Value');
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, 'Tablix7') as
    (ItemLike & { body: { rows: { cells: (CellLike | null)[] }[] } }) | undefined;
  const content = tablix?.body.rows[0]?.cells
    .map((cell) => cell?.content)
    .find((entry): entry is ItemLike => Boolean(entry));
  expect(content).toBeTruthy();
  const point = await nodeCenter(content!.id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar fila o columna' }).click();
  await page.getByRole('menuitem', { name: 'Dentro del grupo: fila debajo' }).click();
  await expect.poll(() => tablixRowCount('Tablix7')).toBe(2);
  await expect.poll(() => memberChildCount('Tablix7', 'row', [0])).toBe(2);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablixRowCount('Tablix7')).toBe(1);
  await expect.poll(() => memberChildCount('Tablix7', 'row', [0])).toBe(0);

  await page.getByRole('button', { name: 'Quitar grupo de la fila 1' }).click();
  await expect.poll(() => memberExpression('Tablix7', 'row', [0])).toBeUndefined();
  expect(await tablixRowCount('Tablix7')).toBe(1);
  await expect(page.getByRole('button', { name: 'Seleccionar fila 1' })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(() => memberExpression('Tablix7', 'row', [0]))
    .toBe('=Fields!VATPct_VatAmountLine.Value');
});

async function rowRunValues(tablixId: string, row: number): Promise<string[]> {
  const proj = await projection();
  const tablix = findItem(proj.page.body.items, tablixId) as
    (ItemLike & { body: { rows: { cells: (CellLike | null)[] }[] } }) | undefined;
  return (tablix?.body.rows[row]?.cells ?? [])
    .map((cell) => cell?.content?.paragraphs?.[0]?.runs[0]?.value)
    .filter((value): value is string => typeof value === 'string');
}

test('grupos con hijos: extender, quitar y el menú contextual de la fila (con undo)', async () => {
  await selectItemViaPalette('LinesTable');
  const rowsBefore = await tablixRowCount('LinesTable');
  await expect
    .poll(() => memberExpression('LinesTable', 'row', [2]))
    .toBe('=Fields!LineNo_Line.Value');
  await expect.poll(() => memberChildCount('LinesTable', 'row', [2])).toBe(2);

  await page.getByRole('button', { name: 'Añadir la fila 2 al grupo' }).click();
  await expect.poll(() => memberChildCount('LinesTable', 'row', [1])).toBe(3);
  await expect
    .poll(() => memberExpression('LinesTable', 'row', [1]))
    .toBe('=Fields!LineNo_Line.Value');
  expect(await tablixRowCount('LinesTable')).toBe(rowsBefore);
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberChildCount('LinesTable', 'row', [2])).toBe(2);

  await page.getByRole('button', { name: 'Quitar grupo' }).click();
  await expect.poll(() => memberExpression('LinesTable', 'row', [2])).toBeUndefined();
  await expect.poll(() => memberChildCount('LinesTable', 'row', [2])).toBe(0);
  expect(await tablixRowCount('LinesTable')).toBe(rowsBefore);
  await expect(page.getByRole('button', { name: 'Seleccionar fila 3' })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(() => memberExpression('LinesTable', 'row', [2]))
    .toBe('=Fields!LineNo_Line.Value');
  await expect.poll(() => memberChildCount('LinesTable', 'row', [2])).toBe(2);

  const proj = await projection();
  const tablix = findItem(proj.page.body.items, 'LinesTable2') as
    (ItemLike & { body: { rows: { cells: (CellLike | null)[] }[] } }) | undefined;
  const content = tablix?.body.rows[2]?.cells
    .map((cell) => cell?.content)
    .find((entry): entry is ItemLike => Boolean(entry));
  expect(content).toBeTruthy();
  const point = await nodeCenter(content!.id);
  expect(point).not.toBeNull();
  const rows2Before = await tablixRowCount('LinesTable2');

  await page.mouse.click(point!.x, point!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar fila o columna' }).click();
  await page.getByRole('menuitem', { name: 'Fuera del grupo: fila encima' }).click();
  await expect.poll(() => tablixRowCount('LinesTable2')).toBe(rows2Before + 1);
  await expect.poll(() => memberExpression('LinesTable2', 'row', [2])).toBeUndefined();
  await expect
    .poll(() => memberExpression('LinesTable2', 'row', [3]))
    .toBe('=Fields!LineNo_Line.Value');
  await page.keyboard.press('Control+z');
  await expect
    .poll(() => memberExpression('LinesTable2', 'row', [2]))
    .toBe('=Fields!LineNo_Line.Value');

  const lastContent = tablix?.body.rows[3]?.cells
    .map((cell) => cell?.content)
    .find((entry): entry is ItemLike => Boolean(entry));
  expect(lastContent).toBeTruthy();
  const lastPoint = await nodeCenter(lastContent!.id);
  await page.mouse.click(lastPoint!.x, lastPoint!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Insertar fila o columna' }).click();
  await page.getByRole('menuitem', { name: 'Dentro del grupo: fila debajo' }).click();
  await expect.poll(() => memberChildCount('LinesTable2', 'row', [2])).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberChildCount('LinesTable2', 'row', [2])).toBe(2);

  const again = await nodeCenter(content!.id);
  await page.mouse.click(again!.x, again!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Propiedades del grupo…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Propiedades del grupo · LineNo' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();

  const totalPoint = await nodeCenter(content!.id);
  await page.mouse.click(totalPoint!.x, totalPoint!.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Total del grupo' }).click();
  await page.getByRole('menuitem', { name: 'Fila de total debajo' }).click();
  await expect.poll(() => tablixRowCount('LinesTable2')).toBe(rows2Before + 1);
  const values = await rowRunValues('LinesTable2', 4);
  expect(values).toContain('=Sum(Fields!BTCQuantity.Value, "LineNo2")');
  expect(values).toContain('=Sum(Fields!LineAmount_Line.Value, "LineNo2")');
  expect(values).toContain('=First(Fields!UnitPrice.Value, "LineNo2")');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
});

test('los grupos de columna se crean y extienden desde la estructura (con undo)', async () => {
  await selectItemViaPalette('Tablix3');
  const columnsBefore = await tablixColumnCount('Tablix3');

  await page.getByRole('button', { name: 'Agrupar la columna 2…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Agrupar la columna 2' });
  const editor = dialog.locator('.monaco-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.type('=Fields!DocumentNo.Value');
  await dialog.getByRole('button', { name: 'Aplicar' }).click();
  await expect(dialog).toBeHidden();

  await expect
    .poll(() => memberExpression('Tablix3', 'column', [1]))
    .toBe('=Fields!DocumentNo.Value');
  expect(await tablixColumnCount('Tablix3')).toBe(columnsBefore);
  await expect(page.getByRole('button', { name: 'Propiedades del grupo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seleccionar columna 2' })).toBeVisible();

  await page.getByRole('button', { name: 'Añadir la columna 3 al grupo' }).click();
  await expect.poll(() => memberChildCount('Tablix3', 'column', [1])).toBe(2);
  expect(await tablixColumnCount('Tablix3')).toBe(columnsBefore);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberChildCount('Tablix3', 'column', [1])).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => memberExpression('Tablix3', 'column', [1])).toBeUndefined();
  expect(await tablixColumnCount('Tablix3')).toBe(columnsBefore);
});

const PX_PER_CM = 96 / 2.54;

function lengthToCm(length: { value: number; unit: string } | undefined): number {
  if (!length) return 0;
  if (length.unit === 'mm') return length.value / 10;
  if (length.unit === 'in') return length.value * 2.54;
  if (length.unit === 'pt') return (length.value * 2.54) / 72;
  return length.value;
}

function snapCm(value: number): number {
  return Math.round(value * 10) / 10;
}

function contentRightCm(proj: Projection): number {
  const right = (item: {
    left?: { value: number; unit: string };
    width?: { value: number; unit: string };
  }): number => lengthToCm(item.left) + lengthToCm(item.width);
  return Math.max(
    ...[...proj.page.header.items, ...proj.page.body.items, ...proj.page.footer.items].map(right),
  );
}

async function stageZoom(): Promise<number> {
  return page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      scaleX(): number;
    } | null;
    return stage?.scaleX() ?? 1;
  });
}

async function pageZonePoint(zone: string): Promise<{ x: number; y: number }> {
  return page.evaluate((name) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      container(): HTMLElement;
      scaleX(): number;
      getIntersection(pos: { x: number; y: number }): { name(): string } | null;
      findOne(predicate: (node: { name: () => string }) => boolean): {
        getAbsolutePosition(): { x: number; y: number };
        width(): number;
        height(): number;
        name(): string;
      } | null;
    } | null;
    if (!stage) throw new Error('sin stage');
    const node = stage.findOne((candidate) => candidate.name() === `page-resize-${name}`);
    if (!node) throw new Error(`sin zona de página '${name}'`);
    const scale = stage.scaleX();

    const freePoint = (): { x: number; y: number } => {
      const abs = node.getAbsolutePosition();
      const width = node.width() * scale;
      const height = node.height() * scale;
      const vertical = name === 'section';
      const samples = 40;
      for (let index = 0; index < samples; index += 1) {
        const t = vertical ? 1 - (index + 0.5) / samples : (index + 0.5) / samples;
        const x = abs.x + (vertical ? width / 2 : width * t);
        const y = abs.y + (vertical ? height * t : height / 2);
        const hit = stage.getIntersection({ x, y });
        if (!hit || hit === node) {
          const rect = stage.container().getBoundingClientRect();
          return { x: rect.left + x, y: rect.top + y };
        }
      }
      const rect = stage.container().getBoundingClientRect();
      return {
        x: rect.left + abs.x + width / 2,
        y: rect.top + abs.y + height / 2,
      };
    };

    let point = freePoint();
    if (
      point.x < 60 ||
      point.y < 60 ||
      point.x > window.innerWidth - 60 ||
      point.y > window.innerHeight - 60
    ) {
      const scroll = document.querySelector('div.overflow-auto');
      scroll?.scrollBy({
        left: point.x - window.innerWidth / 2,
        top: point.y - window.innerHeight / 2,
      });
      point = freePoint();
    }
    return point;
  }, zone);
}

async function pageResizePreview(): Promise<string | null> {
  return page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(predicate: (node: { name: () => string }) => boolean): {
        getAttr(name: string): unknown;
        text?: () => string;
      } | null;
    } | null;
    const group = stage?.findOne((candidate) => candidate.name() === 'page-resize-preview');
    const label = stage?.findOne((candidate) => candidate.name() === 'page-resize-label');
    const visible = (group?.getAttr('visible') as boolean | undefined) ?? false;
    return visible ? (label?.text?.() ?? null) : null;
  });
}

async function pageResizePreviewLine(): Promise<{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} | null> {
  return page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(predicate: (node: { name: () => string }) => boolean): {
        points?: () => number[];
      } | null;
    } | null;
    const line = stage?.findOne((candidate) => candidate.name() === 'page-resize-line');
    const points = line?.points?.();
    if (!points || points.length < 4) return null;
    return { x1: points[0]!, y1: points[1]!, x2: points[2]!, y2: points[3]! };
  });
}

async function pageResizeBadge(): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
} | null> {
  return page.evaluate(() => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(predicate: (node: { name: () => string }) => boolean): {
        getAttr(name: string): unknown;
      } | null;
    } | null;
    const group = stage?.findOne((candidate) => candidate.name() === 'page-resize-preview');
    const visible = (group?.getAttr('visible') as boolean | undefined) ?? false;
    if (!visible) return null;
    const badge = stage?.findOne((candidate) => candidate.name() === 'page-resize-badge');
    if (!badge) return null;
    return {
      x: badge.getAttr('x') as number,
      y: badge.getAttr('y') as number,
      width: badge.getAttr('width') as number,
      height: badge.getAttr('height') as number,
    };
  });
}

async function clickMenuItem(name: string): Promise<void> {
  const item = page.getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.dispatchEvent('click');
}

async function dragFromPoint(
  point: { x: number; y: number },
  dx: number,
  dy: number,
): Promise<{
  label: string | null;
  line: { x1: number; y1: number; x2: number; y2: number } | null;
}> {
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
  const label = await pageResizePreview();
  const line = await pageResizePreviewLine();
  await page.mouse.up();
  return { label, line };
}

test('el borde inferior del cuerpo cambia su alto con previsualización (y undo)', async () => {
  const zoom = await stageZoom();
  const page0 = await projection();
  const before = lengthToCm(page0.page.body.height);
  const point = await pageZonePoint('body');

  const { label } = await dragFromPoint(point, 0, 20);
  const expected = snapCm(before + 20 / zoom / PX_PER_CM);
  expect(label, 'la previsualización muestra el alto resultante').not.toBeNull();
  expect(Number((label ?? '').replace(' cm', ''))).toBeCloseTo(expected, 1);

  await expect
    .poll(async () => lengthToCm((await projection()).page.body.height))
    .toBeCloseTo(expected, 2);

  const contentBottom = Math.max(
    ...page0.page.body.items.map((item) => lengthToCm(item.top) + lengthToCm(item.height)),
  );
  const shrinkPoint = await pageZonePoint('body');
  const shrink = await dragFromPoint(shrinkPoint, 0, -300);
  expect(Number((shrink.label ?? '').replace(' cm', ''))).toBeCloseTo(contentBottom, 1);
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.height))
    .toBeCloseTo(contentBottom, 2);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.height))
    .toBeCloseTo(expected, 2);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.height))
    .toBeCloseTo(before, 2);
});

test('los bordes del encabezado y del pie redimensionan sus bandas (con undo)', async () => {
  const zoom = await stageZoom();
  const page0 = await projection();
  const headerBefore = lengthToCm(page0.page.header.height);
  const footerBefore = lengthToCm(page0.page.footer.height);
  const topMargin = lengthToCm(page0.page.margins.top);
  const sheetHeight = lengthToCm(page0.page.height);
  const bottomMargin = lengthToCm(page0.page.margins.bottom);
  const contentBottom = (region: 'header' | 'footer'): number =>
    Math.max(
      ...page0.page[region].items.map((item) => lengthToCm(item.top) + lengthToCm(item.height)),
    );

  const headerPoint = await pageZonePoint('header');
  const headerDrag = await dragFromPoint(headerPoint, 0, 20);
  const headerExpected = snapCm(headerBefore + 20 / zoom / PX_PER_CM);
  expect(Number((headerDrag.label ?? '').replace(' cm', ''))).toBeCloseTo(headerExpected, 1);
  expect(headerDrag.line?.y1 ?? -1).toBeCloseTo((topMargin + headerExpected) * PX_PER_CM, 1);
  await expect
    .poll(async () => lengthToCm((await projection()).page.header.height))
    .toBeCloseTo(headerExpected, 2);

  const headerMin = contentBottom('header');
  const headerShrinkPoint = await pageZonePoint('header');
  const headerShrink = await dragFromPoint(headerShrinkPoint, 0, -300);
  expect(Number((headerShrink.label ?? '').replace(' cm', ''))).toBeCloseTo(headerMin, 1);
  expect(headerShrink.line?.y1 ?? -1).toBeCloseTo((topMargin + headerMin) * PX_PER_CM, 1);
  await expect
    .poll(async () => lengthToCm((await projection()).page.header.height))
    .toBeCloseTo(headerMin, 2);

  const footerPoint = await pageZonePoint('footer');
  const footerDrag = await dragFromPoint(footerPoint, 0, -20);
  const footerExpected = snapCm(footerBefore + 20 / zoom / PX_PER_CM);
  expect(Number((footerDrag.label ?? '').replace(' cm', ''))).toBeCloseTo(footerExpected, 1);
  expect(footerDrag.line?.y1 ?? -1).toBeCloseTo(
    (sheetHeight - bottomMargin - footerExpected) * PX_PER_CM,
    1,
  );
  await expect
    .poll(async () => lengthToCm((await projection()).page.footer.height))
    .toBeCloseTo(footerExpected, 2);

  const footerMin = contentBottom('footer');
  const footerShrinkPoint = await pageZonePoint('footer');
  const footerShrink = await dragFromPoint(footerShrinkPoint, 0, 300);
  expect(Number((footerShrink.label ?? '').replace(' cm', ''))).toBeCloseTo(footerMin, 1);
  await expect
    .poll(async () => lengthToCm((await projection()).page.footer.height))
    .toBeCloseTo(footerMin, 2);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.footer.height))
    .toBeCloseTo(footerExpected, 2);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.footer.height))
    .toBeCloseTo(footerBefore, 2);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.header.height))
    .toBeCloseTo(headerExpected, 2);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.header.height))
    .toBeCloseTo(headerBefore, 2);
});

test('el borde derecho cambia el ancho de sección del informe (con undo)', async () => {
  const zoom = await stageZoom();
  const page0 = await projection();
  const before = lengthToCm(page0.page.body.width);
  const sheet = lengthToCm(page0.page.width);
  const point = await pageZonePoint('section');

  const { label } = await dragFromPoint(point, 20, 0);
  const expected = Math.min(snapCm(before + 20 / zoom / PX_PER_CM), snapCm(sheet));
  expect(label, 'la previsualización muestra el ancho resultante').not.toBeNull();
  expect(Number((label ?? '').replace(' cm', ''))).toBeCloseTo(expected, 1);

  await expect
    .poll(async () => lengthToCm((await projection()).page.body.width))
    .toBeCloseTo(expected, 2);
  const after = await projection();
  expect(lengthToCm(after.page.header.width)).toBeCloseTo(expected, 2);
  expect(lengthToCm(after.page.footer.width)).toBeCloseTo(expected, 2);

  const contentRight = contentRightCm(page0);
  const shrinkPoint = await pageZonePoint('section');
  const shrink = await dragFromPoint(shrinkPoint, -200, 0);
  expect(Number((shrink.label ?? '').replace(' cm', ''))).toBeCloseTo(contentRight, 1);
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.width))
    .toBeCloseTo(contentRight, 2);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.width))
    .toBeCloseTo(expected, 2);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.body.width))
    .toBeCloseTo(before, 2);
});

test('los márgenes se arrastran desde la regla (previsualización junto a la línea, con undo)', async () => {
  const zoom = await stageZoom();
  const before = lengthToCm((await projection()).page.margins.left);
  const marker = page.getByRole('slider', { name: 'Margen izquierdo' });
  await marker.scrollIntoViewIfNeeded();
  await waitCanvasScrollSettled();
  const box = (await marker.boundingBox())!;
  expect(box).not.toBeNull();

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2, { steps: 8 });
  const label = await pageResizePreview();
  expect(label, 'la previsualización muestra el margen resultante').not.toBeNull();
  expect(label, 'la etiqueta es solo el tamaño, sin el nombre').not.toContain('Margen');
  const expected = snapCm(before + 20 / zoom / PX_PER_CM);
  expect(Number((label ?? '').replace(' cm', ''))).toBeCloseTo(expected, 2);
  const line = await pageResizePreviewLine();
  const badge = await pageResizeBadge();
  expect(line).not.toBeNull();
  expect(line!.x1).toBeCloseTo(expected * PX_PER_CM, 2);
  expect(line!.x1).toBeCloseTo(line!.x2, 5);
  expect(badge).not.toBeNull();
  expect(badge!.x).toBeGreaterThan(line!.x1);
  expect(badge!.x - line!.x1).toBeLessThanOrEqual(24 / zoom);
  expect(badge!.y).toBeLessThanOrEqual(24 / zoom);
  expect(badge!.width * zoom).toBeGreaterThanOrEqual(73);
  await page.mouse.up();

  await expect
    .poll(async () => lengthToCm((await projection()).page.margins.left))
    .toBeCloseTo(expected, 2);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.margins.left))
    .toBeCloseTo(before, 2);

  const topBefore = lengthToCm((await projection()).page.margins.top);
  const topMarker = page.getByRole('slider', { name: 'Margen superior' });
  await topMarker.scrollIntoViewIfNeeded();
  await waitCanvasScrollSettled();
  const topBox = (await topMarker.boundingBox())!;
  await page.mouse.move(topBox.x + topBox.width / 2, topBox.y + topBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(topBox.x + topBox.width / 2, topBox.y + topBox.height / 2 + 80, {
    steps: 8,
  });
  const topLabel = await pageResizePreview();
  const topLine = await pageResizePreviewLine();
  const topBadge = await pageResizeBadge();
  const topExpected = snapCm(topBefore + 80 / zoom / PX_PER_CM);
  expect(topLabel).not.toContain('Margen');
  expect(Number((topLabel ?? '').replace(' cm', ''))).toBeCloseTo(topExpected, 2);
  expect(topLine).not.toBeNull();
  expect(topLine!.y1).toBeCloseTo(topExpected * PX_PER_CM, 2);
  expect(topLine!.y1).toBeCloseTo(topLine!.y2, 5);
  expect(topBadge).not.toBeNull();
  expect(topBadge!.y + topBadge!.height).toBeLessThanOrEqual(topLine!.y1);
  expect(topLine!.y1 - (topBadge!.y + topBadge!.height)).toBeLessThanOrEqual(24 / zoom);
  await page.mouse.up();

  await expect
    .poll(async () => lengthToCm((await projection()).page.margins.top))
    .toBeCloseTo(topExpected, 2);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => lengthToCm((await projection()).page.margins.top))
    .toBeCloseTo(topBefore, 2);
});

test('la regla marca el área imprimible y las bandas de encabezado y pie', async () => {
  const zoom = await stageZoom();
  const proj = await projection();
  const headerCm = lengthToCm(proj.page.header.height);

  await expect(page.getByTitle('Área imprimible')).toHaveCount(2);

  const header = page.getByTitle('Encabezado', { exact: true });
  await expect(header).toHaveCount(1);
  const box = (await header.boundingBox())!;
  expect(box).not.toBeNull();
  const expectedPx = headerCm * zoom * PX_PER_CM;
  expect(Math.abs(box.height - expectedPx)).toBeLessThan(2);

  await expect(page.getByTitle('Pie', { exact: true })).toHaveCount(1);
});

async function stageWidth(): Promise<number> {
  return page.evaluate(() =>
    ((window as never as Record<string, unknown>)['__rdlcStage'] as { width(): number }).width(),
  );
}

async function canvasAvailableWidth(): Promise<number> {
  return page.evaluate(() => {
    const scroller = document.querySelector('canvas')?.closest('.overflow-auto');
    return scroller instanceof HTMLElement ? scroller.clientWidth - 24 * 2 - 20 : 0;
  });
}

test('el zoom tiene presets, «ajustar al ancho» y atajos', async () => {
  const a4Px = (21 * 96) / 2.54;

  await page.getByRole('button', { name: /^Zoom:/ }).click();
  await page.getByRole('menuitem', { name: 'Tamaño real (100 %)' }).click();
  await expect.poll(stageWidth).toBeCloseTo(a4Px, 0);

  await page.keyboard.press('Control+1');
  const available = await canvasAvailableWidth();
  expect(available).toBeGreaterThan(200);
  expect(await stageWidth()).toBeGreaterThan(available - 2);
  expect(await stageWidth()).toBeLessThan(available + 2);

  await page.keyboard.press('Control+0');
  await expect.poll(stageWidth).toBeCloseTo(a4Px, 0);

  await page.getByRole('button', { name: /^Zoom:/ }).click();
  await page.getByRole('menuitem', { name: '50 %', exact: true }).click();
  await expect.poll(stageWidth).toBeCloseTo(a4Px * 0.5, 0);

  await page.keyboard.press('Control+0');
  for (let step = 0; step < 4; step += 1) {
    await page.getByRole('button', { name: 'Reducir zoom' }).click();
  }
  await expect.poll(stageWidth).toBeCloseTo(a4Px * 0.6, 0);
});

test('la toolbar alterna el modo oscuro (blanco y negro)', async () => {
  const html = page.locator('html');
  await expect(html).not.toHaveClass(/dark/);

  await page.getByRole('button', { name: 'Modo oscuro' }).click();
  await expect(html).toHaveClass(/dark/);
  await expect
    .poll(() =>
      page.evaluate(
        () => getComputedStyle(document.querySelector('.canvas-dots')!).backgroundColor,
      ),
    )
    .toBe('rgb(16, 16, 21)');

  await page.getByRole('button', { name: 'Modo claro' }).click();
  await expect(html).not.toHaveClass(/dark/);
});

test('Jerarquía y breadcrumb navegan por los contenedores', async () => {
  await selectItemViaPalette('Textbox4');

  const crumbs = page.getByRole('navigation', { name: 'Ruta del elemento seleccionado' });
  await expect(crumbs).toContainText('Encabezado');
  await expect(crumbs).toContainText('Rectangle1');
  await crumbs.getByRole('button', { name: 'Rectangle1' }).click();
  await expect.poll(selectedId).toBe('Rectangle1');

  await page.getByRole('button', { name: 'Jerarquía' }).click();
  const tree = page.getByRole('tree', { name: 'Jerarquía del informe' });
  await expect(tree).toBeVisible();
  await page.getByRole('textbox', { name: 'Buscar en la jerarquía' }).fill('Textbox4');
  await expect(tree.getByText('Sin resultados.')).toHaveCount(0);
  await tree.locator('button', { hasText: 'Textbox4' }).first().click();
  await expect.poll(selectedId).toBe('Textbox4');
});

test('el lote compara el estilo efectivo (Arial/Visible/8pt) sin declararlo en el item', async () => {
  await selectItemViaPalette('Textbox93');
  const center = await nodeCenter('Textbox95');
  expect(center).not.toBeNull();
  await page.keyboard.down('Control');
  await page.mouse.click(center!.x, center!.y);
  await page.keyboard.up('Control');

  const panel = page.getByTestId('multi-selection-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('2 elementos');
  await expect(page.getByLabel('Fuente de la selección')).toHaveValue('Arial');
  await expect(page.getByLabel('Tamaño de la selección (pt)', { exact: true })).toHaveValue('8');
  await expect(page.getByLabel('Visibilidad de la selección')).toHaveValue('visible');

  const leftBorder = panel.getByLabel('Borde izquierdo: estilo');
  await expect(leftBorder).toHaveValue('');
  await leftBorder.selectOption('Solid');
  await expect.poll(async () => (await itemBorderSide('Textbox93', 'left'))?.style).toBe('Solid');
  await expect.poll(async () => (await itemBorderSide('Textbox95', 'left'))?.style).toBe('Solid');

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await itemBorderSide('Textbox95', 'left'))?.style).toBe('None');
});

test('multiselección: Ctrl+click, alinear en lote y un solo undo', async () => {
  await selectItemViaPalette('Textbox4');
  const center = await nodeCenter('Textbox17');
  expect(center).not.toBeNull();
  await page.keyboard.down('Control');
  await page.mouse.click(center!.x, center!.y);
  await page.keyboard.up('Control');

  const panel = page.getByTestId('multi-selection-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('2 elementos');

  const before4 = await itemLocation('Textbox4');
  const before17 = await itemLocation('Textbox17');
  expect(before4).toBeDefined();
  expect(before17).toBeDefined();
  const minLeft = Math.min(before4!.left, before17!.left);

  await panel.getByRole('button', { name: 'Alinear a la izquierda' }).click();
  await expect.poll(async () => (await itemLocation('Textbox4'))?.left).toBeCloseTo(minLeft, 3);
  await expect.poll(async () => (await itemLocation('Textbox17'))?.left).toBeCloseTo(minLeft, 3);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await itemLocation('Textbox4'))?.left)
    .toBeCloseTo(before4!.left, 3);
  await expect
    .poll(async () => (await itemLocation('Textbox17'))?.left)
    .toBeCloseTo(before17!.left, 3);
});

test('multiselección: arrastrar y mover con flechas desplaza todos; suprimir borra todos', async () => {
  await selectItemViaPalette('Textbox4');
  const grab17 = await nodeCenter('Textbox17', 0.25, 0.5);
  await page.keyboard.down('Control');
  await page.mouse.click(grab17!.x, grab17!.y);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('multi-selection-panel')).toContainText('2 elementos');

  const before4 = await itemLocation('Textbox4');
  const before17 = await itemLocation('Textbox17');

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await itemLocation('Textbox4'))!.left - before4!.left)
    .toBeGreaterThan(0);
  const d4 = (await itemLocation('Textbox4'))!.left - before4!.left;
  await expect
    .poll(async () => (await itemLocation('Textbox17'))!.left - before17!.left)
    .toBeCloseTo(d4, 3);

  const mid4 = await itemLocation('Textbox4');
  const mid17 = await itemLocation('Textbox17');
  const start = await nodeCenter('Textbox17', 0.25, 0.5);
  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  await page.mouse.move(start!.x, start!.y - 24, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => mid17!.top - (await itemLocation('Textbox17'))!.top)
    .toBeGreaterThan(0.3);
  const up17 = mid17!.top - (await itemLocation('Textbox17'))!.top;
  await expect
    .poll(async () => mid4!.top - (await itemLocation('Textbox4'))!.top)
    .toBeCloseTo(up17, 2);
  await expect(page.getByTestId('multi-selection-panel')).toContainText('2 elementos');

  await page.keyboard.press('Delete');
  await expect.poll(async () => itemLocation('Textbox4')).toBeUndefined();
  await expect.poll(async () => itemLocation('Textbox17')).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => itemLocation('Textbox4')).toBeDefined();
  await expect.poll(async () => itemLocation('Textbox17')).toBeDefined();
});

async function seHandleState(
  id: string,
): Promise<{ x: number; y: number; offCorner: number } | null> {
  return page.evaluate((nodeId) => {
    const stage = (window as never as Record<string, unknown>)['__rdlcStage'] as {
      findOne(selector: (node: KonvaLike) => boolean): KonvaLike | undefined;
      container(): HTMLElement;
      scaleX(): number;
      x(): number;
      y(): number;
    };
    const handle = stage.findOne((candidate) => candidate.name() === 'handle-se');
    const item = stage.findOne((candidate) => candidate.id() === nodeId);
    const box = item?.findOne?.((candidate) => candidate.name() === 'item-box');
    if (!handle || !box) return null;
    const handleRect = handle.getClientRect({ relativeTo: stage as unknown as never });
    const boxRect = box.getClientRect({ relativeTo: stage as unknown as never });
    const zoom = stage.scaleX();
    const centerX = handleRect.x + handleRect.width / 2;
    const centerY = handleRect.y + handleRect.height / 2;
    const container = stage.container().getBoundingClientRect();
    return {
      x: container.left + stage.x() + centerX * zoom,
      y: container.top + stage.y() + centerY * zoom,
      offCorner:
        Math.hypot(centerX - (boxRect.x + boxRect.width), centerY - (boxRect.y + boxRect.height)) *
        zoom,
    };
  }, id);
}

test('un tirador frenado por el rectángulo padre vuelve al marco al soltar', async () => {
  await selectItemViaPalette('Textbox4');
  const parent = await itemSize('Rectangle1');
  const start = await itemLocation('Textbox4');
  expect(parent).toBeDefined();
  expect(start).toBeDefined();
  const maxWidth = parent!.width - start!.left;
  const maxHeight = parent!.height - start!.top;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await expect
      .poll(async () => (await seHandleState('Textbox4'))?.offCorner ?? Infinity)
      .toBeLessThan(2);
    const handle = (await seHandleState('Textbox4'))!;
    const corner = (await nodeCenter('Rectangle1', 1, 1))!;
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(corner.x + 40, corner.y + 40, { steps: 12 });
    await page.mouse.up();

    await expect.poll(async () => (await itemSize('Textbox4'))!.width).toBeCloseTo(maxWidth, 3);
    await expect.poll(async () => (await itemSize('Textbox4'))!.height).toBeCloseTo(maxHeight, 3);
    await expect
      .poll(async () => (await seHandleState('Textbox4'))?.offCorner ?? Infinity, {
        message: `intento ${attempt + 1}: el tirador SE debe volver a la esquina del marco`,
      })
      .toBeLessThan(2);
  }
});

test('multiselección: los tiradores escalan todo el bloque y un undo lo revierte', async () => {
  await selectItemViaPalette('Textbox4');
  const single = await resizeHandle();
  expect(single).not.toBeNull();

  const grab17 = await nodeCenter('Textbox17', 0.25, 0.5);
  await page.keyboard.down('Control');
  await page.mouse.click(grab17!.x, grab17!.y);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('multi-selection-panel')).toContainText('2 elementos');

  const handleX = async (): Promise<number> => (await resizeHandle())?.x ?? single!.x;
  await expect
    .poll(handleX, { message: 'el marco del bloque debe medir los dos elementos' })
    .toBeGreaterThan(single!.x + 20);

  const before4 = await itemSize('Textbox4');
  const before17 = await itemSize('Textbox17');
  expect(before4).toBeDefined();
  expect(before17).toBeDefined();

  const handle = (await resizeHandle())!;
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 40, handle.y + 12, { steps: 12 });
  await page.mouse.up();

  await expect
    .poll(async () => (await itemSize('Textbox4'))!.width, { message: 'Textbox4 debe crecer' })
    .toBeGreaterThan(before4!.width);
  await expect
    .poll(async () => (await itemSize('Textbox17'))!.width, { message: 'Textbox17 debe crecer' })
    .toBeGreaterThan(before17!.width);

  const after4 = (await itemSize('Textbox4'))!;
  const after17 = (await itemSize('Textbox17'))!;
  expect(after4.height).toBeGreaterThan(before4!.height);
  expect(after4.width / before4!.width).toBeCloseTo(after17.width / before17!.width, 2);
  expect(after4.height / before4!.height).toBeCloseTo(after17.height / before17!.height, 2);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await itemSize('Textbox4'))!.width).toBeCloseTo(before4!.width, 3);
  await expect
    .poll(async () => (await itemSize('Textbox17'))!.width)
    .toBeCloseTo(before17!.width, 3);
  await expect
    .poll(async () => (await itemSize('Textbox4'))!.height)
    .toBeCloseTo(before4!.height, 3);
  await expect
    .poll(async () => (await itemSize('Textbox17'))!.height)
    .toBeCloseTo(before17!.height, 3);
});
