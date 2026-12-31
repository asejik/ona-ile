import { expect, test, type Page } from '@playwright/test';
import { INTRO } from '../../src/story/content';
import { cardFits, cityZone, closeCards, startGame } from './play';

// What people say, and Ayo's replies on the buttons (M5, docs: dialogue part B).
const savedGame = (page: Page) =>
  page.evaluate(
    () => (JSON.parse(localStorage.getItem('onaile.save.v2')!) as { state: Record<string, unknown> }).state,
  );

test('the opening, read by its replies: subtitles, the button stays put, and it fits', async ({
  page,
  isMobile,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  await startGame(page, { cards: 'leave' });
  const card = page.locator('.dialog-card');
  const tops: number[] = [];
  for (const [i, line] of INTRO.entries()) {
    await expect(card.locator('.say')).toHaveText(line.text);
    await expect(card.locator('.means')).toHaveCount(line.yoruba ? 1 : 0);
    if (line.yoruba) {
      await expect(card.locator('.say [lang="yo"]')).toHaveText(line.yoruba.says);
      await expect(card.locator('.means')).toHaveText(line.yoruba.means);
    }
    // Skip is offered until the last line.
    await expect(card.getByRole('button')).toHaveText(
      i < INTRO.length - 1 ? [line.reply!, 'Skip'] : [line.reply!],
    );
    await cardFits(page);
    await page.screenshot({ path: `test-results/opening-${i}-${info.project.name}.png` });
    const reply = card.getByRole('button', { name: line.reply! });
    tops.push((await reply.boundingBox())!.y);
    await reply.click();
  }
  for (const y of tops) expect(Math.abs(y - tops[0]!)).toBeLessThan(1);
  await expect(card).toBeHidden();
  await expect(page.locator('#toasts')).toContainText('Passengers wait at the roadside');
  const read = await savedGame(page);

  // The same again, skipped at the first card, in larger text and with the phone on its side.
  await page.evaluate(() => localStorage.removeItem('onaile.save.v2'));
  if (isMobile) await page.setViewportSize({ width: 640, height: 360 });
  await startGame(page, { cards: 'leave' });
  await expect(card.locator('.means')).toBeVisible();
  await page.evaluate(() => (document.documentElement.dataset.textSize = 'larger'));
  await cardFits(page);
  await page.screenshot({ path: `test-results/opening-larger-${info.project.name}.png` });
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card).toBeHidden();
  await expect(page.locator('#toasts')).toContainText('Passengers wait at the roadside');
  expect(await savedGame(page)).toEqual(read);
  expect(errors).toEqual([]);
});

test('the third page of the notebook brings a memory back to Baba', async ({ page, isMobile }, info) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'onaile.save.v2',
      JSON.stringify({
        schemaVersion: 5,
        updatedAt: '2026-12-31T00:00:00Z',
        state: { money: 900, respect: 40, pages: [false, true, true, false], rides: 3, introDone: true },
      }),
    ),
  );
  await startGame(page);
  const place = cityZone().notebook[0]!;
  await page.evaluate(([x, y]) => window.__ona.game!.teleport(x! + 5, y!), [place.x, place.y]);
  const photo = page.locator('#photoBtn');
  await expect(photo).toBeVisible({ timeout: 20_000 });
  await photo.click();
  const card = page.locator('.dialog-card');
  await expect(card).toContainText(`Notebook page restored: ${place.name} · 3 of 3`);
  await card.getByRole('button', { name: 'Next' }).click();
  for (const reply of ['Tell me more', 'Who was it for?', 'Okay, Baba']) {
    await cardFits(page);
    await page.screenshot({ path: `test-results/memory-${reply.length}-${info.project.name}.png` });
    await card.getByRole('button', { name: reply }).click();
  }
  await closeCards(page);
  await expect(page.locator('#tracker')).toContainText("Baba's notebook: 3 of 3 places");
});
