import { expect, test, type Page } from '@playwright/test';
import { CAST, INTRO } from '../../src/story/content';
import { cardFits, startGame } from './play';

// Baba and Mama in 3D at the opening (M5): there while it plays, gone after, and never needed.
const baba = (page: Page) => page.evaluate(() => window.__ona.baba ?? null);
const mama = (page: Page) => page.evaluate(() => window.__ona.mama ?? null);
const FILES = [/baba-[^/]*\.bin$/, /mama-[^/]*\.bin$/];
const phone = async (page: Page, isMobile: boolean) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
};

test('Baba and Mama stand by the keke for the opening, and the game goes on without them', async ({
  page,
  isMobile,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await phone(page, isMobile);
  // Their files are here before the button is pressed, however slow this computer is.
  const loaded = Promise.all(
    FILES.map(async (name) =>
      (await page.waitForResponse((r) => name.test(r.url()), { timeout: 120_000 })).finished(),
    ),
  );
  await startGame(page, { cards: 'leave', before: async () => void (await loaded) });
  const card = page.locator('.dialog-card');
  await expect(card).toBeVisible();
  const at = await baba(page);
  const her = await mama(page);
  const keke = await page.evaluate(() => ({ x: window.__ona.player!.x, y: window.__ona.player!.y }));
  expect(at).not.toBeNull();
  expect(Math.hypot(at!.x - keke.x, at!.y - keke.y)).toBeLessThan(30);
  expect(her).not.toBeNull();
  expect(Math.hypot(at!.x - her!.x, at!.y - her!.y)).toBeCloseTo(0.76, 2);
  // Nothing covers them: the driving panels wait until the scene is over.
  await expect(page.locator('#hud')).toBeHidden();
  await cardFits(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `test-results/baba-${info.project.name}.png` });
  const stats = await page.evaluate(() => ({ ...window.__ona.stats! }));
  expect(stats.calls).toBeLessThanOrEqual(150);
  expect(stats.triangles).toBeLessThanOrEqual(300_000);
  // Still there on the last card, and gone after it.
  for (const line of INTRO.slice(1)) {
    await card.locator('button').first().click();
    await expect(card.locator('.say')).toHaveText(line.text);
    if (line.who !== CAST.mama) continue;
    await cardFits(page);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `test-results/mama-${line.mood}-${info.project.name}.png` });
  }
  expect(await baba(page)).toEqual(at);
  expect(await mama(page)).toEqual(her);
  await card.locator('button').first().click();
  await expect(card).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  expect(await baba(page)).toBeNull();
  expect(await mama(page)).toBeNull();
  expect(await page.evaluate(() => ({ x: window.__ona.player!.x, y: window.__ona.player!.y }))).toEqual(keke);
  // They do not come back for a game that has had its opening.
  let again = 0;
  page.on('request', (r) => (again += r.url().endsWith('.bin') ? 1 : 0));
  await startGame(page);
  expect(again).toBe(0);
  expect(errors).toEqual([]);
});

test('without their files the opening plays as before, and Skip still works', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await phone(page, isMobile);
  await page.route('**/*.bin', (route) => route.abort());
  await startGame(page, { cards: 'leave' });
  const card = page.locator('.dialog-card');
  await expect(card.locator('.say')).toHaveText(INTRO[0]!.text);
  expect(await baba(page)).toBeNull();
  await expect(page.locator('#hud')).toBeVisible();
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card).toBeHidden();
  await expect(page.locator('#toasts')).toContainText('Passengers wait at the roadside');
  expect(errors).toEqual([]);
});

test('without Mama’s file Baba stands there alone', async ({ page, isMobile }) => {
  await phone(page, isMobile);
  await page.route('**/mama-*.bin', (route) => route.abort());
  const loaded = page
    .waitForResponse((r) => FILES[0]!.test(r.url()), { timeout: 120_000 })
    .then((r) => r.finished());
  await startGame(page, { cards: 'leave', before: async () => void (await loaded) });
  const card = page.locator('.dialog-card');
  await expect(card.locator('.say')).toHaveText(INTRO[0]!.text);
  expect(await baba(page)).not.toBeNull();
  expect(await mama(page)).toBeNull();
  // Mama's lines still come, on the card.
  await card.locator('button').first().click();
  await card.locator('button').first().click();
  await expect(card.locator('.say')).toHaveText(INTRO[2]!.text);
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card).toBeHidden();
  expect(await baba(page)).toBeNull();
});
