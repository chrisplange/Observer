// Making a survey: plans, sheets, pins and photos, and that it is all still there after closing the app.
import { test, expect, openApp, newSurvey, loadPlan, dropPin, addPinNoPlan, fillPin, closePin, pinList, buildReport, planColour, PLAN_PDF_3_PAGES, PLAN_PDF_SCANNED, PHOTO_A, PHOTO_B } from './helpers.js';

test('a survey with a plan: drop pins, add photos, and find it all again after reopening', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit');
  await loadPlan(page);

  await dropPin(page, 0.25, 0.4);
  await fillPin(page, { location: 'Viewing deck', notes: 'Needs power', photos: [PHOTO_A, PHOTO_B] });
  await closePin(page);
  await dropPin(page, 0.75, 0.6);
  await fillPin(page, { location: 'Gate', issue: true });
  await closePin(page);

  const pins = page.locator('#mapInner .pin');
  await expect(pins).toHaveCount(2);
  const at = await pins.nth(0).evaluate(e => [parseFloat(e.style.left), parseFloat(e.style.top)]);   // where it was tapped, in % of the plan
  expect(at[0]).toBeCloseTo(25, 0);
  expect(at[1]).toBeCloseTo(40, 0);
  await expect(page.locator('#mapInner .pin.issue')).toHaveCount(1);

  // Close the app, open it again: everything is still on the device
  await page.reload();
  await expect(page.locator('#surveyList .scard')).toHaveCount(1);
  await expect(page.locator('#surveyList .scard')).toContainText('2 pins · 2 photos · 1 issue');
  await page.locator('#surveyList .scard').click();
  await expect.poll(() => pinList(page)).toEqual([
    { n: '1', zone: 'Viewing deck', issue: false },
    { n: '2', zone: 'Gate', issue: true },
  ]);
  await page.locator('#mapInner .pin').first().click();
  await expect(page.locator('#sZone')).toHaveValue('Viewing deck');
  await expect(page.locator('#sNote')).toHaveValue('Needs power');
  await expect(page.locator('#sPhotos img')).toHaveCount(2);
  await expect(page.locator('#sPhotos img').first()).toHaveJSProperty('complete', true);
});

test('a survey with no plan: add pins one after another', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Roof walk', { plan: false });
  await expect(page.locator('#addBtn')).toHaveText('+ New pin');

  for (const location of ['North parapet', 'Plant room']) {
    await addPinNoPlan(page);
    await fillPin(page, { location });
    await closePin(page);
  }
  await expect.poll(async () => (await pinList(page)).map(p => p.zone)).toEqual(['North parapet', 'Plant room']);

  await page.click('#backBtn');
  await expect(page.locator('#surveyList .scard')).toContainText('2 pins · 0 photos · no plan');
});

test('a multi-page PDF plan: pick sheets, and each pin stays on its own sheet', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Office fit-out');
  await page.setInputFiles('#mapFile', PLAN_PDF_3_PAGES);

  // The page picker shows every page; pick the first two
  const pages = page.locator('#sheetGrid button');
  await expect(pages).toHaveCount(3);
  await pages.nth(0).click();
  await pages.nth(1).click();
  await page.getByRole('button', { name: 'Add 2 sheets' }).click();

  const tabs = page.locator('.stab[data-id]');
  await expect(tabs).toHaveCount(2, { timeout: 30_000 });
  await dropPin(page, 0.5, 0.5);
  await fillPin(page, { location: 'Reception' });
  await closePin(page);

  await tabs.nth(1).click();
  await expect(page.locator('#mapInner .pin')).toHaveCount(0);   // pin 1 is on the first sheet
  await dropPin(page, 0.3, 0.3);
  await fillPin(page, { location: 'Meeting room' });
  await closePin(page);
  await expect(page.locator('#mapInner .pin')).toHaveText(['2']);   // numbers run on across sheets

  await tabs.nth(0).click();
  await expect(page.locator('#mapInner .pin')).toHaveText(['1']);

  // Zooming in on a PDF sheet goes well past the 8× limit of image sheets
  for (let i = 0; i < 6; i++) await page.click('#zIn');
  await expect(page.locator('#zLbl')).toHaveText(/^(1[1-9]|[2-9]\d)(\.\d)?×$/);
});

for (const offline of [false, true]) test(`a scanned PDF plan: JPEG 2000 and fax-compressed images show on the plan${offline ? ', with no signal' : ''}`, async ({ page, ownServer }) => {
  await openApp(page, offline ? ownServer.url : './');
  if (offline) {   // pdf.js, its worker and its image decoders must all come from the offline cache
    await expect(page.locator('#netChip')).toHaveText('Ready', { timeout: 15_000 });
    await ownServer.stop();
  }
  await newSurvey(page, 'Old drawings');
  await page.setInputFiles('#mapFile', PLAN_PDF_SCANNED);
  await expect(page.locator('#mapImg')).toBeVisible({ timeout: 30_000 });

  // The page is 792 × 612 pt; each image is 360 × 270 pt, starting 171 pt from the top.
  const near = (got, want) => expect(got.every((v, i) => Math.abs(v - want[i]) < 40), `${got} ≈ ${want}`).toBe(true);
  near(await planColour(page, 198 / 792, 306 / 612), [220, 30, 30]);   // JPEG 2000: red centre
  near(await planColour(page, 40 / 792, 190 / 612), [30, 60, 200]);    // … blue edge
  near(await planColour(page, 594 / 792, 306 / 612), [0, 0, 0]);       // fax image: black centre
  near(await planColour(page, 430 / 792, 190 / 612), [255, 255, 255]); // … white edge
});

/* Types into fields and reloads in the same breath: far inside the half second before typing is normally saved. */
const typeAndReload = async (page, values) => {
  await Promise.all([page.waitForEvent('load'), page.evaluate(values => {
    for (const [id, v] of Object.entries(values)) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }
    location.reload();
  }, values)]);
  await expect(page.locator('#surveyList .scard')).toBeVisible();
};

test('closing or reloading the app right after typing keeps the last edit', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Office fit-out', { plan: false });
  await addPinNoPlan(page);
  await typeAndReload(page, { sZone: 'Plant room', sNote: 'Label faded', sCat: 'Electrical', svName: 'Office level 2', setClient: 'Acme' });
  await expect(page.locator('#surveyList .scard')).toContainText('Office level 2');
  await page.locator('#surveyList .scard').click();
  await expect(page.locator('#setClient')).toHaveValue('Acme');
  await page.locator('#stopList .stop').click();
  await expect(page.locator('#sZone')).toHaveValue('Plant room');
  await expect(page.locator('#sNote')).toHaveValue('Label faded');
  await expect(page.locator('#sCat')).toHaveValue('Electrical');
  // Emptying a field counts as an edit too
  await typeAndReload(page, { sNote: '', setClient: '' });
  await page.locator('#surveyList .scard').click();
  await expect(page.locator('#setClient')).toHaveValue('');
  await page.locator('#stopList .stop').click();
  await expect(page.locator('#sNote')).toHaveValue('');
});

test('edits noted while closing are put back on the next start, but never over newer ones or a deleted survey', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Office fit-out', { plan: false });
  await addPinNoPlan(page);
  await fillPin(page, { location: 'Reception' });
  await closePin(page);
  await page.click('#backBtn');
  /* The state a phone is left in when the browser stops before the save is through */
  const leave = ({ zone, later = 0, id }) => page.evaluate(async ({ zone, later, id }) => {
    const { idb } = await import(new URL('js/db.js', location.href).href), { ls } = await import(new URL('js/util.js', location.href).href);
    const s = (await idb.all('surveys'))[0], p = (await idb.all('stops'))[0];
    await idb.put('surveys', { ...s, rev: 7, syncedSeq: s.seq });
    ls.set('unsaved', JSON.stringify({ at: new Date(Date.parse(s.updatedAt) + later).toISOString(), survey: { ...s, id: id || s.id, name: zone, rev: 1 }, stops: [{ ...p, zone }] }));
  }, { zone, later, id });
  const stored = () => page.evaluate(async () => { const { idb } = await import(new URL('js/db.js', location.href).href), { ls } = await import(new URL('js/util.js', location.href).href); const all = await idb.all('surveys'), s = all[0]; return { count: all.length, name: s.name, rev: s.rev, dirty: s.seq !== s.syncedSeq, zone: (await idb.all('stops'))[0].zone, note: ls.get('unsaved', null) }; });

  await leave({ zone: 'Lobby', later: 1000 });
  await page.reload(); await expect(page.locator('#surveyList .scard')).toContainText('Lobby');
  expect(await stored()).toEqual({ count: 1, name: 'Lobby', rev: 7, dirty: true, zone: 'Lobby', note: null });   // sync's own record kept, and the edit will upload
  await leave({ zone: 'Old', later: -60_000 });
  await page.reload(); await expect(page.locator('#surveyList .scard')).toContainText('Lobby');
  expect(await stored()).toMatchObject({ name: 'Lobby', zone: 'Lobby', note: null });
  await leave({ zone: 'Ghost', later: 1000, id: 'deleted-survey' });
  await page.reload(); await expect(page.locator('#surveyList .scard')).toContainText('Lobby');
  expect(await stored()).toMatchObject({ count: 1, name: 'Lobby', zone: 'Lobby', note: null });
});

test('a sheet renamed just before dropping a pin shows and keeps its new name', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Office fit-out');
  await loadPlan(page);
  await page.locator('#settings > summary').click();
  await page.evaluate(() => {
    const box = document.querySelector('#sheetSettings input'); box.value = 'Ground floor'; box.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('addBtn').click();
    const r = document.getElementById('mapInner').getBoundingClientRect();
    document.getElementById('mapInner').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  });
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(page.locator('#sheetSettings input')).toHaveValue('Ground floor');
  await closePin(page);
  await page.reload(); await page.locator('#surveyList .scard').click();
  await expect(page.locator('.stab.on')).toContainText('Ground floor');
});

test('a deleted pin gives its number back, unless it has been in a report', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Office fit-out', { plan: false });
  const add = async n => { await addPinNoPlan(page); await expect(page.locator('#sNum')).toHaveText('Pin ' + n); };
  const remove = async () => { await page.click('#sDel'); await page.click('#sDel'); await expect(page.locator('#sheet')).toBeHidden(); };
  await add(1); await closePin(page);
  await add(2); await remove();      // dropped by mistake
  await add(2); await closePin(page);
  await buildReport(page);
  await page.locator('#stopList .stop').nth(1).click(); await remove();
  await page.reload(); await page.locator('#surveyList .scard').click();   // remembered
  await add(3); await closePin(page);
  await page.click('#addNoteBtn'); await expect(page.locator('#sNum')).toHaveText('Note 1');   // notes count on their own
});
