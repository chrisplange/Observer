// How a pin's photos are laid out in the report: a two-column grid, two photos under the pin's details, then up to
// four a page, every photo whole on one page with its shape kept.
import { test, expect, openApp, newSurvey, addPinNoPlan, fillPin, buildReport, readPdf, pdfImageBoxes } from './helpers.js';

/* Photos of a given shape, drawn in the browser: portrait and landscape, as phones take them. */
async function photoFiles(page, sizes) {
  const urls = await page.evaluate(sizes => sizes.map(([w, h], i) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.fillStyle = `hsl(${i * 40},60%,50%)`; x.fillRect(0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.8);
  }), sizes);
  return urls.map((u, i) => ({ name: `p${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(u.split(',')[1], 'base64') }));
}

test('nine photos: two on the pin page, then four a page, none split across pages, shapes kept', async ({ page }) => {
  await openApp(page);
  await newSurvey(page, 'Entrance audit', { plan: false });
  await addPinNoPlan(page);
  const sizes = [[900, 1200], [1200, 900], [900, 1200], [1200, 900], [1200, 900], [900, 1200], [900, 1200], [900, 1200], [900, 1200]];
  await fillPin(page, { location: 'Entrance', notes: 'Window seat cushions are soiled.\n\nRecommendation: clean the cushions.', photos: await photoFiles(page, sizes) });
  await page.click('#sClose');

  const { bytes } = await buildReport(page);
  const text = await readPdf(page, bytes), boxes = await pdfImageBoxes(page, bytes);
  const onPage = n => text.findIndex(t => t.includes(`Photo ${n} `) || t.endsWith(`Photo ${n}`));
  const pinPage = text.findIndex(t => t.includes('Pin 1 — Entrance'));
  expect(['1.1', '1.2'].map(onPage)).toEqual([pinPage, pinPage]);
  expect(['1.3', '1.4', '1.5', '1.6'].map(onPage)).toEqual(Array(4).fill(pinPage + 1));
  expect(['1.7', '1.8', '1.9'].map(onPage)).toEqual(Array(3).fill(pinPage + 2));
  expect(text.length).toBe(pinPage + 3);

  // Every photo whole inside the page's margins (letter: 612 × 792 pt), two columns, shapes as taken
  const photos = boxes.slice(pinPage).flat().filter(b => b.w > 100);   // the logo in the header is small
  expect(photos).toHaveLength(9);
  photos.forEach((b, i) => {
    expect(b.y).toBeGreaterThanOrEqual(64);
    expect(b.y + b.h).toBeLessThanOrEqual(792 - 58);
    expect(b.x).toBeGreaterThanOrEqual(54 - 0.5);
    expect(b.x + b.w).toBeLessThanOrEqual(612 - 54 + 0.5);
    expect(b.w / b.h).toBeCloseTo(sizes[i][0] / sizes[i][1], 1);
  });
});
