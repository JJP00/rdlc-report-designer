import { clickLocator, moveTo, pause, record, type } from '../lib.mjs';

export default async function panels(ctx) {
  const { page } = ctx;
  for (const name of ['Hierarchy', 'Variables']) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.waitForTimeout(400);
  }
  await page.mouse.move(700, 600);

  const clip = { x: 0, y: 112, width: 1120, height: 764 };
  await record(
    ctx,
    'panels',
    clip,
    async () => {
      await clickLocator(ctx, page.getByLabel('Search the hierarchy'), { duration: 700 });
      await type(ctx, 'Textbox9');
      await pause(ctx, 900);
      await clickLocator(ctx, page.getByRole('treeitem', { name: 'Textbox9', exact: true }), {
        fx: 0.3,
      });
      await pause(ctx, 1500);
      await clickLocator(ctx, page.getByLabel('Search variables'), { duration: 700 });
      await type(ctx, 'VAT');
      await pause(ctx, 800);
      await moveTo(ctx, 1088, 640, { duration: 600 });
    },
    { width: 960, cursorAt: { x: 700, y: 600 } },
  );
}
