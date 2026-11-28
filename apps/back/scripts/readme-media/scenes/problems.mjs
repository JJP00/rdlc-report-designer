import { clickLocator, moveTo, pause, record } from '../lib.mjs';

export default async function problems(ctx) {
  const { page } = ctx;
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(500);

  const rows = page.locator('section[aria-label="Problems"] li button');
  const clip = { x: 0, y: 115, width: 1138, height: 785 };
  await record(
    ctx,
    'problems',
    clip,
    async () => {
      await pause(ctx, 300);
      await clickLocator(ctx, page.getByTitle('Show problems'), { duration: 800 });
      await pause(ctx, 900);
      await clickLocator(ctx, rows.nth(0), { fx: 0.2, duration: 700 });
      await pause(ctx, 1500);
      await clickLocator(ctx, rows.nth(3), { fx: 0.2, duration: 500 });
      await pause(ctx, 1500);
      await moveTo(ctx, 1070, 330, { duration: 600 });
    },
    { cursorAt: { x: 560, y: 420 } },
  );
}
