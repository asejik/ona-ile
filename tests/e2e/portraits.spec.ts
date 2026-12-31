import { expect, test, type Page } from '@playwright/test';
import { startGame } from './play';

/** The whole card is on the screen with its buttons in view, and nothing in it is cut off or covered. */
async function cardFits(page: Page): Promise<void> {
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

test('faces show on cards and on messages while driving', async ({ page, isMobile }) => {
  const where = isMobile ? 'phone' : 'desktop';
  const errors: string[] = [];
  page.on('console', (m) => {
    // Browsers may ask for a favicon, which the game doesn't have.
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  await startGame(page);

  const card = page.locator('.dialog-card');
  const toPassenger = async () => {
    await page.evaluate(() => {
      const g = window.__ona.game!;
      const o = g.offers[0]!;
      g.teleport(o.stopX, o.stopY);
    });
    await expect(card).toContainText('Fare offered', { timeout: 30_000 });
  };
  const fitsEverySize = async (what: string) => {
    await expect(card.locator('svg.portrait')).toHaveAttribute('aria-hidden', 'true');
    for (const [width, height] of isMobile
      ? [
          [360, 640],
          [640, 360],
        ]
      : [[1280, 720]]) {
      await page.setViewportSize({ width: width!, height: height! });
      for (const size of ['normal', 'larger']) {
        await page.evaluate((s) => (document.documentElement.dataset.textSize = s), size);
        await page.screenshot({ path: `test-results/portrait-${what}-${width}-${size}.png` });
        await cardFits(page);
      }
    }
    await page.evaluate(() => (document.documentElement.dataset.textSize = 'normal'));
    if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  };

  // A waiting passenger's card, then the same passenger's at the end of the ride: the tallest a person has.
  await toPassenger();
  await fitsEverySize('pickup');
  await card.getByRole('button', { name: /^Accept/ }).click();
  await page.evaluate(() => {
    const g = window.__ona.game!;
    g.teleport(g.trip!.toX, g.trip!.toY);
  });
  await expect(card).toContainText('You earned', { timeout: 30_000 });
  await fitsEverySize('ride-end');
  await card.getByRole('button', { name: 'Find the next passenger' }).click();
  await expect(card).toBeHidden();

  await expect.poll(() => page.evaluate(() => window.__ona.game!.offers.length)).toBeGreaterThan(0);
  await toPassenger();
  // Ask for more, and the passenger answers in a message: a small face beside the words, all on the screen.
  // Measured as it appears, since it goes away by itself.
  const measured = page.evaluate(
    () =>
      new Promise<{ left: number; right: number; pic: number; inside: number; text: string }>((resolve) => {
        const toasts = document.getElementById('toasts')!;
        new MutationObserver(() => {
          const t = [...toasts.children].find((e) => e.querySelector('svg.portrait'));
          if (!t) return;
          const [r, pic] = [t.getBoundingClientRect(), t.querySelector('svg')!.getBoundingClientRect()];
          resolve({
            left: r.left,
            right: window.innerWidth - r.right,
            pic: pic.width,
            inside: pic.left - r.left,
            text: t.textContent!,
          });
        }).observe(toasts, { childList: true });
      }),
  );
  const name = (await card.locator('.nm').textContent())!;
  await card.getByRole('button', { name: /^Ask for/ }).click();
  await page.screenshot({ path: `test-results/portrait-toast-${where}.png` });
  const t = await measured;
  expect(t.text.startsWith(`${name}: `)).toBe(true);
  expect(t.left).toBeGreaterThanOrEqual(0);
  expect(t.right).toBeGreaterThanOrEqual(0);
  // The pop-in starts a little smaller than full size (36 px).
  expect(t.pic).toBeGreaterThan(30);
  expect(t.inside).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
