import { expect, test, type Page } from '@playwright/test';
import { startGame } from './play';

// The whole city, the game's map since Map C3c. It keeps the story's places, wardens and budget, the maps work
// anywhere in it, and the traffic stays around the keke. Opened with ?city, as links from before C3c still do.
test.setTimeout(240_000);

/** Distinct colours in a sample of a canvas: a drawn map has many, a blank one one or two. */
const colours = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4 * 37)
      if (d[i + 3]! > 0) seen.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
    return seen.size;
  }, selector);

test('an old ?city link opens the city with the story’s places, and its maps and traffic follow the keke', async ({
  page,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startGame(page, { path: '/?city', graphics: 'auto' });
  const name = isMobile ? 'phone' : 'desktop';

  // The story's wardens; the PRD budget at the start.
  await expect
    .poll(() => page.evaluate(() => window.__ona.wardens?.map((w) => w.name)))
    .toEqual(['Officer Biodun', 'Officer Kemi', 'Officer Musa']);
  const stats = await page.evaluate(() => window.__ona.stats!);
  expect(stats.calls).toBeGreaterThan(0);
  expect(stats.calls).toBeLessThanOrEqual(150);
  expect(stats.triangles).toBeLessThanOrEqual(300_000);

  // The full map is named for the city and zooms out until the whole city fits.
  await page.locator('#mapBtn').click();
  const map = page.locator('#fullmap');
  await expect(map.locator('#fullmapName')).toHaveText('Ilorin');
  for (let i = 0; i < 12; i++) await map.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => colours(page, '#fullmap canvas'), { timeout: 30_000 }).toBeGreaterThan(5);
  await page.screenshot({ path: `test-results/city-fullmap-${name}.png` });
  await map.getByRole('button', { name: 'Close the map' }).click();
  await expect(map).toBeHidden();

  // Far outside zone 1 (its edge is 1.3 km east of the centre): Fate Road, 2.6 km east.
  await page.evaluate(() => window.__ona.game!.teleport(2595, 1450, -0.31));
  await expect.poll(() => page.evaluate(() => window.__ona.road), { timeout: 60_000 }).toBe('Fate Road');
  // The ground there loads, and the minimap draws its roads.
  await expect
    .poll(() => page.evaluate(() => window.__ona.tiles!.furnished), { timeout: 60_000 })
    .toBeGreaterThanOrEqual(9);
  await expect.poll(() => colours(page, '#minimap'), { timeout: 30_000 }).toBeGreaterThan(8);
  // Map C3a: the city has its buildings, walls and trees out here too, and the view keeps the PRD budget.
  await expect.poll(() => page.evaluate(() => window.__ona.tiles!.queued), { timeout: 60_000 }).toBe(0);
  const far = await page.evaluate(() => window.__ona.stats!);
  expect(far.calls).toBeLessThanOrEqual(150);
  expect(far.triangles).toBeLessThanOrEqual(300_000);
  // The traffic left behind comes back around the keke, no further than the fog plus 120 m.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const p = window.__ona.player!;
          return Math.max(...window.__ona.cars!.map(([x, y]) => Math.hypot(x - p.x, y - p.y)));
        }),
      { timeout: 60_000 },
    )
    .toBeLessThan(600);
  // Map C3c: passengers wait out here too, not only in the centre (the nearest was 1.9 km away).
  const nearest = await page.evaluate(() => {
    const p = window.__ona.player!;
    return Math.min(...window.__ona.game!.offers.map((o) => Math.hypot(o.stopX - p.x, o.stopY - p.y)));
  });
  expect(nearest).toBeLessThan(1200);
  await page.screenshot({ path: `test-results/city-far-${name}.png` });
  expect(errors).toEqual([]);
});
