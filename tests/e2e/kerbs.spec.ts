import { expect, test, type Page } from '@playwright/test';
import { startGame } from './play';

// Game logic is the same at any screen size, and the 3D game is slow to test without a GPU: desktop only.
test.skip(({ isMobile }) => isMobile, 'covered by the desktop project');

// R4: on Ibrahim Taiwo Road west of the Post Office Roundabout. A piece of its median, a piece of the side
// kerb along its south edge, and a side street that joins it from the south through an opening in that kerb
// (all from the zone build).
const MEDIAN = [213.8, 314.61, 224.53, 313.83] as const;
const KERB = [215.72, 304.46, 226.67, 303.47] as const;
const SIDE_STREET = { x: 256.6, y: 288.4, h: Math.atan2(307.2 - 280.6, 261.9 - 254.4) };
const KEKE_RADIUS = 1.15;

/** Starts `off` metres to the right of a piece's middle, aimed `turn` radians to the left of its direction. */
function aimAt([x0, y0, x1, y1]: readonly number[], off: number, turn: number) {
  const len = Math.hypot(x1! - x0!, y1! - y0!);
  const [ux, uy] = [(x1! - x0!) / len, (y1! - y0!) / len];
  const [mx, my] = [(x0! + x1!) / 2, (y0! + y1!) / 2];
  return {
    start: { x: mx + uy * off - ux * off, y: my - ux * off - uy * off, h: Math.atan2(uy, ux) + turn },
    /** Distance of (x, y) to the left of the piece's line (negative on the right). */
    side: { mx, my, ux, uy },
  };
}

type Line = { mx: number; my: number; ux: number; uy: number };

/** The keke's distance to the left of a piece's line (negative on the right). */
const sideOf = (page: Page, line: Line) =>
  page.evaluate(({ mx, my, ux, uy }) => {
    const p = window.__ona.player!;
    return (p.x - mx) * -uy + (p.y - my) * ux;
  }, line);

/**
 * Drives forward until the keke is within `near` metres of the line (it is slow to test without a GPU, so
 * this waits on where it is, not on a clock), then keeps pushing against what stops it for a while longer.
 * Returns every distance seen.
 */
async function driveInto(page: Page, line: Line, near: number): Promise<number[]> {
  const seen: number[] = [];
  await page.keyboard.down('ArrowUp');
  await expect
    .poll(
      async () => {
        const d = await sideOf(page, line);
        seen.push(d);
        return Math.abs(d);
      },
      { timeout: 120_000 },
    )
    .toBeLessThan(near);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    seen.push(await sideOf(page, line));
  }
  await page.keyboard.up('ArrowUp');
  return seen;
}

test('kerbs keep the keke in its lane and on the road, and open where a street joins (R4)', async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await startGame(page);

  // Into the median from the right: the keke comes up against its edge and never gets across.
  const median = aimAt(MEDIAN, 6, 0.9);
  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [median.start] as const);
  await page.waitForTimeout(3000);
  const stopMedian = 1.75 / 2 + KEKE_RADIUS;
  const toMedian = await driveInto(page, median.side, stopMedian + 0.4);
  expect(Math.max(...toMedian)).toBeLessThan(-stopMedian + 0.1);
  await page.screenshot({ path: `test-results/kerbs-median-${info.project.name}.png` });

  // At the side kerb from the road (its left): the keke stays on the road side of it.
  const kerb = aimAt(KERB, -4, -0.9);
  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [kerb.start] as const);
  await page.waitForTimeout(3000);
  const stopKerb = 0.3 / 2 + KEKE_RADIUS;
  const toKerb = await driveInto(page, kerb.side, stopKerb + 0.4);
  expect(Math.min(...toKerb)).toBeGreaterThan(stopKerb - 0.1);

  // Up the side street into Ibrahim Taiwo Road: through the opening, past where the kerb runs.
  await page.evaluate(([p]) => window.__ona.game!.teleport(p!.x, p!.y, p!.h), [SIDE_STREET] as const);
  await page.waitForTimeout(3000);
  await page.keyboard.down('ArrowUp');
  await expect
    .poll(() => page.evaluate(() => window.__ona.player!.y), { timeout: 60_000 })
    .toBeGreaterThan(306);
  await page.keyboard.up('ArrowUp');
  await page.screenshot({ path: `test-results/kerbs-opening-${info.project.name}.png` });
});
