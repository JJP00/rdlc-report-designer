import { around, clickLocator, moveTo, pause, press, record, type } from '../lib.mjs';

export default async function expression(ctx) {
  const { page } = ctx;
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(400);
  await page.keyboard.type('Tablix4');
  await page.waitForTimeout(500);
  await page
    .getByRole('option')
    .filter({ hasText: /^Tablix4/ })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page.getByTitle('Expression editor (with line numbers)').last().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.waitForTimeout(1000);

  const box = await dialog.boundingBox();
  const clip = around([box], 16);
  const park = { x: box.x + box.width * 0.82, y: box.y + box.height * 0.72 };
  const editor = dialog.locator('.monaco-editor .view-lines').first();
  await record(ctx, 'expression-editor', clip, async () => {
    await pause(ctx, 500);
    await clickLocator(ctx, editor, { fx: 0.97, fy: 0.5 });
    await press(ctx, 'Control+End', { show: false, after: 200 });
    await press(ctx, 'Enter', { show: false, after: 300 });
    await moveTo(ctx, park.x, park.y, { duration: 350 });
    await page.keyboard.insertText('OrElse ');
    await pause(ctx, 300);
    await type(ctx, 'IsNo');
    await pause(ctx, 1500);
    await press(ctx, 'Enter', { show: true, after: 900 });
    await type(ctx, 'BTCComp');
    await pause(ctx, 1500);
    await press(ctx, 'ArrowDown', { show: false, after: 700 });
    await press(ctx, 'Enter', { show: true, after: 700 });
  });
}
