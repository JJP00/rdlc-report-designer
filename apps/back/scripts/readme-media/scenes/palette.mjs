import { pause, press, record, type } from '../lib.mjs';

const TARGET = 'LinesTable2';

export default async function palette(ctx) {
  const { page } = ctx;
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await page.waitForTimeout(200);
  }
  await page.mouse.click(1000, 140);
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.waitForTimeout(600);

  const clip = { x: 160, y: 110, width: 960, height: 760 };
  await record(
    ctx,
    'palette',
    clip,
    async () => {
      await press(ctx, 'Control+k', { after: 500 });
      await type(ctx, 'lines');
      await pause(ctx, 1200);
      for (let step = 0; step < 12; step++) {
        const current = await page
          .locator('[cmdk-item][data-selected="true"]')
          .first()
          .textContent();
        if (current?.trim().startsWith(TARGET)) break;
        await press(ctx, 'ArrowDown', { after: 260 });
      }
      await pause(ctx, 400);
      await press(ctx, 'Enter', { show: true, after: 1500 });
    },
    { cursor: false },
  );
}
