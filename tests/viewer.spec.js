// Flipping through a pin's photos in the full-screen viewer: arrows, ← and → keys, and swiping.
import { test, expect, openApp, newSurvey, addPinNoPlan, fillPin, PHOTO_A, PHOTO_B } from './helpers.js';

async function openFirstPhoto(page, photos = [PHOTO_A, PHOTO_B, PHOTO_A]) {
  await openApp(page);
  await newSurvey(page, 'Plant room', { plan: false });
  await addPinNoPlan(page);
  await fillPin(page, { location: 'Switchboard', photos });
  await page.locator('#sPhotos button').first().click();
  await expect(page.locator('#lbCap')).toHaveText(`Pin 1 · 1 of ${photos.length}`);
}
const cap = page => page.locator('#lbCap');

test('the arrows and the ← → keys go to the next and previous photo, and stop at the ends', async ({ page }) => {
  await openFirstPhoto(page);
  await expect(page.locator('#lbPrev')).toBeDisabled();
  await page.click('#lbNext');
  await expect(cap(page)).toHaveText('Pin 1 · 2 of 3');
  await page.keyboard.press('ArrowRight');
  await expect(cap(page)).toHaveText('Pin 1 · 3 of 3');
  await expect(page.locator('#lbNext')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(cap(page)).toHaveText('Pin 1 · 3 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(cap(page)).toHaveText('Pin 1 · 2 of 3');

  // A name typed on one photo stays with that photo
  await page.fill('#lbName', 'Rack front');
  await page.click('#lbPrev');
  await expect(page.locator('#lbName')).toHaveValue('');
  await page.click('#lbNext');
  await expect(page.locator('#lbName')).toHaveValue('Rack front');

  // In Markup the arrows are hidden and the keys don't change photo
  await page.click('#lbMarkup');
  await expect(page.locator('#lbNext')).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(cap(page)).toHaveText('Pin 1 · 2 of 3');
});

test('one photo: no arrows', async ({ page }) => {
  await openFirstPhoto(page, [PHOTO_A]);
  await expect(page.locator('#lbPrev')).toBeHidden();
  await expect(page.locator('#lbNext')).toBeHidden();
});

test('touch: swipe left and right to change photo; not while zoomed in', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'desktop WebKit has no Touch constructor to fake a finger with');
  await openFirstPhoto(page);
  const swipe = (dx, steps = 6) => page.evaluate(async ({ dx, steps }) => {
    const pic = document.getElementById('lbPic'), r = pic.getBoundingClientRect(), x0 = r.left + r.width / 2, y = r.top + r.height / 2;
    const fire = (type, x) => { const t = new Touch({ identifier: 1, target: pic, clientX: x, clientY: y }); pic.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], cancelable: true, bubbles: true })); };
    fire('touchstart', x0);
    for (let k = 1; k <= steps; k++) { fire('touchmove', x0 + dx * k / steps); await new Promise(r => setTimeout(r, 16)); }
    fire('touchend', x0 + dx);
    await new Promise(r => setTimeout(r, 350));   // past the double-tap window
  }, { dx, steps });
  await swipe(-120);
  await expect(cap(page)).toHaveText('Pin 1 · 2 of 3');
  await swipe(120);
  await expect(cap(page)).toHaveText('Pin 1 · 1 of 3');
  await swipe(120);                                  // already at the first photo
  await expect(cap(page)).toHaveText('Pin 1 · 1 of 3');
  await swipe(-20);                                  // too short to count
  await expect(cap(page)).toHaveText('Pin 1 · 1 of 3');

  await page.locator('#lbPic').dblclick();           // zoomed in: a swipe pans instead
  await swipe(-120);
  await expect(cap(page)).toHaveText('Pin 1 · 1 of 3');
});
