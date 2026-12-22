import { expect, test, type Page } from '@playwright/test';
import { startGame } from './play';

test.setTimeout(180_000);

const SIZES = ['normal', 'larger'] as const;

/** Sets the text size (ACC-2) the way Settings does, without opening the card. */
const setTextSize = (page: Page, size: (typeof SIZES)[number]) =>
  page.evaluate((s) => {
    if (s === 'normal') delete document.documentElement.dataset.textSize;
    else document.documentElement.dataset.textSize = s;
  }, size);

/** Pixels between two elements that sit apart, across or down; 0 or less when they touch or overlap. */
async function gap(page: Page, a: string, b: string): Promise<number> {
  const [p, q] = [(await page.locator(a).boundingBox())!, (await page.locator(b).boundingBox())!];
  return Math.max(
    q.x - (p.x + p.width),
    p.x - (q.x + q.width),
    q.y - (p.y + p.height),
    p.y - (q.y + q.height),
  );
}

/** The text of an element fits inside it. */
const fits = (page: Page, sel: string) =>
  page.locator(sel).evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);

test('the title card keeps the text under the Start button clear of it', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.waitForFunction(() => window.__ona?.ready === true, undefined, { timeout: 60_000 });
  await expect(page.locator('#title .fine')).toContainText('OpenStreetMap contributors');
  for (const size of SIZES) {
    await setTextSize(page, size);
    // At least --space-2, past the button's 3px lip.
    for (const line of isMobile ? ['.fine'] : ['.keys', '.fine'])
      expect(await gap(page, '#startBtn', `#title ${line}`), `${line}, ${size}`).toBeGreaterThanOrEqual(8);
    await page.screenshot({
      path: `test-results/overlaps-title-${size}-${isMobile ? 'phone' : 'desktop'}.png`,
    });
  }
});

test('the photo button is clear of the damage card, the driving buttons and the swipe hint', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  await startGame(page);
  const place = await page.evaluate(async () => {
    const zone = await (await fetch('./zones/zone1-post-office.json')).json();
    return zone.notebook[0] as { x: number; y: number };
  });
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x! + 5, y!), [place.x, place.y]);
  // The first frame at a new place can take seconds with software WebGL (CI).
  await expect(page.locator('#photoBtn')).toBeVisible({ timeout: 20_000 });
  const others = ['#hud .speed', '#hud .credit'];
  if (isMobile)
    others.push(
      '#swipeHint .chip',
      '.horn',
      ...['left', 'right', 'brake', 'gas'].map((c) => `[data-ctl="${c}"]`),
    );
  // DESIGN §4: designed at 360 × 640 first.
  for (const height of isMobile ? [740, 640] : [720]) {
    if (isMobile) await page.setViewportSize({ width: 360, height });
    for (const size of SIZES) {
      await setTextSize(page, size);
      for (const o of others)
        expect(await gap(page, '#photoBtn', o), `${o}, ${size}, ${height}`).toBeGreaterThan(0);
      expect(await fits(page, '#photoBtn'), `${size}, ${height}`).toBe(true);
      await page.screenshot({
        path: `test-results/overlaps-photo-${size}-${height}-${isMobile ? 'phone' : 'desktop'}.png`,
      });
    }
  }
});
