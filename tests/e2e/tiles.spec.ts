import { expect, test } from '@playwright/test';
import { cityZone, startGame } from './play';

// Map C1: the map comes in 250 m tiles around the keke; a jump across the zone loads the tiles there.
test.setTimeout(180_000);

test('tiles load around the keke wherever it goes (Map C1)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startGame(page);

  const start = await page.evaluate(() => ({
    ...window.__ona.tiles!,
    x: window.__ona.player!.x,
    y: window.__ona.player!.y,
  }));
  expect(start.furnished).toBeGreaterThan(4);

  // Across the city: the pickup stop furthest from the start (a junction with name plates).
  const away = (s: { stopX: number; stopY: number }) => Math.hypot(s.stopX - start.x, s.stopY - start.y);
  const stop = cityZone().places!.spots.reduce((a, b) => (away(b) > away(a) ? b : a));
  const far = { x: stop.stopX, y: stop.stopY };
  expect(Math.hypot(far.x - start.x, far.y - start.y)).toBeGreaterThan(5000);
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x!, y!, 0), [far.x, far.y]);

  // The world waits until the ground there has loaded, then the new tiles are built one a frame.
  // Nothing is queued until they arrive, so wait for the tiles as well.
  await expect
    .poll(() => page.evaluate(() => window.__ona.tiles!.furnished), { timeout: 60_000 })
    .toBeGreaterThan(4);
  await expect.poll(() => page.evaluate(() => window.__ona.tiles!.queued), { timeout: 60_000 }).toBe(0);
  // Something solid is still solid: the signposts near here came with their tiles.
  const signs = await page.evaluate(() => window.__ona.signs!.length);
  expect(signs).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
