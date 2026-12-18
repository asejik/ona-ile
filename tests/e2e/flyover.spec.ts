import { expect, test } from '@playwright/test';
import { startGame } from './play';

// Game logic is the same at any screen size, and the 3D game is slow to test without a GPU: desktop only.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');

// R3b: the Post Office flyover. Murtala Muhammad Way's northbound half leaves the ground at about (309, 116)
// and climbs over the Post Office Roundabout. Beside it, the ground road runs north alongside the ramp into
// the roundabout under the deck. R4: the keke starts in the middle of its lane, 2.5 m right of the half's
// centre line, clear of the median between the two halves.
const RAMP = { x: 311.8, y: 115.2, h: 1.414 };
const BESIDE = { x: 341.5, y: 215.2, h: 1.352 };

test('the keke drives up the flyover onto its deck, and under it on the ground (R3b)', async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await startGame(page);

  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [RAMP] as const);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.__ona.level)).toBe(0);
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => page.evaluate(() => window.__ona.level), { timeout: 120_000 }).toBe(1);
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowUp');
  await page.screenshot({ path: `test-results/flyover-deck-${info.project.name}.png` });
  // Up on the deck: well above the ground, still on Murtala Muhammad Way.
  const up = await page.evaluate(() => {
    const p = window.__ona.player!;
    return { y: p.y, road: window.__ona.road };
  });
  expect(up.y).toBeGreaterThan(170);
  await expect.poll(() => page.evaluate(() => window.__ona.road)).toBe('Murtala Muhammad Way');

  // Beside the ramp, on the ground: the keke stays on the ground all the way, and nothing of the ramp is in
  // its way into the roundabout under the deck.
  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [BESIDE] as const);
  await page.waitForTimeout(3000);
  await page.keyboard.down('ArrowUp');
  const levels = new Set<number | undefined>();
  await expect
    .poll(
      async () => {
        const [y, level] = await page.evaluate(() => [window.__ona.player!.y, window.__ona.level] as const);
        levels.add(level);
        return y;
      },
      { timeout: 120_000 },
    )
    .toBeGreaterThan(265);
  await page.keyboard.up('ArrowUp');
  expect([...levels]).toEqual([0]);
  await page.screenshot({ path: `test-results/flyover-under-${info.project.name}.png` });
});
