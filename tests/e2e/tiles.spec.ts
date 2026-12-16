import { expect, test } from '@playwright/test';
import { startGame } from './play';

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

  // Across the zone: the road node furthest from the start that is still well inside the map (not at its edge,
  // where there are fewer tiles around).
  const far = await page.evaluate(async () => {
    const zone = await (await fetch('./zones/zone1-post-office.json')).json();
    const p = window.__ona.player!;
    const [x0, y0, x1, y1] = zone.bounds as number[];
    const inside = (n: [number, number]) =>
      n[0] > x0! + 500 && n[0] < x1! - 500 && n[1] > y0! + 500 && n[1] < y1! - 500;
    let best: [number, number] = [p.x, p.y];
    for (const n of zone.nodes as [number, number][])
      if (inside(n) && Math.hypot(n[0] - p.x, n[1] - p.y) > Math.hypot(best[0] - p.x, best[1] - p.y))
        best = n;
    return { x: best[0], y: best[1] };
  });
  expect(Math.hypot(far.x - start.x, far.y - start.y)).toBeGreaterThan(800);
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x!, y!, 0), [far.x, far.y]);

  // The world waits until the ground there has loaded, then the new tiles are built one a frame.
  await expect.poll(() => page.evaluate(() => window.__ona.tiles!.queued), { timeout: 60_000 }).toBe(0);
  const there = await page.evaluate(() => window.__ona.tiles!);
  expect(there.furnished).toBeGreaterThan(4);
  // Something solid is still solid: the signposts near here came with their tiles.
  const signs = await page.evaluate(() => window.__ona.signs!.length);
  expect(signs).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
