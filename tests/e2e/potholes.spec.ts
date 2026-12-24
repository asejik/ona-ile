import { expect, test } from '@playwright/test';
import { cityZone, startGame } from './play';

// Game logic is the same at any screen size, and the 3D game is slow to test without a GPU: desktop only.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');

test('potholes are visible on the road, slow the keke and wear it a little (REAL-5)', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await startGame(page);
  const holes = await page.evaluate(() => window.__ona.potholes!);
  expect(holes.length).toBeGreaterThan(50);

  // A deep pothole, and the direction of the road it lies on (from the zone file's nearest segment).
  const [hx, hy] = holes.find((h) => h[3] === 1)!;
  const zone = cityZone();
  let best = Infinity;
  let heading = 0;
  for (const r of zone.roads)
    for (let k = 1; k < r.p.length; k++) {
      const [ax, ay] = zone.nodes[r.p[k - 1]!]!;
      const [bx, by] = zone.nodes[r.p[k]!]!;
      const ex = bx - ax;
      const ey = by - ay;
      const t = Math.max(0, Math.min(1, ((hx - ax) * ex + (hy - ay) * ey) / (ex * ex + ey * ey || 1)));
      const d = Math.hypot(hx - (ax + t * ex), hy - (ay + t * ey));
      if (d < best) {
        best = d;
        heading = Math.atan2(ey, ex);
      }
    }

  // Look at it from 14 m back along the road, for the screenshot.
  await page.evaluate(
    ([x, y, h]) => window.__ona.game!.teleport(x! - Math.cos(h!) * 14, y! - Math.sin(h!) * 14, h!),
    [hx, hy, heading],
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `test-results/potholes-${info.project.name}.png` });

  // Drive into the deep pothole at speed.
  const before = await page.evaluate(() => window.__ona.game!.damage);
  await page.evaluate(
    ([x, y, h]) => {
      window.__ona.game!.teleport(x! - Math.cos(h!) * 1.5, y! - Math.sin(h!) * 1.5, h!);
      window.__ona.player!.v = 12;
    },
    [hx, hy, heading],
  );
  await expect
    .poll(() => page.evaluate(() => window.__ona.game!.damage), { timeout: 20_000 })
    .toBeGreaterThan(before);
  // The deep pothole cut the speed well below the 12 m/s it was going.
  expect(await page.evaluate(() => Math.abs(window.__ona.player!.v))).toBeLessThan(8);
});
