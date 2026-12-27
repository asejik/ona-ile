import { expect, test } from '@playwright/test';
import { startGame } from './play';

// Game logic is the same at any screen size, and the 3D game is slow to test without a GPU: desktop only.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');

// GERI-1: the Geri-Alimi underpass. Airport Road's half towards the city leaves the ground at about (-4500, -2546)
// and passes under the roundabout; its other half comes back up at about (-4508, -2539).
const RAMP = { x: -4505.7, y: -2555.5, h: 0.857 };
const RING = { x: -4445, y: -2453, h: -0.95 };

test('the keke drives down into the underpass, and over it on the roundabout (GERI-1)', async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await startGame(page);

  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [RAMP] as const);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.__ona.level)).toBe(0);
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => page.evaluate(() => window.__ona.level), { timeout: 120_000 }).toBe(1);
  await page.keyboard.up('ArrowUp');
  await expect.poll(() => page.evaluate(() => window.__ona.road)).toBe('Airport Road');
  await page.screenshot({ path: `test-results/underpass-below-${info.project.name}.png` });

  // On the roundabout's bridge, right over the road below: the keke stays on the ground.
  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [RING] as const);
  await page.waitForTimeout(3000);
  await page.keyboard.down('ArrowUp');
  const levels = new Set<number | undefined>();
  await expect
    .poll(
      async () => {
        const [x, level] = await page.evaluate(() => [window.__ona.player!.x, window.__ona.level] as const);
        levels.add(level);
        return x;
      },
      { timeout: 120_000 },
    )
    .toBeGreaterThan(-4432);
  await page.keyboard.up('ArrowUp');
  expect([...levels]).toEqual([0]);
  await page.screenshot({ path: `test-results/underpass-over-${info.project.name}.png` });
});
