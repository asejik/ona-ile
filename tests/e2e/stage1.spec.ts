import { expect, test, type Page } from '@playwright/test';
import { cityZone, closeCards, startGame } from './play';

// Stage 1, "Learn the city" (GERI-1 step 3).
test.setTimeout(240_000);

/** Leaves a saved game on the device, as version `v` of the game wrote it. */
const saved = (page: Page, state: object, v = 5) =>
  page.addInitScript(
    ([s, version]) => {
      if (!localStorage.getItem('onaile.save.v2'))
        localStorage.setItem(
          'onaile.save.v2',
          JSON.stringify({ schemaVersion: version, updatedAt: '2026-12-30T00:00:00Z', state: s }),
        );
    },
    [state, v] as const,
  );
const teleport = (page: Page, x: number, y: number) =>
  page.evaluate(([a, b]) => window.__ona.game!.teleport(a!, b!), [x, y]);
const story = (page: Page) => page.evaluate(() => window.__ona.game!.story);
const line = (page: Page, k: string) => page.locator(`#tracker [data-line="${k}"]`);

/** Once the map around Geri-Alimi has loaded, taps through what is said there. */
async function arrive(page: Page): Promise<void> {
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
  await closeCards(page);
  await expect.poll(() => page.evaluate(() => window.__ona.game!.paused)).toBe(false);
}

const PROLOGUE = {
  money: 5200,
  respect: 44,
  pages: [true, false, false],
  rides: 9,
  damage: 0,
  best: {},
  stageDone: true,
  introDone: true,
  bisiDone: false,
};

test('a finished Prologue goes on to Geri-Alimi, where a ride is found by the signs', async ({
  page,
  isMobile,
}, info) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await saved(page, PROLOGUE, 4);
  // Continue, "Go to Stage 1", then Mama and Baba.
  await startGame(page);
  await arrive(page);
  const hub = cityZone().hubs[0]!;
  expect(await story(page)).toEqual({ stage: 1, signRides: 0, stars: 0, guided: true });
  const at = await page.evaluate(() => [window.__ona.player!.x, window.__ona.player!.y]);
  expect(Math.hypot(at[0]! - hub.x, at[1]! - hub.y)).toBeLessThan(250);
  await expect(line(page, 'goal')).toContainText("Bola's fees: ₦0 of ₦6,000");
  await expect(line(page, 'signs')).toContainText('Road signs: 0 of 3');
  await expect(line(page, 'pages')).toContainText("Find Baba's page");

  // The first passenger is at the stop just ahead, going to Asa Dam Road.
  const stop = cityZone().places!.spots.find((s) => s.hub)!;
  await teleport(page, stop.stopX, stop.stopY);
  const card = page.locator('#dialog');
  await expect(card).toContainText('Asa Dam Road', { timeout: 30_000 });
  await expect(card).toContainText('No green line on this ride');
  await page.screenshot({ path: `test-results/stage1-pickup-${info.project.name}.png` });
  await card.getByRole('button', { name: /^Accept/ }).click();
  await expect(line(page, 'ride')).toContainText('to Asa Dam Road · read the signs');
  // The board over the road ahead is on screen too, in the street banner's place, clear of the rest.
  const boards = cityZone().places!.boards;
  const b = boards.find((q) => q.rows.every(([n]) => n !== 'Olohunsogo Road'))!;
  await page.evaluate(
    ([x, y, h]) => window.__ona.game!.teleport(x!, y!, h!),
    [b.x - Math.sin(b.h) * 4 - Math.cos(b.h) * 25, b.y + Math.cos(b.h) * 4 - Math.sin(b.h) * 25, b.h],
  );
  const sign = page.locator('#roadBoard');
  await expect(sign.getByLabel('Asa Dam Road, straight on')).toBeVisible({ timeout: 20_000 });
  await expect(sign.getByLabel('Airport Road, right')).toBeVisible();
  await expect(sign.getByLabel('Abdul Aziz Attah Road, left')).toBeVisible();
  await expect(page.locator('#street')).toBeHidden();
  await expect
    .poll(async () => {
      const [p, q] = [(await sign.boundingBox())!, (await page.locator('#tracker').boundingBox())!];
      return p.y >= q.y + q.height || p.x >= q.x + q.width;
    })
    .toBe(true);
  await page.screenshot({ path: `test-results/stage1-board-${info.project.name}.png` });
  expect((await story(page)).guided).toBe(false);
  expect(await page.evaluate(() => window.__ona.game!.route)).toBeNull();

  // Far down Airport Road, the passenger says so, but the way stays hidden.
  await teleport(page, hub.x - 30, hub.y - 34);
  await page.waitForTimeout(400);
  await teleport(page, hub.x - 200, hub.y - 228);
  await expect(page.locator('#toasts')).toContainText('The sign said the other way', { timeout: 20_000 });
  expect((await story(page)).guided).toBe(false);

  // On the right road, the way to the stop is shown again.
  const to = cityZone().places!.spots.find((s) => s.name === 'Asa Dam Road')!;
  await teleport(page, hub.x + (to.stopX - hub.x) * 0.4, hub.y + (to.stopY - hub.y) * 0.4);
  await expect.poll(async () => (await story(page)).guided, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ona.game!.route !== null)).toBe(true);
  await teleport(page, to.stopX, to.stopY);
  await expect(card).toContainText('You found it by the signs: 1 of 3', { timeout: 20_000 });
  await card.getByRole('button', { name: 'Find the next passenger' }).click();
  // Someone waits right there, going back to Geri-Alimi with the way shown.
  await expect(card).toContainText('Geri-Alimi', { timeout: 20_000 });
  await expect(card).not.toContainText('No green line');
  expect((await story(page)).signRides).toBe(1);
  expect(errors).toEqual([]);
});

test('the parcel, the page and the fees finish the stage with three stars', async ({
  page,
  isMobile,
}, info) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await saved(page, {
    ...PROLOGUE,
    money: 10_200,
    respect: 55,
    pages: [true, false, false, false],
    stage: 1,
    stageFrom: 5200,
    signRides: 3,
    stars: 0,
  });
  // Continue asks where to start; the first choice is Geri-Alimi.
  await startGame(page);
  await arrive(page);
  await expect(line(page, 'signs')).toContainText("Deliver Iya Risi's parcel");

  const c = await page.evaluate(() => window.__ona.game!.challenges.find((x) => x.id === 'ga-parcel')!);
  await teleport(page, c.startX, c.startY);
  const card = page.locator('#dialog');
  await expect(card).toContainText('Iya Risi', { timeout: 30_000 });
  await expect(card).toContainText('₦1,000');
  await page.screenshot({ path: `test-results/stage1-parcel-${info.project.name}.png` });
  await card.getByRole('button', { name: 'Take the parcel' }).click();
  await expect(line(page, 'ride')).toContainText('Parcel: to Asa Dam Road');
  await expect
    .poll(() => page.evaluate(() => window.__ona.game!.run?.countdown ?? -1), { timeout: 60_000 })
    .toBe(0);
  await teleport(page, c.finishX, c.finishY);
  await expect(card).toContainText('Iya Risi paid you', { timeout: 20_000 });
  expect(await page.evaluate(() => window.__ona.game!.money)).toBe(11_200);

  // That was the last of the ₦6,000, so the stage is done: two stars, without the page.
  await card.getByRole('button', { name: 'Keep driving' }).click();
  await expect(card).toContainText('with a receipt');
  await card.getByRole('button', { name: 'Nearly?' }).click();
  await card.getByRole('button', { name: 'Thank you, Baba' }).click();
  await expect(card).toContainText('Stage 1 complete');
  await expect(card.locator('.stars')).toHaveAttribute('aria-label', '2 of 3 stars');
  await page.screenshot({ path: `test-results/stage1-done-${info.project.name}.png` });
  await card.getByRole('button', { name: 'Keep driving' }).click();

  // The page is still there to find, and adds the third.
  const hub = cityZone().hubs[0]!;
  const ring = cityZone().roundabouts.find((r) => Math.hypot(r.x - hub.x, r.y - hub.y) < 1)!;
  await teleport(page, hub.x, hub.y + ring.r);
  await page.locator('#photoBtn').click({ timeout: 30_000 });
  await expect(card).toContainText('Notebook page restored: Geri-Alimi');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('Alhaja Sidi');
  await card.getByRole('button', { name: 'That is Baba' }).click();
  await card.getByRole('button', { name: 'What friend?' }).click();
  await expect(page.locator('#toasts')).toContainText('3 of 3 stars');
  await closeCards(page);
  expect(await story(page)).toMatchObject({ stage: 1, stars: 3 });
  expect(errors).toEqual([]);
});
