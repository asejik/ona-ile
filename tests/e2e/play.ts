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
 * setting the test changes itself is kept across reloads. `path` is the address to load. With `cards: 'leave'`
 * it stops at the first card instead. `before` runs once the game is ready, before Start driving is pressed.
 */
export async function startGame(
  page: Page,
  {
    graphics = 'low',
    path = '/',
    cards = 'read',
    before,
  }: {
    graphics?: 'low' | 'auto';
    path?: string;
    cards?: 'read' | 'leave';
    before?: () => Promise<void>;
  } = {},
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
  await before?.();
  await page.locator('#startBtn').click();
  // The first frame after Start can hold the page's main thread for seconds with software WebGL (CI).
  await expect.poll(() => page.evaluate(() => window.__ona.game!.started), { timeout: 30_000 }).toBe(true);
  if (cards === 'leave') return;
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

/** The whole card is on the screen with its buttons in view, and nothing in it is cut off or covered. */
export async function cardFits(page: Page): Promise<void> {
  const r = await page.evaluate(() => {
    const card = document.querySelector('.dialog-card')!;
    const box = (e: Element) => e.getBoundingClientRect();
    const c = box(card);
    const pic = box(card.querySelector('.portrait, .face')!);
    const name = box(card.querySelector('.nm')!);
    return {
      top: c.top,
      bottom: window.innerHeight - c.bottom,
      wide: card.scrollWidth - card.clientWidth,
      nameGap: name.left - pic.right,
      nameOver: c.right - name.right,
      sayGap: box(card.querySelector('.say')!).top - pic.bottom,
      size: [pic.width, pic.height],
      buttons: [...card.querySelectorAll('button')].map((b) => window.innerHeight - box(b).bottom),
    };
  });
  expect(r.top).toBeGreaterThanOrEqual(0);
  expect(r.bottom).toBeGreaterThanOrEqual(0);
  expect(r.wide).toBeLessThanOrEqual(0);
  expect(r.nameGap).toBeGreaterThan(0);
  expect(r.nameOver).toBeGreaterThan(0);
  expect(r.sayGap).toBeGreaterThanOrEqual(0);
  expect(r.size[0]).toBe(r.size[1]);
  for (const under of r.buttons) expect(under).toBeGreaterThan(0);
}
