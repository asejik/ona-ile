import { expect, test } from '@playwright/test';
import { cityZone, startGame } from './play';

// Game logic is the same at any screen size, and the 3D game is slow to test without a GPU: desktop only.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');

test('a passenger at Geri-Alimi asks for a ride somewhere else (GERI-1)', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startGame(page);

  // Nobody appears right beside the keke, so it comes to one stop from the other, across the roundabout.
  const stops = cityZone().places!.spots.filter((s) => s.hub === 'Geri-Alimi');
  expect(stops).toHaveLength(2);
  const go = (s: (typeof stops)[number]) =>
    page.evaluate(([x, y, h]) => window.__ona.game!.teleport(x!, y!, h!), [s.stopX, s.stopY, s.heading]);
  await go(stops[0]!);
  const waiting = () =>
    page.evaluate(
      ([x, y]) => window.__ona.game!.offers.some((o) => Math.hypot(o.stopX - x!, o.stopY - y!) < 1),
      [stops[1]!.stopX, stops[1]!.stopY],
    );
  await expect.poll(waiting, { timeout: 60_000 }).toBe(true);
  await page.screenshot({ path: `test-results/geri-alimi-${info.project.name}.png` });
  await go(stops[1]!);
  // Stopped beside them, they get in.
  await expect
    .poll(
      async () => {
        const ok = page.locator('#dialog button').first();
        if (await ok.isVisible()) await ok.click();
        return page.evaluate(() => window.__ona.game!.trip?.to ?? '');
      },
      { timeout: 120_000 },
    )
    .not.toBe('');
  expect(await page.evaluate(() => window.__ona.game!.trip!.to)).not.toContain('Geri-Alimi');
  expect(errors).toEqual([]);
});

test('a breakdown at Geri-Alimi is towed to the workshop there, not to the Post Office (GERI-1)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startGame(page);
  const [px, py, h] = cityZone().hubs[0]!.stops[0]!.slice(1).concat(0) as number[];
  await page.evaluate(([x, y, a]) => window.__ona.game!.teleport(x!, y!, a!), [px, py, h]);
  await page.evaluate(() => window.__ona.game!.setDamage(100));
  await page.locator('#dialog').getByRole('button', { name: "Tow it to Oga Lati's" }).click();
  await expect(page.locator('#dialog')).toContainText('Full repair');
  const [there, home] = await page.evaluate(() => {
    const p = window.__ona.player!;
    const far = (w: { stopX: number; stopY: number }) => Math.hypot(p.x - w.stopX, p.y - w.stopY);
    const [a, b] = window.__ona.game!.workshops;
    return [far(b!), far(a!)];
  });
  expect(there).toBeLessThan(1);
  expect(home).toBeGreaterThan(3000);
  // Its board and ring stand on the ground, though that ground had not loaded when the game placed them.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const p = window.__ona.player!;
        const near = window.__ona.marks!.filter((m) => Math.hypot(m.x - p.x, m.y - p.y) < 30);
        return near.map((m) => Math.round(m.up)).sort();
      }),
    )
    .toEqual([0, 0]);
  const buried = await page.evaluate(() => window.__ona.marks!.filter((m) => m.up < -0.01).length);
  expect(buried).toBe(0);
});
