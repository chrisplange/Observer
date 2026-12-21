// Reordering photos in a pin: drag with a mouse, hold and drag with a finger, or Alt + arrow keys.
import { test, expect, openApp, newSurvey, addPinNoPlan, fillPin, closePin, buildReport, readPdf, PHOTO_A, PHOTO_B } from './helpers.js';

const order = page => page.locator('#sPhotos img').evaluateAll(ims => ims.map(i => i.dataset.blob));

async function pinWithThreePhotos(page) {
  await openApp(page);
  await newSurvey(page, 'Plant room', { plan: false });
  await addPinNoPlan(page);
  await fillPin(page, { location: 'Switchboard', photos: [PHOTO_A, PHOTO_B, PHOTO_A] });
  return order(page);
}
const centre = async (page, i) => { const b = await page.locator('#sPhotos button').nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

/* A finger, as pointer events (Playwright has no touch drag): down, wait, move in steps, up. */
async function touchDrag(page, from, to, holdMs) {
  await page.evaluate(async ({ from, to, holdMs }) => {
    const ev = (type, x, y) => (document.elementFromPoint(x, y) || document.body).dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    ev('pointerdown', from.x, from.y);
    await new Promise(r => setTimeout(r, holdMs));
    for (let k = 1; k <= 10; k++) { ev('pointermove', from.x + (to.x - from.x) * k / 10, from.y + (to.y - from.y) * k / 10); await new Promise(r => setTimeout(r, 16)); }
    ev('pointerup', to.x, to.y);
  }, { from, to, holdMs });
}

test('drag a photo with the mouse to a new place; the order is saved and the report follows it', async ({ page }) => {
  const [a, b, c] = await pinWithThreePhotos(page);
  const from = await centre(page, 0), to = await centre(page, 2);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 }); await page.mouse.up();
  await expect.poll(() => order(page)).toEqual([b, c, a]);
  await expect(page.locator('#lb')).toBeHidden();                 // letting go is not a tap on the photo

  // A plain click still opens the photo, and it is the one now first
  await page.locator('#sPhotos button').first().click();
  await expect(page.locator('#lbCap')).toHaveText('Pin 1 · 1 of 3');
  await page.click('#lbClose');
  await expect(page.locator('#lb')).toBeHidden();
  await closePin(page);

  await page.reload();
  await page.locator('#surveyList .scard').click();
  await page.locator('#stopList .stop').click();
  await expect.poll(() => order(page)).toEqual([b, c, a]);
  await closePin(page);
  const all = (await readPdf(page, (await buildReport(page)).bytes)).join('\n');
  for (const t of ['Photo 1.1', 'Photo 1.2', 'Photo 1.3']) expect(all).toContain(t);
});

test('touch: hold a photo, then drag it; a quick swipe does not move it', async ({ page }) => {
  const [a, b, c] = await pinWithThreePhotos(page);
  await touchDrag(page, await centre(page, 0), await centre(page, 1), 0);      // no hold: a scroll, not a drag
  await page.waitForTimeout(300);
  expect(await order(page)).toEqual([a, b, c]);
  await touchDrag(page, await centre(page, 2), await centre(page, 0), 500);
  await expect.poll(() => order(page)).toEqual([c, a, b]);
  await expect(page.locator('#lb')).toBeHidden();
});

test('keyboard: Alt + arrow keys move the focused photo', async ({ page }) => {
  const [a, b, c] = await pinWithThreePhotos(page);
  await page.locator('#sPhotos button').first().focus();
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(() => order(page)).toEqual([b, a, c]);
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(() => order(page)).toEqual([b, c, a]);
  await expect(page.locator('#sPhotos button').nth(2)).toBeFocused();
  await expect(page.locator('#sPhotos button').nth(2)).toHaveAttribute('aria-label', /^Open photo 3/);
});
