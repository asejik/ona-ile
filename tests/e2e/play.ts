import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { parseZone, type Zone } from '../../src/world/zone';

let zone: Zone | null = null;
/** The map the game loads, read from the repo the way the game reads it (its road points are packed). */
export const cityZone = (): Zone =>
  (zone ??= parseZone(JSON.parse(readFileSync('public/zones/ilorin.json', 'utf8'))));

/**
 * Loads the game, presses Start driving and taps through any intro cards, leaving the player driving.
 *
 * The game starts at the Low graphics setting unless `graphics` says otherwise: CI draws the 3D game on
 * the CPU, and Low is much quicker. Tests of the performance budget pass 'auto', the real default. A
 * setting the test changes itself is kept across reloads. `path` is the address to load.
 */
export async function startGame(
  page: Page,
  { graphics = 'low', path = '/' }: { graphics?: 'low' | 'auto'; path?: string } = {},
): Promise<void> {
  if (graphics === 'low') {
    await page.addInitScript(() => {
      const key = 'onaile.settings.v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ graphics: 'low' }));
    });
  }
  await page.goto(path);
  // The whole city takes a while to set up with software WebGL (CI).
  await page.waitForFunction(() => window.__ona?.ready === true, undefined, { timeout: 120_000 });
  await page.locator('#startBtn').click();
  // The first frame after Start can hold the page's main thread for seconds with software WebGL (CI).
  await expect.poll(() => page.evaluate(() => window.__ona.game!.started), { timeout: 30_000 }).toBe(true);
  await closeCards(page);
  // Going on to Stage 1 moves the keke across the city, and the map there may still be loading.
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#hud')).toBeVisible();
  // The ride loop runs inside game frames, and the first frames after starting can take seconds with
  // software WebGL (CI). Wait until it has run once: CORE-4 puts a passenger out on the first update.
  await expect
    .poll(() => page.evaluate(() => window.__ona.game!.offers.length), { timeout: 30_000 })
    .toBeGreaterThan(0);
}

/** Clicks the first button of each open card until none is left. */
export async function closeCards(page: Page, max = 8): Promise<void> {
  const dialog = page.locator('#dialog');
  for (let i = 0; i < max && (await dialog.isVisible()); i++) {
    await dialog.locator('button').first().click();
  }
  await expect(dialog).toBeHidden();
}
