import { expect, test, type Page } from '@playwright/test';
import { INTRO } from '../../src/story/content';
import { cardFits, startGame } from './play';

// Baba in 3D at the opening (M5): there while it plays, gone after, and never needed.
const baba = (page: Page) => page.evaluate(() => window.__ona.baba ?? null);
const phone = async (page: Page, isMobile: boolean) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
};

test('Baba stands by the keke for the opening, and the game goes on without him', async ({
  page,
  isMobile,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await phone(page, isMobile);
  // The file is here before the button is pressed, however slow this computer is.
  const loaded = page.waitForResponse((r) => r.url().includes('baba') && r.url().endsWith('.glb'), {
    timeout: 120_000,
  });
  await startGame(page, { cards: 'leave', before: async () => void (await (await loaded).finished()) });
  const card = page.locator('.dialog-card');
  await expect(card).toBeVisible();
  const at = await baba(page);
  const keke = await page.evaluate(() => ({ x: window.__ona.player!.x, y: window.__ona.player!.y }));
  expect(at).not.toBeNull();
  expect(Math.hypot(at!.x - keke.x, at!.y - keke.y)).toBeLessThan(30);
  // Nothing covers him: the driving panels wait until the scene is over.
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
  }
  expect(await baba(page)).toEqual(at);
  await card.locator('button').first().click();
  await expect(card).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  expect(await baba(page)).toBeNull();
  expect(await page.evaluate(() => ({ x: window.__ona.player!.x, y: window.__ona.player!.y }))).toEqual(keke);
  // He does not come back for a game that has had its opening.
  let again = 0;
  page.on('request', (r) => (again += r.url().endsWith('.glb') ? 1 : 0));
  await startGame(page);
  expect(again).toBe(0);
  expect(errors).toEqual([]);
});

test('without his file the opening plays as before, and Skip still works', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await phone(page, isMobile);
  await page.route('**/*.glb', (route) => route.abort());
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
