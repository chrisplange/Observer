/* Building the PDF report. */
import { BRAND } from './config.js';
import { byCategory, catKey, catName, ctx2d, dropCanvas, fmtDate, isNote, loadImg, stopTag, surveyDay } from './util.js';
import { dimsText, dimVal, hasDims } from './dims.js';
import { blobURL, getBlob } from './db.js';
import { S } from './state.js';
import { drawMarksCanvas, photoMarks, photoName } from './photos.js';

/* ---------------- PDF report ---------------- */
async function reportImage(id, max, drawPins) {
  const b = await getBlob(id); if (!b) return null;
  const u = URL.createObjectURL(b); let c = null;
  try {
    const im = await loadImg(u);
    const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
    const ctx = ctx2d(c);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    if (drawPins) drawPins(ctx, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.8), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(u); dropCanvas(c); }
}
/* Draw one numbered pin whose tip sits at (px, py). */
function drawPin(ctx, px, py, r, p, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(r * 1.0)}px Inter, Helvetica, Arial, sans-serif`;
  const y = py - r * 1.4;
  ctx.strokeStyle = '#2B2927'; ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath(); ctx.moveTo(px, y + r); ctx.lineTo(px, py); ctx.stroke();
  ctx.beginPath(); ctx.arc(px, y, r, 0, Math.PI * 2);
  ctx.fillStyle = p.issue ? '#B0443B' : '#5C5650'; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.18); ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
  ctx.beginPath(); ctx.arc(px, y, r + Math.max(2, r * 0.18) / 2, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(1, r * 0.05); ctx.strokeStyle = '#2B2927'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillText(String(p.n), px, y + r * 0.05);
  ctx.restore();
}
function pinPainter(stops) {
  return (ctx, w, h) => {
    const r = Math.max(14, Math.max(w, h) * 0.016);
    for (const p of stops) if (p.x != null) drawPin(ctx, p.x * w, p.y * h, r, p);
  };
}
/* Fraction of the sheet's longer side shown in each stop's plan close-up. */
const SNIP_FRACTION = 0.28;
/* Report text. The report is set in Inter (fonts/report: static TTFs subset to Latin, Greek, Cyrillic, punctuation,
   arrows, common maths). INTER_CP lists the subset's code points; anything else gets a look-alike or '?'.
   If the TTFs can't load it falls back to jsPDF's built-in Helvetica, which only has WinAnsi (cp1252): one
   character outside it garbles the whole line, so usual offenders get look-alikes, accents it lacks are stripped. */
const PDF_SUB = { '′': "'", '″': '"', '‴': "'''", '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '−': '-', '‐': '-', '‑': '-', '‒': '-', '―': '—', 'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'ı': 'i', '\u00a0': ' ', '\u2009': ' ', '\u202f': ' ', '\u00ad': '', '\t': ' ', '\u2028': ' ', '\u2029': ' ' };
const CP1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const pdfOk = ch => ch === '\n' || (ch >= ' ' && ch <= '~') || (ch >= '\u00a0' && ch <= '\u00ff') || CP1252.includes(ch);
const INTER_CP = ('20-7e,a0-ac,ae-148,14a-1c3,1c5-24f,2bb-2bc,2c6-2dd,374-376,37a-37f,384-38a,38c,38e-3a1,3a3-3d7,3dc-3dd,3f0-3f6,3f9-3fa,3fc-479,' +
  '480-49d,4a0-4ff,52f,1e00-1e9b,1e9d-1f15,1f18-1f1d,1f20-1f45,1f48-1f4d,1f50-1f57,1f59,1f5b,1f5d,1f5f-1f7d,1f80-1fb4,1fb6-1fc4,1fc6-1fd3,' +
  '1fd6-1fdb,1fdd-1fef,1ff2-1ff4,1ff6-1ffe,2000-200a,2010-2027,202f-2055,2057,205f,2070-2071,2074-208e,2090-209c,20a0-20af,20b1-20b5,' +
  '20b8-20ba,20bc-20c0,2100-2101,2103,2105-2106,2109,2113,2116-2117,211e-2122,2126,212a-212b,212e,2132,213b,214d,2150-217f,2183-2186,' +
  '2189,2190-2199,21a9-21aa,21b0-21b1,21b3-21b5,21ba-21bb,21d0,21d2,21d4,21de-21df,21e4-21e5,21e7,21ea,2202,2205-2206,220f,2211-2212,' +
  '221a,221e,222b,2236,2248,2260,2264-2265,2295-2298').split(',').map(r => { const [a, b = a] = r.split('-').map(h => parseInt(h, 16)); return [a, b]; });
const interOk = ch => { const c = ch.codePointAt(0); return c === 10 || INTER_CP.some(([a, b]) => c >= a && c <= b); };
function pdfSafe(t, inter) {
  const ok = inter ? interOk : pdfOk;
  let o = '';
  for (const ch of String(t ?? '').normalize('NFC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\u20e3\ufe00-\ufe0f\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}\u{e0020}-\u{e007f}]/gu, '')) {
    if (inter && ok(ch)) { o += ch; continue; } // Inter has it: keep as typed
    if (ch in PDF_SUB) { o += PDF_SUB[ch]; continue; }
    if (ok(ch)) { o += ch; continue; }
    if (/\p{Extended_Pictographic}/u.test(ch)) continue; // emoji: leave out
    const b = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (inter && !b) continue; // stray combining mark
    o += b && [...b].every(ok) ? b : '?';
  }
  return o;
}
/* Inter TTFs as base64, fetched on the first report and kept for later ones. A failure isn't kept, so the next report retries. */
const REPORT_FONTS = { normal: 'Inter-Regular', bold: 'Inter-Bold', italic: 'Inter-Italic' };
let reportFonts = null;
async function loadReportFonts() {
  if (reportFonts) return reportFonts;
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const got = await Promise.all(Object.entries(REPORT_FONTS).map(async ([st, f]) => {
    const r = await fetch(`fonts/report/${f}.ttf`, AbortSignal.timeout ? { signal: AbortSignal.timeout(8000) } : {}); // a stalled fetch falls back too
    if (!r.ok) throw new Error(f + ' ' + r.status);
    const u = new Uint8Array(await r.arrayBuffer());
    if (u[0] !== 0 || u[1] !== 1 || u[2] !== 0 || u[3] !== 0) throw new Error(f + ' is not a TrueType font'); // e.g. a sign-in page
    return [st, b64(u)];
  }));
  return (reportFonts = Object.fromEntries(got));
}

async function buildReport(progress) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  let inter = false;
  try {
    const ff = await loadReportFonts();
    for (const [st, f] of Object.entries(REPORT_FONTS)) { doc.addFileToVFS(f + '.ttf', ff[st]); doc.addFont(f + '.ttf', 'Inter', st, undefined, 'Identity-H'); }
    inter = true;
  } catch (e) { console.warn('report font unavailable, using Helvetica', e); }
  const font = st => doc.setFont(inter ? 'Inter' : 'helvetica', st);
  { const t = doc.text, sp = doc.splitTextToSize, tw = doc.getTextWidth, f = x => Array.isArray(x) ? x.map(v => pdfSafe(v, inter)) : pdfSafe(x, inter); // every string is made safe once, here
    doc.text = function (x, ...a) { return t.call(this, f(x), ...a); };
    doc.splitTextToSize = function (x, ...a) { return sp.call(this, f(x), ...a); };
    doc.getTextWidth = function (x) { return tw.call(this, f(x)); }; }
  const W = 612, H = 792, M = 54, CW = W - 2 * M, CT = 64, BOTTOM = H - 58;
  /* Close-up of the plan around one stop's pin, cut from the full-resolution sheet. */
  /** @type {{ id: string, im: HTMLImageElement } | null} */
  let snipSheet = null; // only the sheet in use stays decoded
  const planSnip = async (sh, p, onSheet) => {
    if (snipSheet?.id !== sh.id) { if (snipSheet) snipSheet.im.src = ''; snipSheet = null; snipSheet = { id: sh.id, im: await loadImg(await blobURL(sh.mapId)) }; }
    const im = snipSheet.im, IW = im.naturalWidth, IH = im.naturalHeight;
    let cw = Math.round(Math.max(IW, IH) * SNIP_FRACTION), ch = Math.round(cw * 0.75);
    cw = Math.min(cw, IW); ch = Math.min(ch, IH, Math.round(cw * 1.5));   // a very narrow plan would make it taller than the page
    const sx = Math.max(0, Math.min(IW - cw, Math.round(p.x * IW - cw / 2)));
    const sy = Math.max(0, Math.min(IH - ch, Math.round(p.y * IH - ch / 2)));
    const outW = 800, outH = Math.round(800 * ch / cw), k = outW / cw;
    const c = document.createElement('canvas'); c.width = outW; c.height = outH;
    const ctx = ctx2d(c); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(im, sx, sy, cw, ch, 0, 0, outW, outH);
    for (const q of onSheet) {
      if (q.id === p.id) continue;
      const qx = (q.x * IW - sx) * k, qy = (q.y * IH - sy) * k;
      if (qx > -40 && qy > -10 && qx < outW + 40 && qy < outH + 60) drawPin(ctx, qx, qy, 24, q, 0.5);
    }
    const px = (p.x * IW - sx) * k, py = (p.y * IH - sy) * k;
    ctx.save(); ctx.strokeStyle = p.issue ? '#B0443B' : '#2B2927'; ctx.lineWidth = 6; ctx.setLineDash([18, 12]);
    ctx.beginPath(); ctx.arc(px, py - 30, 92, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    drawPin(ctx, px, py, 36, p);
    const data = c.toDataURL('image/jpeg', 0.82); dropCanvas(c);
    return { data, w: outW, h: outH };
  };
  const ACCENT = [43, 41, 39], BLACK = [43, 41, 39], MID = [110, 104, 98], DIV = [216, 211, 204], LO = [246, 244, 241], RED = [176, 68, 59], RED_SOFT = [247, 236, 234];
  /* Lumber & Light logo, rasterised once for the page headers. The report still builds if it can't load. */
  let logo = null;
  try {
    const im = await loadImg(BRAND.logo), lw = 528, lh = Math.round(lw * im.naturalHeight / im.naturalWidth);
    const lc = document.createElement('canvas'); lc.width = lw; lc.height = lh;
    lc.getContext('2d').drawImage(im, 0, 0, lw, lh);
    logo = { data: lc.toDataURL('image/png'), ar: lh / lw };
    lc.width = lc.height = 0;
  } catch (e) { logo = null; }
  const s = S.cur, stops = [...S.stops].sort((a, b) => a.n - b.n);
  const pins = stops.filter(p => !isNote(p)), notes = stops.filter(isNote);   // general notes: no spot on the plan, their own numbers
  const totalPhotos = stops.reduce((a, p) => a + (p.photos?.length || 0), 0);
  const issues = [...pins, ...notes].filter(p => p.issue);
  let y = CT;
  const ensure = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = CT; return true; } return false; };
  /* Tap a pin on the plan, an issue or a summary row to jump to that pin's details. Detail pages come last, so
     links are noted as the page is laid out and added once every pin's page is known. */
  const pageNo = () => doc.internal.getCurrentPageInfo().pageNumber;
  const jumps = [], pinAt = {};          // jumps: {page, x, y, w, h, id, num?: {x, y}}; pinAt[id] = {page, top}
  const marks = {};                      // where each part starts, for the contents page and bookmarks: marks[key] = {page, top}
  const mark = key => { marks[key] = { page: pageNo(), top: Math.max(0, y - 10) }; };
  const summaryPage = {}, detailPages = {};   // the summary page each pin's row is on; the first pin on each page of details
  const jump = (id, x, yy, w, h, num) => jumps.push({ page: pageNo(), x, y: yy, w, h, id, num });
  const sectionHead = (t, key, keep = 40) => {     // keep: room the heading and what follows it need together
    ensure(keep);
    if (key) mark(key);
    font('bold'); doc.setFontSize(12); doc.setTextColor(...BLACK);
    doc.text(clipLine(t, CW), M, y + 12);
    doc.setDrawColor(...ACCENT); doc.setLineWidth(1.5); doc.line(M, y + 18, M + CW, y + 18);
    y += 30;
  };

  const clipLine = (x, w) => { let t = String(x); if (doc.getTextWidth(t) <= w) return t; while (t && doc.getTextWidth(t + '…') > w) t = t.slice(0, -1); return t.trimEnd() + '…'; }; // one line, cut by letter: a long unbroken word can't push out what's before it
  const clip = (x, w, n) => { if (n === 1) return [clipLine(x, w)]; const l = doc.splitTextToSize(x, w); if (l.length > n) { l.length = n; l[n - 1] = l[n - 1].replace(/.{0,3}$/, '…'); } return l; }; // cut text ends in …
  const sheets = (s.sheets || []).filter(sh => sh.mapId);
  const multi = sheets.length > 1;
  const sheetName = id => (sheets.find(x => x.id === id) || {}).name || '';
  const onSheetText = p => { const n = sheetName(p.sheetId); return /^sheet\b/i.test(n) ? n : 'Sheet: ' + n; };   // not "Sheet: Sheet 1"
  const pinsOn = sh => stops.filter(p => p.sheetId === sh.id && p.x != null);
  const drawn = sheets.filter(sh => !multi || pinsOn(sh).length);         // sheets that get a page
  const groups = byCategory(pins), grouped = groups.some(g => g.name);
  const catTitle = g => g.name ? pdfSafe(g.name, inter).trim() || 'Unnamed category' : 'Uncategorized';   // a name of emoji alone leaves nothing to print
  const showMeta = s.reportMeta === true;                                  // GPS and times: only when asked for in Survey settings

  // Cover page: the project, then the contents
  doc.setFontSize(26); font('bold');
  const tl = clip(pdfSafe(s.name, inter).trim() || 'Untitled survey', CW - 48, 3), bandH = 76 + tl.length * 31;
  doc.setFillColor(...BLACK); doc.rect(M, y, CW, bandH, 'F');
  doc.setFontSize(9); doc.setTextColor(176, 170, 163);
  doc.text('SITE SURVEY REPORT', M + 24, y + 34, { charSpace: 1.4 });
  doc.setFontSize(26); doc.setTextColor(255, 255, 255);
  tl.forEach((l, i) => doc.text(l, M + 24, y + 68 + i * 31));
  y += bandH + 22;
  {
    const info = [['Client', s.client], ['Project number', s.projectNo], ['Site address', s.address], ['Surveyor', s.surveyor], ['Survey date', fmtDate(surveyDay(s), false)],
      ['Pins', pins.length], ['General notes', notes.length], ['Issues', issues.length]].filter(([, v]) => v);   // blanks and zeros are left out
    const cw = (CW - 24) / 2;
    for (let i = 0; i < info.length; i += 2) {
      let h = 0;
      info.slice(i, i + 2).forEach(([k, v], c) => {
        const x = M + c * (cw + 24);
        font('normal'); doc.setFontSize(8); doc.setTextColor(...MID); doc.text(k.toUpperCase(), x, y + 8, { charSpace: 0.6 });
        font('bold'); doc.setFontSize(11); doc.setTextColor(...BLACK);
        const vl = clip(String(v), cw, 3); vl.forEach((l, j) => doc.text(l, x, y + 23 + j * 14));
        h = Math.max(h, 23 + vl.length * 14);
      });
      y += h + 4;
    }
  }
  y += 12;
  /* Contents: laid out now, so the pages it needs are set aside, and filled in at the end, once every page number is known. */
  /** @type {{ t: string, key: string, sub?: boolean, page?: number, y?: number, h?: number }[]} */
  const toc = [];
  if (notes.length) toc.push({ t: 'General notes', key: 'notes' });
  drawn.forEach(sh => toc.push({ t: multi ? `Site plan — ${sh.name}` : 'Site plan', key: 'plan:' + sh.id }));
  if (issues.length) toc.push({ t: `Issues (${issues.length})`, key: 'issues' });
  if (pins.length) {
    toc.push({ t: 'Pin summary', key: 'summary' }, { t: 'Detailed observations', key: 'details' });
    if (grouped) groups.forEach((g, i) => toc.push({ t: catTitle(g), key: 'cat:' + i, sub: true }));
  }
  sectionHead('Contents', 'contents');
  for (const e of toc) {
    const h = e.sub ? 17 : 21;
    if (ensure(h)) sectionHead('Contents (continued)');
    Object.assign(e, { page: pageNo(), y, h }); y += h;
  }
  doc.addPage(); y = CT;

  // Stop details
  // A pin with photos starts on a fresh page (unless it's right under its section's heading), so its title never sits apart from its photos
  const hasPhotos = p => (p.photos?.length || 0) > 0;
  let done = 0, detailsTop = null;
  /* General notes and Detailed observations: each section opens with a heading, and its first entry sits right under it. */
  const section = (title, key) => { sectionHead(title, key); detailsTop = { page: pageNo(), y }; };
  /* Every further page of a pin's photos or notes says which pin it belongs to, and where that is. */
  const CONT_H = 28;
  const nextPage = p => {
    doc.addPage(); y = CT;
    if (!isNote(p)) detailPages[pageNo()] ??= p.id;
    const where = isNote(p) ? '' : multi && sheetName(p.sheetId) ? onSheetText(p) : '';
    doc.setFillColor(...(p.issue ? RED_SOFT : LO)); doc.rect(M, y, CW, 18, 'F');
    doc.setDrawColor(...(p.issue ? RED : BLACK)); doc.setLineWidth(1); doc.line(M, y, M + CW, y);
    font('normal'); doc.setFontSize(8.5); doc.setTextColor(...MID);
    const wl = where ? clip(where, 170, 1)[0] : '', ww = wl ? doc.getTextWidth(wl) + 16 : 0;
    if (wl) doc.text(wl, M + CW - 10, y + 12.5, { align: 'right' });
    font('bold'); doc.setFontSize(9.5); doc.setTextColor(...BLACK);
    const tail = ' (continued)';
    doc.text(clip(titleOf(p), CW - 20 - ww - doc.getTextWidth(tail), 1)[0] + tail, M + 10, y + 12.5);
    y += CONT_H;
  };
  const titleOf = p => `${stopTag(p)} — ${p.zone || (isNote(p) ? 'General note' : 'No location named')}`;
  const noteStyle = () => { font('normal'); doc.setFontSize(10.5); doc.setTextColor(...BLACK); };
  /* `head`: the category heading to put above this pin, when it's the first of its category. */
  const detail = async (p, head = null) => {
    const atStart = pageNo() === detailsTop.page && y === detailsTop.y;   // right under the section heading
    if (hasPhotos(p) && !atStart && y > CT) { doc.addPage(); y = CT; }
    const shp = p.x != null ? sheets.find(x => x.id === p.sheetId) : null;
    let snip = null;
    if (shp) { progress(`Adding plan detail for pin ${p.n}…`); try { snip = await planSnip(shp, p, pinsOn(shp)); } catch (_) {} }
    const sub = [];
    if (hasDims(p) && !isNote(p)) sub.push('Room: ' + dimsText(p, true));
    if (showMeta && p.gps) sub.push(`GPS ${p.gps.lat}, ${p.gps.lon} (±${p.gps.acc} m)`);
    if (catKey(p) && !head) sub.push('Category: ' + catName(p));
    if (multi && sheetName(p.sheetId)) sub.push(onSheetText(p));
    if (sheets.length && p.x == null && !isNote(p)) sub.push('not pinned on plan');
    font('normal'); doc.setFontSize(8.5);
    const subl = sub.length ? doc.splitTextToSize(sub.join('  ·  '), CW) : [];
    ensure((head ? 30 : 0) + 44 + subl.length * 11 + (snip ? 210 * snip.h / snip.w + 18 : 26));   // the headings never sit apart from what they head
    if (head) {
      mark(head.key);
      font('bold'); doc.setFontSize(11); doc.setTextColor(...BLACK); doc.text(clip(head.t, CW, 1)[0], M, y + 12);
      doc.setDrawColor(...DIV); doc.setLineWidth(1); doc.line(M, y + 19, M + CW, y + 19);
      y += 30;
    }
    if (!isNote(p)) detailPages[pageNo()] ??= p.id;
    pinAt[p.id] = { page: pageNo(), top: Math.max(0, y - 10) };
    doc.setFillColor(...(p.issue ? RED_SOFT : LO)); doc.rect(M, y, CW, 28, 'F');
    doc.setDrawColor(...(p.issue ? RED : BLACK)); doc.setLineWidth(p.issue ? 2.5 : 1.5); doc.line(M, y, M + CW, y);
    const when = showMeta ? fmtDate(p.createdAt) : '';
    let right = M + CW - 10;
    font('normal'); doc.setFontSize(8.5); doc.setTextColor(...MID);
    if (when) { doc.text(when, right, y + 18, { align: 'right' }); right -= doc.getTextWidth(when) + 12; }
    if (p.issue) { font('bold'); doc.setTextColor(...RED); doc.text('ISSUE', right, y + 18, { align: 'right', charSpace: 0.8 }); right -= doc.getTextWidth('ISSUE') + 16; }
    font('bold'); doc.setFontSize(11.5); doc.setTextColor(...BLACK);
    doc.text(clip(titleOf(p), right - M - 16, 1)[0], M + 10, y + 18);
    y += 38;
    if (subl.length) { font('normal'); doc.setFontSize(8.5); doc.setTextColor(...MID); for (const l of subl) { doc.text(l, M, y); y += 11; } y += 5; } else y += 2;
    if (snip) {
      // Plan close-up on the left, notes beside it
      const sw = 210, sh2 = sw * snip.h / snip.w;
      const top = y;
      doc.addImage(snip.data, 'JPEG', M, top, sw, sh2, undefined, 'FAST');
      doc.setDrawColor(...DIV); doc.setLineWidth(0.75); doc.rect(M, top, sw, sh2);
      font('normal'); doc.setFontSize(7.5); doc.setTextColor(...MID);
      doc.text(clipLine('Plan detail' + (multi ? ' — ' + shp.name : ''), sw), M, top + sh2 + 10);
      const nx = M + sw + 14, nw = CW - sw - 14;
      let ny = top, broke = false;
      if (p.note) {
        noteStyle();
        for (const line of doc.splitTextToSize(p.note, nw)) {
          if (ny + 15 > BOTTOM) { nextPage(p); ny = y; broke = true; noteStyle(); }
          doc.text(line, broke ? M : nx, ny + 10); ny += 14.5;
        }
      }
      y = (broke ? ny : Math.max(top + sh2 + 14, ny)) + 12;
    } else if (p.note) {
      noteStyle();
      for (const line of doc.splitTextToSize(p.note, CW)) { if (y + 15 > BOTTOM) { nextPage(p); y += 6; noteStyle(); } doc.text(line, M, y + 4); y += 14.5; }
      y += 8;
    }
    const ph = p.photos || [];
    /* Photos go in a grid of two columns. Each photo fits inside a cell (aspect ratio kept), sized so that two rows,
       captions included, fill a page under its "continued" bar: two photos under the pin's details, then up to four on each page after. A photo
       never splits across pages. A row that is just short of room on a page is shrunk a little to stay there. */
    const gap = 12, colW = (CW - gap) / 2;
    const CAP_H = 2 * 10.5, ROW_EXTRA = 6 + CAP_H + 8;           // gap above the caption, two caption lines, gap below
    const CELL_H = Math.floor((BOTTOM - CT - CONT_H - 2 * ROW_EXTRA) / 2), MIN_SCALE = 0.75;
    const loadPhoto = async j => {
      done++; progress(`Adding photo ${done} of ${totalPhotos}…`);
      const mk = photoMarks(p, ph[j]);
      let im = null; // one unreadable photo, or a phone out of image memory, skips that photo, not the report
      try { im = await reportImage(ph[j], 1400, mk.length ? (ctx, w, h) => drawMarksCanvas(ctx, w, h, mk) : null); } catch (e) { console.warn('photo skipped', e); }
      if (!im) return null;
      let w = colW, h = colW * im.h / im.w;
      if (h > CELL_H) { h = CELL_H; w = h * im.w / im.h; }
      return { im, w, h, label: `${stopTag(p, true)}.${j + 1}`, name: photoName(p, ph[j]) };
    };
    let rowsHere = 0, pageHere = pageNo();
    for (let i = 0; i < ph.length; i += 2) {
      const row = (await Promise.all(ph.slice(i, i + 2).map((_, k) => loadPhoto(i + k)))).filter(Boolean);
      if (!row.length) continue;
      doc.setFontSize(8.5);
      row.forEach(q => { font(q.name ? 'bold' : 'normal'); q.lines = doc.splitTextToSize(`Photo ${q.label}${q.name ? ' — ' + q.name : ''}`, colW); if (q.lines.length > 2) { q.lines.length = 2; q.lines[1] = q.lines[1].replace(/.{0,2}$/, '…'); } });
      const capH = Math.max(...row.map(q => q.lines.length)) * 10.5, imgH = Math.max(...row.map(q => q.h));
      if (pageNo() !== pageHere) { pageHere = pageNo(); rowsHere = 0; }   // the notes ran on to a new page
      let scale = 1;
      const room = BOTTOM - y - 6 - capH - 8;
      if (rowsHere >= 2 || room < imgH) {
        if (rowsHere < 2 && room >= imgH * MIN_SCALE) scale = room / imgH;
        else { nextPage(p); pageHere = pageNo(); rowsHere = 0; }
      }
      row.forEach((q, k) => {
        const x = M + k * (colW + gap), qw = q.w * scale, qh = q.h * scale;
        doc.addImage(q.im.data, 'JPEG', x, y, qw, qh, undefined, 'FAST');
        font(q.name ? 'bold' : 'normal'); doc.setFontSize(8.5); doc.setTextColor(...(q.name ? BLACK : MID));
        doc.text(q.lines, x, y + qh + 12, { lineHeightFactor: 1.2 });
      });
      y += imgH * scale + 6 + capH + 8; rowsHere++;
    }
    y += 14;
  };
  // General notes: what applies to the whole site comes first
  if (notes.length) section('General notes', 'notes');
  for (const p of notes) await detail(p);

  // Plan sheets with pins
  let plansDrawn = 0;
  for (const sh of drawn) {
    const onSheet = pinsOn(sh);
    progress(multi ? `Adding ${sh.name}…` : 'Adding the plan…');
    let img = null; try { img = await reportImage(sh.mapId, 3000, pinPainter(onSheet)); } catch (e) { console.warn('plan skipped', e); }
    if (img) {
      /* The first plan follows the general notes on the same page if there's room for it at a useful size */
      if (plansDrawn || (notes.length && BOTTOM - y < (BOTTOM - CT) * 0.6)) { doc.addPage(); y = CT; }
      else if (notes.length) y += 6;
      plansDrawn++;
      sectionHead(multi ? `Site plan — ${sh.name}` : 'Site plan', 'plan:' + sh.id);
      let w = CW, h = CW * img.h / img.w;
      font('italic'); doc.setFontSize(8.5);
      const cap = (multi ? `Pins on this sheet: ${onSheet.map(p => p.n).join(', ')}. ` : 'Numbered pins mark where each note and photo was taken. ') + (onSheet.some(p => p.issue) ? 'Red pins are issues. ' : '') + 'Tap a pin to go to its details.';
      const capl = doc.splitTextToSize(cap, CW), capH = 18 + (capl.length - 1) * 10;
      const maxH = BOTTOM - y - capH;
      if (h > maxH) { h = maxH; w = h * img.w / img.h; }
      const x = M + (CW - w) / 2;
      doc.addImage(img.data, 'JPEG', x, y, w, h, undefined, 'FAST');
      doc.setDrawColor(...DIV); doc.setLineWidth(0.75); doc.rect(x, y, w, h);
      { const k = w / img.w, r = Math.max(14, Math.max(img.w, img.h) * 0.016) * k, hr = Math.max(r * 1.25, 7);   // same pin size as pinPainter
        for (const p of onSheet) { const px = x + p.x * w, py = y + p.y * h, cy = py - r * 1.4; jump(p.id, px - hr, cy - hr, hr * 2, py - cy + hr); } }
      y += h + 12;
      font('italic'); doc.setFontSize(8.5); doc.setTextColor(...MID);
      doc.text(capl, M, y + 4);
      y += capH;
    }
  }

  if (plansDrawn && (issues.length || pins.length)) { doc.addPage(); y = CT; }

  // Issues
  if (issues.length) {
    ensure(30 + 60);
    mark('issues');
    font('bold'); doc.setFontSize(12); doc.setTextColor(...RED);
    doc.text(`Issues (${issues.length})`, M, y + 12);
    doc.setDrawColor(...RED); doc.setLineWidth(3); doc.line(M, y + 18, M + CW, y + 18);
    y += 30;
    for (const p of issues) {
      font('normal'); doc.setFontSize(10);
      let nl = p.note ? doc.splitTextToSize(p.note, CW - 44) : [];
      if (nl.length > 6) { nl = nl.slice(0, 6); nl[5] = nl[5].replace(/.{0,3}$/, '…'); }
      font('bold'); doc.setFontSize(10.5);
      const zl = doc.splitTextToSize(p.zone || (isNote(p) ? 'General note' : 'No location named'), CW - 44);
      font('normal'); doc.setFontSize(10);
      const dl = hasDims(p) && !isNote(p) ? doc.splitTextToSize(dimsText(p, true), CW - 44) : [];
      const h = 14 + zl.length * 13 + dl.length * 13 + nl.length * 13 + 14;
      ensure(Math.min(h, 120));
      const top = y;
      doc.setFillColor(...RED_SOFT); doc.rect(M, top, CW, h, 'F');
      doc.setFillColor(...RED); doc.rect(M, top, 3, h, 'F');
      doc.circle(M + 20, top + 17, 9, 'F');
      font('bold'); doc.setFontSize(isNote(p) ? 7.5 : 9); doc.setTextColor(255, 255, 255);
      doc.text(stopTag(p, true), M + 20, top + (isNote(p) ? 19.7 : 20.2), { align: 'center' });
      doc.setFontSize(10.5); doc.setTextColor(...BLACK);
      y = top + 20;
      for (const l of zl) { doc.text(l, M + 38, y); y += 13; }
      font('normal'); doc.setFontSize(10);
      if (dl.length) { doc.setTextColor(...MID); for (const l of dl) { doc.text(l, M + 38, y); y += 13; } doc.setTextColor(...BLACK); }
      for (const l of nl) { doc.text(l, M + 38, y); y += 13; }
      doc.setFontSize(8.5); doc.setTextColor(...MID);
      const lead = `${stopTag(p)}${!isNote(p) && multi && sheetName(p.sheetId) ? ' · ' + clipLine(sheetName(p.sheetId), 220) : ''} · details on page `;
      doc.text(lead, M + 38, y);
      jump(p.id, M, top, CW, h, { x: M + 38 + doc.getTextWidth(lead), y, size: 8.5, align: 'left' });
      y = Math.max(y, top + h) + 8;
    }
    y += 16;
  }

  // Summary table
  if (pins.length) {
  sectionHead('Pin summary', 'summary', 30 + 22 + 20 + 46);   // with the table's heading, a category and a row
  const anyDims = pins.some(hasDims);
  const cols = [{ t: '#', w: 30 }, { t: 'Location', w: 0 }];
  if (multi) cols.push({ t: 'Sheet', w: 80 });
  if (anyDims) cols.push({ t: 'Room (W × D · Clg)', w: 104 });
  cols.push({ t: 'Notes', w: 0 }, { t: 'Page', w: 42 });
  { const free = CW - cols.reduce((a, c) => a + c.w, 0); cols[1].w = Math.round(free * 0.38); cols[cols.length - 2].w = free - cols[1].w; }
  const cNote = cols.length - 2, cSheet = multi ? 2 : -1, cDim = anyDims ? (multi ? 3 : 2) : -1;
  const head = () => {
    doc.setFillColor(...BLACK); doc.rect(M, y, CW, 22, 'F');
    font('bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    let cx = M; for (const c of cols) { doc.text(c.t, cx + 7, y + 14.5); cx += c.w; }
    y += 22;
  };
  head();
  const catRow = (g, more) => {
    doc.setFillColor(...DIV); doc.rect(M, y, CW, 20, 'F');
    font('bold'); doc.setFontSize(9); doc.setTextColor(...BLACK);
    doc.text(clip(catTitle(g), CW - 100, 1)[0] + (more ? ' (continued)' : ` (${g.pins.length})`), M + 7, y + 13.5);
    y += 20;
  };
  for (const g of groups) g.pins.forEach((p, i) => {
    font('normal'); doc.setFontSize(9);
    const zl = doc.splitTextToSize(p.zone || '—', cols[1].w - 14).slice(0, 3);
    let nl = doc.splitTextToSize((p.note || '—').replace(/\s+/g, ' '), cols[cNote].w - 14);
    if (nl.length > 3) { nl = nl.slice(0, 3); nl[2] = nl[2].replace(/.{0,3}$/, '…'); }
    const shl = multi ? doc.splitTextToSize(sheetName(p.sheetId) || '—', cols[cSheet].w - 14).slice(0, 3) : [];
    let dml = [];
    if (anyDims) {
      const d = p.dims || {}, t = [];
      if (d.w || d.d) t.push([d.w, d.d].map(v => v ? dimVal(v) : '–').join(' × '));
      if (d.h) t.push('Clg ' + dimVal(d.h));
      dml = t.length ? t.flatMap(x => doc.splitTextToSize(x, cols[cDim].w - 14)).slice(0, 3) : ['—'];
    }
    const rh = Math.max(zl.length, nl.length, shl.length, dml.length) * 11.5 + 11;
    const first = grouped && i === 0;
    if (ensure(rh + (first ? 20 : 0))) { head(); if (grouped && !first) catRow(g, true); }
    if (first) catRow(g);
    summaryPage[p.id] = pageNo();
    font('normal'); doc.setFontSize(9);
    if (p.issue) { doc.setFillColor(...RED_SOFT); doc.rect(M, y, CW, rh, 'F'); doc.setFillColor(...RED); doc.rect(M, y, 3, rh, 'F'); }
    else if (i % 2 === 0) { doc.setFillColor(...LO); doc.rect(M, y, CW, rh, 'F'); }
    doc.setDrawColor(...DIV); doc.setLineWidth(0.5); doc.line(M, y + rh, M + CW, y + rh);
    doc.setTextColor(...BLACK);
    let cx = M;
    font('bold'); if (p.issue) doc.setTextColor(...RED); doc.text(String(p.n), cx + 7, y + 15); cx += cols[0].w;
    doc.text(zl, cx + 7, y + 15, { lineHeightFactor: 1.28 }); doc.setTextColor(...BLACK); cx += cols[1].w;
    font('normal');
    if (multi) { doc.text(shl, cx + 7, y + 15, { lineHeightFactor: 1.28 }); cx += cols[cSheet].w; }
    if (anyDims) { doc.text(dml, cx + 7, y + 15, { lineHeightFactor: 1.28 }); cx += cols[cDim].w; }
    doc.text(nl, cx + 7, y + 15, { lineHeightFactor: 1.28 }); cx += cols[cNote].w;
    jump(p.id, M, y, CW, rh, { x: cx + cols[cols.length - 1].w - 8, y: y + 15, size: 9, align: 'right' });   // page number filled in at the end
    y += rh;
  });
  y += 24;
  }

  // Detailed observations: always on a fresh page, so each of its pages is about pins only and can link back to the summary
  if (pins.length) {
    if (y > CT) { doc.addPage(); y = CT; }
    section('Detailed observations', 'details');
    for (const [gi, g] of groups.entries()) for (const [i, p] of g.pins.entries()) await detail(p, grouped && i === 0 ? { t: catTitle(g), key: 'cat:' + gi } : null);
  }

  if (snipSheet) snipSheet.im.src = ''; snipSheet = null;
  for (const j of jumps) {
    const to = pinAt[j.id]; if (!to) continue;
    doc.setPage(j.page);
    doc.link(j.x, j.y, j.w, j.h, { pageNumber: to.page, top: to.top });
    if (j.num) { font('bold'); doc.setFontSize(j.num.size); doc.setTextColor(...BLACK); doc.text(String(to.page), j.num.x, j.num.y, { align: j.num.align }); }
  }
  // Contents: page numbers and links, now that they're known, and the same list as PDF bookmarks
  /* jsPDF writes bookmark titles as plain strings, which some letters break (č holds a line-break byte): hex is always safe */
  doc.outline.makeString = t => '<FEFF' + [...Array(t.length).keys()].map(i => t.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
  let parent = null;
  for (const e of toc) {
    const to = marks[e.key], x = M + (e.sub ? 16 : 0);
    doc.setPage(e.page);
    font(e.sub ? 'normal' : 'bold'); doc.setFontSize(e.sub ? 9.5 : 10.5); doc.setTextColor(...BLACK);
    const t = clip(e.t, CW - 60, 1)[0], num = to ? String(to.page) : '—';   // — : a plan picture that couldn't be read
    doc.text(t, x, e.y + 13); doc.text(num, M + CW, e.y + 13, { align: 'right' });
    doc.setDrawColor(...DIV); doc.setLineWidth(0.75); doc.setLineDashPattern([1, 3], 0);
    doc.line(x + doc.getTextWidth(t) + 8, e.y + 13, M + CW - doc.getTextWidth(num) - 8, e.y + 13);
    doc.setLineDashPattern([], 0);
    if (!to) continue;
    doc.link(M, e.y, CW, e.h, { pageNumber: to.page, top: to.top });
    const item = doc.outline.add(e.sub ? parent : null, e.t, { pageNumber: to.page });
    if (!e.sub) parent = item;
  }
  // Header + footer on every page
  const N = doc.getNumberOfPages();
  for (let i = 1; i <= N; i++) {
    doc.setPage(i);
    font('bold'); doc.setFontSize(9); doc.setTextColor(...BLACK);
    doc.text(BRAND.name, M, 38);
    const cw = doc.getTextWidth(BRAND.name);
    font('normal'); doc.setTextColor(...MID);
    doc.text('  |  ' + BRAND.tagline, M + cw, 38);
    if (logo) { const lw = 33, lh = lw * logo.ar; doc.addImage(logo.data, 'PNG', M + CW - lw, 40 - lh, lw, lh, 'llogo'); }
    if (i > (toc.at(-1)?.page ?? 1)) {   // ways back, on every page after the contents
      font('normal'); doc.setFontSize(8.5); doc.setTextColor(...BLACK); doc.setDrawColor(...MID); doc.setLineWidth(0.5);
      let rx = M + CW - 33 - 16;
      const back = (t, to) => {
        const w = doc.getTextWidth(t);
        doc.text(t, rx, 38, { align: 'right' }); doc.line(rx - w, 40, rx, 40);
        doc.link(rx - w - 7, 20, w + 14, 26, { pageNumber: to.page, top: to.top });
        rx -= w + 16;
      };
      back('Contents', marks.contents);
      const id = detailPages[i];   // a page of details: back to the part of the summary its first pin is on
      if (id) back('Back to pin summary', summaryPage[id] === marks.summary.page ? marks.summary : { page: summaryPage[id], top: 0 });
    }
    doc.setDrawColor(...ACCENT); doc.setLineWidth(1); doc.line(M, 46, M + CW, 46);
    doc.setLineWidth(0.5); doc.line(M, H - 44, M + CW, H - 44);
    font('normal'); doc.setFontSize(8.5); doc.setTextColor(...MID);
    const foot = [s.name ? clip(s.name, 260, 1)[0] : '', BRAND.site || (showMeta ? 'Generated ' + fmtDate(new Date().toISOString()) : '')].filter(Boolean).join('  ·  ');
    if (foot) doc.text(foot, M, H - 30);
    doc.text(`Page ${i} of ${N}`, M + CW, H - 30, { align: 'right' });
  }
  return doc.output('blob');
}

export { buildReport };
