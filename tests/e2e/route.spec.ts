import { expect, test, type Page } from '@playwright/test';
import { startGame } from './play';

// R5: the minimap and the full map show the way by road, to the nearest passenger and then to the drop-off.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');
test.setTimeout(180_000);

/** Pixels of the --route green (#36D07A) on a canvas. */
const green = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4)
      if (Math.abs(d[i]! - 0x36) < 12 && Math.abs(d[i + 1]! - 0xd0) < 12 && Math.abs(d[i + 2]! - 0x7a) < 12)
        n++;
    return n;
  }, selector);

const route = (page: Page) => page.evaluate(() => window.__ona.game!.route);

test('the maps show the way to the nearest passenger, then to the drop-off (R5)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startGame(page);

  // No one aboard: the route leads to the waiting passenger nearest by road.
  await expect.poll(() => route(page).then((r) => r !== null), { timeout: 20_000 }).toBe(true);
  const toPax = (await route(page))!;
  const offers = await page.evaluate(() => window.__ona.game!.offers);
  const [ex, ey] = toPax.pts.at(-1)!;
  const nearest = offers.reduce((a, b) =>
    Math.hypot(a.stopX - ex, a.stopY - ey) < Math.hypot(b.stopX - ex, b.stopY - ey) ? a : b,
  );
  expect(Math.hypot(nearest.stopX - ex, nearest.stopY - ey)).toBeLessThan(15);
  // Drawn on the minimap (the drop-off pin, the only other green, isn't there yet).
  await expect.poll(() => green(page, '#minimap'), { timeout: 20_000 }).toBeGreaterThan(30);

  await page.locator('#mapBtn').click();
  await expect(page.locator('#fullmap')).toBeVisible();
  await expect(page.locator('#fullmap').getByRole('list', { name: 'Map key' })).toContainText('Route');
  await expect.poll(() => green(page, '#fullmap canvas'), { timeout: 20_000 }).toBeGreaterThan(100);
  await page.screenshot({ path: 'test-results/route-to-passenger.png' });
  await page.locator('#fullmap').getByRole('button', { name: 'Close the map' }).click();

  // Pick the passenger up: the route now leads to the drop-off, as long as the tracker says.
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x!, y!), [nearest.stopX, nearest.stopY]);
  const card = page.locator('#dialog');
  await expect(card).toContainText(nearest.pax);
  await card.getByRole('button', { name: /^Accept/ }).click();
  const trip = (await page.evaluate(() => window.__ona.game!.trip))!;
  await expect
    .poll(
      async () => {
        const r = await route(page);
        if (!r) return Infinity;
        const [x, y] = r.pts.at(-1)!;
        return Math.hypot(trip.toX - x, trip.toY - y);
      },
      { timeout: 10_000 },
    )
    .toBeLessThan(15);
  // The tracker is redrawn a moment after the route changes.
  await expect(page.locator('#tracker [data-line="ride"]')).toContainText(`to ${trip.to}`);
  const toDrop = (await route(page))!;
  const metres = Number(
    (await page.locator('#tracker [data-line="ride"]').textContent())!
      .match(/([\d,]+) m/)![1]!
      .replace(',', ''),
  );
  expect(Math.abs(metres - toDrop.len)).toBeLessThan(60);

  await page.locator('#mapBtn').click();
  await expect.poll(() => green(page, '#fullmap canvas'), { timeout: 20_000 }).toBeGreaterThan(100);
  await page.screenshot({ path: 'test-results/route-to-dropoff.png' });
  expect(errors).toEqual([]);
});
