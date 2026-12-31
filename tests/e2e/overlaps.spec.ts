import { expect, test, type Page } from '@playwright/test';
import { cityZone, startGame } from './play';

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
  const place = cityZone().notebook[0]!;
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

/** What can be on screen while driving. The pause button sits on the minimap's edge, so it is left out. */
const PANELS = {
  page: '#tracker',
  map: '#mapBtn',
  warden: '#warden',
  street: '#street',
  message: '#toasts .toast:last-child',
  older: '#toasts .toast:not(:last-child)',
  hint: '#swipeHint .chip',
  ring: '#swipeHint .ghost',
  photo: '#photoBtn',
  speed: '#hud .speed',
  horn: '.horn',
  left: '[data-ctl="left"]',
  right: '[data-ctl="right"]',
  brake: '[data-ctl="brake"]',
  gas: '[data-ctl="gas"]',
  credit: '#hud .credit',
};

/** Pairs of driving panels on screen that overlap, and panels past the edge of the screen or too small. */
const clashes = (page: Page) =>
  page.evaluate((panels) => {
    const on = Object.entries(panels).flatMap(([name, sel]) => {
      const el = document.querySelector(sel);
      return el?.checkVisibility({ visibilityProperty: true })
        ? [{ name, r: el.getBoundingClientRect() }]
        : [];
    });
    const list = document.querySelector('#tracker')!;
    return [
      ...(list.scrollHeight > list.clientHeight ? ['page text cut'] : []),
      ...on.flatMap(({ name, r }, i) => [
        ...(r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight ? [`${name} cut`] : []),
        ...on
          .slice(i + 1)
          .filter((o) => r.left < o.r.right && o.r.left < r.right && r.top < o.r.bottom && o.r.top < r.bottom)
          .map((o) => `${name} on ${o.name}`),
      ]),
    ];
  }, PANELS);

/** Puts up messages that stay, in place of the game's own, which go after a few seconds. */
const message = (page: Page, ...texts: string[]) =>
  page.evaluate((list) => {
    document.querySelector('#toasts')!.replaceChildren(
      ...list.filter(Boolean).map((t) => {
        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.textContent = t;
        return toast;
      }),
    );
  }, texts);

test('on a phone held sideways no driving panel covers another', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone layout');
  await page.setViewportSize({ width: 640, height: 360 });
  await startGame(page);
  const street = page.locator('#street');

  for (const size of SIZES) {
    await setTextSize(page, size);
    // Just after the opening: the first message, then the hint once it has gone.
    await message(page, 'Passengers wait at the roadside under a ₦ sign. Stop beside them to pick them up.');
    await expect.poll(() => clashes(page), { message: `message, ${size}` }).toEqual([]);
    await expect(page.locator('#toasts .toast')).toBeVisible();
    await expect(page.locator('#swipeHint')).toBeHidden();
    await page.screenshot({ path: `test-results/overlaps-sideways-message-${size}.png` });
    await message(page, '');
    await expect(page.locator('#swipeHint .chip')).toBeVisible();
    await expect(street).toBeVisible();
    await expect.poll(() => clashes(page), { message: `hint, ${size}` }).toEqual([]);
    await expect(page.locator('#tracker')).toContainText('Find a passenger');
    await expect(page.locator('#tracker [data-line="ride"]')).toBeVisible();
    await page.screenshot({ path: `test-results/overlaps-sideways-hint-${size}.png` });
  }

  // At a notebook place, with the photo button up.
  const place = cityZone().notebook[0]!;
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x! + 5, y!), [place.x, place.y]);
  await expect(page.locator('#photoBtn')).toBeVisible({ timeout: 20_000 });
  for (const size of SIZES) {
    await setTextSize(page, size);
    await expect.poll(() => clashes(page), { message: `photo, ${size}` }).toEqual([]);
    expect(await fits(page, '#photoBtn'), size).toBe(true);
    await page.screenshot({ path: `test-results/overlaps-sideways-photo-${size}.png` });
  }
});

test('on a small phone held upright no driving panel covers another', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone layout');
  await page.setViewportSize({ width: 360, height: 640 });
  await startGame(page);
  const hint = page.locator('#swipeHint .chip');
  for (const size of SIZES) {
    await setTextSize(page, size);
    // Just after the opening: the first message, then the hint once it has gone.
    await message(page, 'Passengers wait at the roadside under a ₦ sign. Stop beside them to pick them up.');
    await expect.poll(() => clashes(page), { message: `message, ${size}` }).toEqual([]);
    await expect(page.locator('#toasts .toast')).toBeVisible();
    await page.screenshot({ path: `test-results/overlaps-upright-message-${size}.png` });
    await message(page);
    await expect(hint).toBeVisible();
    await expect.poll(() => clashes(page), { message: `hint, ${size}` }).toEqual([]);
  }

  // The fullest screen: a ride to a place with a long name, a warden near and two messages. The page keeps
  // this text while the keke stands still, and the warden chip stays up whatever the game says.
  await page.evaluate(() => {
    document.querySelector('[data-line="ride"] .text')!.textContent =
      'Take Alhaji Sulaiman to Challenge Shopping Complex · 1240 m · 2:34';
    document.querySelector<HTMLElement>('.comfort')!.hidden = false;
    document.querySelector('.comfort-word')!.textContent = 'Smooth';
    const warden = document.querySelector<HTMLElement>('#warden')!;
    warden.hidden = false;
    Object.defineProperty(warden, 'hidden', { get: () => false, set: () => {} });
    document.querySelector('#wardenName')!.textContent = 'Sergeant Bello';
    const signal = document.querySelector('#wardenSig')!;
    signal.className = 'signal stop';
    signal.textContent = 'STOP 12';
  });
  await message(
    page,
    'In Lagos you would still be in traffic. Ilorin is sweet, I am telling you.',
    'That pothole has been there since 2015. Everybody knows it except you.',
  );
  for (const size of SIZES) {
    await setTextSize(page, size);
    await expect.poll(() => clashes(page), { message: `ride, ${size}` }).toEqual([]);
    await expect(page.locator('#tracker')).toContainText('Challenge Shopping Complex');
    await expect(page.locator('#warden')).toBeVisible();
    await expect(page.locator('#toasts .toast').last()).toBeVisible();
    await page.screenshot({ path: `test-results/overlaps-upright-ride-${size}.png` });
  }
});
