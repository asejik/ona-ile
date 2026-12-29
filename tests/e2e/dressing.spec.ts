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
