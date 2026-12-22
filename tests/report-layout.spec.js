// The report's cover page, contents, section order, categories, "continued" bars and links back.
import { test, expect, openApp, newSurvey, loadPlan, dropPin, addPinNoPlan, fillPin, closePin, openSettings, buildReport, readPdf, readPdfLinks, exportSurvey, PLAN_PDF_3_PAGES, PHOTO_A } from './helpers.js';

const report = async page => { const { bytes } = await buildReport(page); return { pages: await readPdf(page, bytes), ...await readPdfLinks(page, bytes) }; };
/** Puts words in the order they first appear in the text; -1 for a missing one fails the check. */
const inOrder = (text, words) => { const at = words.map(w => text.indexOf(w)); expect(at, words.join(' < ')).not.toContain(-1); expect(at).toEqual([...at].sort((a, b) => a - b)); };
const setCategory = (page, c) => page.fill('#sCat', c);

test('cover page: project details that were filled in, and contents that link to every section', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { surveyor: 'Dana Field' });
  await loadPlan(page);
  await openSettings(page);
  await page.fill('#setClient', 'City Zoo');
  await page.fill('#setAddress', '1 Park Road');
  await page.fill('#setDate', '2026-03-31');
  await page.locator('#setDate').blur();
  await dropPin(page, 0.3, 0.3);
  await fillPin(page, { location: 'Viewing deck', notes: 'Fine', issue: true });
  await closePin(page);
  await page.click('#addNoteBtn');
  await fillPin(page, { location: 'Access', notes: 'Gate locked' });
  await closePin(page);

  const { pages, links, outline } = await report(page);
  for (const t of ['Savanna exhibit', 'CLIENT', 'City Zoo', '1 Park Road', 'Dana Field', 'Mar 31, 2026', 'Contents']) expect(pages[0]).toContain(t);
  expect(pages[0]).not.toContain('PROJECT NUMBER');   // left blank, so left out
  expect(pages[0]).not.toContain('Gate locked');      // a page of its own
  const sections = ['General notes', 'Site plan', 'Issues (1)', 'Pin summary', 'Detailed observations'];
  inOrder(pages.slice(1).join('\n'), sections);
  expect(outline.map(o => o.title)).toEqual(sections);
  for (const [i, o] of outline.entries()) {
    expect(pages[o.page - 1]).toContain(o.title);
    expect(links[0][i].page).toBe(o.page);
  }
  expect(links[0]).toHaveLength(sections.length);

  // Kept after closing the app, and the date shows on the Surveys screen
  await page.reload();
  await expect(page.locator('#surveyList .scard')).toContainText('Mar 31, 2026');
  await page.locator('#surveyList .scard').click();
  await openSettings(page);
  await expect(page.locator('#setClient')).toHaveValue('City Zoo');
  await expect(page.locator('#setDate')).toHaveValue('2026-03-31');
});

test('categories group pins in the summary and the details, and every pin keeps its number', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  for (const [location, category] of [['Lobby', 'Plumbing'], ['Corridor', ''], ['Stair', 'Čistý (elec)'], ['Roof', '']]) {
    await addPinNoPlan(page);
    await fillPin(page, { location });
    if (category) await setCategory(page, category);
    await closePin(page);
  }
  // A category used before is a button; typed with other capitals it's still the same group
  await page.locator('#stopList .stop').nth(3).click();
  await page.locator('#sCatChips').getByRole('button', { name: 'Plumbing' }).click();
  await expect(page.locator('#sCat')).toHaveValue('Plumbing');
  await page.fill('#sCat', 'plumbing ');
  await closePin(page);
  await expect(page.locator('#stopList .stop .num')).toHaveText(['1', '2', '3', '4']);   // the app's list stays in walk order
  await expect(page.locator('#stopList .stop').nth(0).locator('.cat')).toHaveText('Plumbing');

  const { pages, outline } = await report(page);
  const body = pages.slice(1).join('\n'), summary = body.slice(0, body.indexOf('Detailed observations')), details = body.slice(body.indexOf('Detailed observations'));
  inOrder(summary, ['Čistý (elec) (1)', 'Stair', 'Plumbing (2)', 'Lobby', 'Roof', 'Uncategorized (1)', 'Corridor']);
  inOrder(details, ['Čistý (elec)', 'Pin 3 — Stair', 'Plumbing', 'Pin 1 — Lobby', 'Pin 4 — Roof', 'Uncategorized', 'Pin 2 — Corridor']);
  const cats = outline.find(o => o.title === 'Detailed observations').items;
  expect(cats.map(o => o.title)).toEqual(['Čistý (elec)', 'Plumbing', 'Uncategorized']);
  for (const c of cats) expect(pages[c.page - 1]).toContain(c.title);

  // Survives a trip through a survey file
  const file = await exportSurvey(page);
  await page.click('#backBtn');
  await page.setInputFiles('#importFile', { name: file.name, mimeType: 'application/octet-stream', buffer: file.bytes });
  await page.click('#impCopy');
  await page.locator('#surveyList .scard', { hasText: 'copy' }).click();
  await expect(page.locator('#stopList .stop .cat')).toHaveText(['Plumbing', 'Čistý (elec)', 'plumbing']);
});

test('without categories the report has no category headings', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await addPinNoPlan(page);
  await setCategory(page, 'Uncategorized');   // the report's own word for none
  await closePin(page);
  expect((await report(page)).pages.join('\n')).not.toContain('Uncategorized');
});

test('pages that carry on a pin say which one and where, and every page of details links back to the summary', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit');
  await page.setInputFiles('#mapFile', PLAN_PDF_3_PAGES);
  await page.locator('#sheetGrid button').nth(0).click();
  await page.locator('#sheetGrid button').nth(1).click();
  await page.click('#sheetAdd');
  await expect(page.locator('#mapInner')).toBeVisible();
  const sheet = (await page.locator('.stab.on').evaluate(e => e.firstChild.textContent)).trim();
  expect(sheet).not.toMatch(/^Page /);   // "Page 1" would read as a page of the report
  await dropPin(page, 0.3, 0.3);
  await fillPin(page, { location: 'Plant room', notes: 'Water staining on the ceiling grid.\n'.repeat(70), photos: Array(4).fill(PHOTO_A) });
  await closePin(page);
  await dropPin(page, 0.6, 0.6);
  await fillPin(page, { location: 'Stair' });
  await closePin(page);

  const { pages, links, outline } = await report(page);
  const at = t => outline.find(o => o.title === t).page;
  const from = at('Detailed observations'), pin2 = pages.findIndex(t => t.includes('Pin 2 — Stair') && !t.includes('Contents (')) + 1;
  expect(pin2).toBeGreaterThan(from + 1);
  for (let n = from + 1; n < pin2; n++) {
    expect(pages[n - 1]).toContain('Pin 1 — Plant room (continued)');
    expect(pages[n - 1]).toContain(sheet);
  }
  const header = n => links[n - 1].filter(l => l.y < 46).map(l => l.page).sort((a, b) => a - b);
  expect(header(1)).toEqual([]);
  for (let n = 2; n < from; n++) expect(header(n)).toEqual([1]);
  for (let n = from; n <= pages.length; n++) { expect(header(n)).toEqual([1, at('Pin summary')]); expect(pages[n - 1]).toContain('Back to pin summary'); }
});

test('GPS and times stay out of the report unless asked for', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']).catch(() => {});
  await context.setGeolocation({ latitude: 40.712776, longitude: -74.005974, accuracy: 8 });
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await openSettings(page);
  await page.check('#setGps');
  await addPinNoPlan(page);
  await expect(page.locator('#sGps')).toContainText('40.712776');
  await closePin(page);
  const time = /\d:\d\d/;
  let all = (await report(page)).pages.join('\n');
  expect(all).not.toContain('GPS');
  expect(all).not.toMatch(time);
  await page.check('#setMeta');
  all = (await report(page)).pages.join('\n');
  expect(all).toContain('GPS 40.712776, -74.005974');
  expect(all).toMatch(time);
});

test('a long survey: contents and summary run over several pages and every link still lands', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await addPinNoPlan(page);
  await closePin(page);
  await page.evaluate(async () => {
    const { S } = await import(new URL('js/state.js', location.href).href), { idb } = await import(new URL('js/db.js', location.href).href);
    for (let n = 2; n <= 90; n++) {
      const p = { ...S.stops[0], id: 'p' + n, n, zone: 'Room ' + n, category: n > 60 ? 'Trade 1' : 'Trade ' + n };
      await idb.put('stops', p); S.stops.push(p);
    }
  });
  const { pages, links, outline } = await report(page);
  expect(pages[1]).toContain('Contents (continued)');
  expect(pages.join('\n')).toContain('Trade 1 (continued)');
  const cats = outline.at(-1).items;
  expect(cats).toHaveLength(61);   // Trade 1 to 60, then none
  for (const c of cats) expect(pages[c.page - 1]).toContain(c.title);
  // Each summary row goes to its pin
  const from = outline.at(-1).page;
  const rows = links.slice(outline.find(o => o.title === 'Pin summary').page - 1, from - 1).flat().filter(l => l.w > 400);
  expect(rows).toHaveLength(90);
  for (const r of rows) expect(r.page).toBeGreaterThanOrEqual(from);
});

test('awkward surveys: unbroken names keep the pin number, emoji categories get a heading, no blank pages', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await addPinNoPlan(page);
  await fillPin(page, { location: 'https://example.com/site/building-7/level-3/room-0123456789-abcdefg', issue: true });
  await setCategory(page, '🔥');
  await closePin(page);
  let { pages } = await report(page);
  expect(pages.at(-1)).toContain('Pin 1 — https://example.com/');
  expect(pages[0]).toContain('Unnamed category');

  // General notes and two plans with nothing pinned on them: the report ends with the notes
  await page.click('#backBtn');
  await newSurvey(page, 'Roof walk');
  await page.setInputFiles('#mapFile', PLAN_PDF_3_PAGES);
  await page.locator('#sheetGrid button').nth(0).click();
  await page.locator('#sheetGrid button').nth(1).click();
  await page.click('#sheetAdd');
  await expect(page.locator('#mapInner')).toBeVisible();
  await page.click('#addNoteBtn');
  await fillPin(page, { location: 'Access', photos: [PHOTO_A, PHOTO_A, PHOTO_A] });
  await closePin(page);
  pages = (await report(page)).pages;
  expect(pages.at(-1)).toContain('Photo N1.3');
});

test('survey date: an unfinished date keeps the saved one, and clearing it goes back to the day of creation', async ({ page, browserName }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await openSettings(page);
  const date = page.locator('#setDate'), created = await date.inputValue();
  await date.fill('2026-03-31'); await date.blur();
  if (browserName === 'chromium') {   // typing into the parts of a date: Feb 31 doesn't exist
    await date.focus(); await page.keyboard.type('02'); await date.blur();
    await expect(date).toHaveValue('2026-03-31');
  }
  await date.fill(''); await date.blur();
  await expect(date).toHaveValue(created);
});

test.describe('west of Greenwich', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('the survey date is the day that was picked', async ({ page }) => {
    await openApp(page);
    await newSurvey(page, 'Savanna exhibit', { plan: false });
    await openSettings(page);
    await page.fill('#setDate', '2026-03-31'); await page.locator('#setDate').blur();
    await expect(page.locator('#setDate')).toHaveValue('2026-03-31');
    await page.click('#backBtn');
    await expect(page.locator('#surveyList .scard')).toContainText('Mar 31, 2026');
  });
});

test('a survey name or client typed just before dropping a pin is kept', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit');
  await loadPlan(page);
  await openSettings(page);
  await page.evaluate(() => {   // in one go, well inside the half second before typing is saved
    const type = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
    type('svName', 'Lion house'); type('setClient', 'City Zoo');
    document.getElementById('addBtn').click();
  });
  await expect(page.locator('#svName')).toHaveValue('Lion house');
  await page.click('#backBtn');
  await expect(page.locator('#surveyList .scard')).toContainText('Lion house');
  await page.locator('#surveyList .scard').click();
  await expect(page.locator('#setClient')).toHaveValue('City Zoo');
});

test('a survey shared read-only shows its categories but they cannot be changed', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Savanna exhibit', { plan: false });
  await addPinNoPlan(page);
  await setCategory(page, 'Electrical');
  await closePin(page);
  await page.click('#backBtn');
  await page.evaluate(async () => {
    const { idb } = await import(new URL('js/db.js', location.href).href), { openSurvey } = await import(new URL('js/survey.js', location.href).href);
    const s = (await idb.all('surveys'))[0]; await idb.put('surveys', { ...s, readonly: true }); await openSurvey(s.id);
  });
  await page.locator('#stopList .stop').click();
  await expect(page.locator('#sCat')).toHaveValue('Electrical');
  await expect(page.locator('#sCat')).not.toBeEditable();
  await expect(page.locator('#sCatChips')).toBeHidden();
});
