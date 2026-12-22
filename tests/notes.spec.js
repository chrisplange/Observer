// General notes: observations that don't belong to one spot on the plan.
import { test, expect, openApp, newSurvey, loadPlan, dropPin, addPinNoPlan, fillPin, closePin, pinList, buildReport, readPdf, PHOTO_A } from './helpers.js';

/** The general notes list: number and title of each note. */
const noteList = page => page.locator('#noteList .stop').evaluateAll(els => els.map(e => ({
  n: e.querySelector('.num')?.textContent.trim(),
  title: (z => { z = z.cloneNode(true); z.querySelectorAll('.tag').forEach(t => t.remove()); return z.textContent.trim(); })(e.querySelector('.zone')),
})));

test('general notes have their own list and numbers, never go on the plan, and come back after reopening', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit');
  await loadPlan(page);

  await dropPin(page, 0.3, 0.3);
  await fillPin(page, { location: 'Viewing deck' });
  await closePin(page);

  await page.click('#addNoteBtn');
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(page.locator('#sNum')).toHaveText('Note 1');
  await expect(page.locator('#sZoneLbl')).toHaveText('Title');
  await expect(page.locator('#sMove')).toBeHidden();
  await expect(page.locator('#sDims')).toBeHidden();
  await expect(page.locator('#sDel')).toHaveText('Delete note');
  await fillPin(page, { location: 'Access and parking', notes: 'Service gate locked before 8am', photos: [PHOTO_A], issue: true });
  await closePin(page);

  // A pin dropped after the note still gets the next pin number
  await dropPin(page, 0.7, 0.7);
  await expect(page.locator('#sNum')).toHaveText('Pin 2');
  await closePin(page);

  await expect(page.locator('#mapInner .pin')).toHaveCount(2);
  await expect.poll(() => pinList(page)).toEqual([{ n: '1', zone: 'Viewing deck', issue: false }, { n: '2', zone: 'No location named', issue: false }]);
  await expect.poll(() => noteList(page)).toEqual([{ n: 'N1', title: 'Access and parking' }]);
  await expect(page.locator('#cStops')).toHaveText('2');
  await expect(page.locator('#cNotes')).toHaveText('1');

  await page.reload();
  await expect(page.locator('#surveyList .scard')).toContainText('2 pins · 1 note · 1 photo · 1 issue');
  await page.locator('#surveyList .scard').click();
  await expect.poll(() => noteList(page)).toEqual([{ n: 'N1', title: 'Access and parking' }]);
  await page.locator('#noteList .stop').click();
  await expect(page.locator('#sNote')).toHaveValue('Service gate locked before 8am');
  await expect(page.locator('#sPhotos img')).toHaveCount(1);

  // Deleting it takes it out of the list
  await page.click('#sDel'); await page.click('#sDel');
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('#noteList .stop')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Note 1 deleted');
});

test('a survey with no plan can have general notes too', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Roof walk', { plan: false });
  await addPinNoPlan(page);
  await fillPin(page, { location: 'North parapet' });
  await closePin(page);
  await page.click('#addNoteBtn');
  await fillPin(page, { location: 'Weather', notes: 'Light rain' });
  await closePin(page);
  await expect.poll(async () => (await pinList(page)).map(p => p.zone)).toEqual(['North parapet']);
  await expect.poll(() => noteList(page)).toEqual([{ n: 'N1', title: 'Weather' }]);
});

test('the report has a General notes section, and lists a flagged note under Issues', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit');
  await loadPlan(page);
  await dropPin(page, 0.3, 0.3);
  await fillPin(page, { location: 'Viewing deck', notes: 'Conduit run along the rail' });
  await closePin(page);
  await page.click('#addNoteBtn');
  await fillPin(page, { location: 'Access and parking', notes: 'Service gate locked before 8am', photos: [PHOTO_A], issue: true });
  await closePin(page);

  const pages = await readPdf(page, (await buildReport(page)).bytes);
  for (const text of ['General notes', 'Note 1 — Access and parking', 'Service gate locked before 8am', 'Photo N1.1', 'Pin summary', 'Viewing deck']) expect(pages.join('\n')).toContain(text);
  // First after the cover page (whose contents name every section), before the site plan and the pins
  expect(pages[1]).toContain('Note 1 — Access and parking');
  const all = pages.slice(1).join('\n');
  expect(all.indexOf('Note 1 — Access and parking')).toBeLessThan(all.indexOf('Site plan'));
  expect(all.indexOf('Site plan')).toBeLessThan(all.indexOf('Pin 1 — Viewing deck'));
  expect(all).toContain('Numbered pins mark where each note and photo was taken.');
  const issues = all.slice(all.indexOf('Issues ('), all.indexOf('Pin summary'));
  expect(issues).toContain('Access and parking');
  expect(issues).not.toContain('Viewing deck');
});
