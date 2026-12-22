/* Pins (called stops in the code): creating them, the pin editor, saving edits, GPS, room dimensions. */
import { $, appear, catKey, catName, esc, fmtDate, isNote, ls, stopTag, storageMsg, toast, twoTap, uid, vanish } from './util.js';
import { DIM_KEYS, dimsText, hasDims } from './dims.js';
import { dropURL, hydrate, idb } from './db.js';
import { S, sel, touch } from './state.js';
import { renderMap, renderSurvey, sheetById, syncSheet } from './sheets.js';
import { renderStops, startMove } from './plan.js';
import { openLightbox, photoMarks, photoName } from './photos.js';
import { driveSoon } from './drive.js';
import { scheduleSync } from './sync.js';
import { stripSync } from './files.js';
import { applyUpdate } from './shell.js';

/* ---------------- stops ---------------- */
/* The number for the next pin (or general note): one past the highest there is, and past any that has been in a report, so a
   number someone has seen never comes to mean another pin. A pin deleted before any report gives its number back. */
const TOP = general => (general ? 'reportedNote' : 'reportedPin');
const topNumber = general => S.stops.filter(p => isNote(p) === general).reduce((m, p) => Math.max(m, p.n || 0), 0);
const nextNumber = general => Math.max(topNumber(general), S.cur[TOP(general)] || 0) + 1;
/* A report of the open survey has been made: remember how far its numbers went. */
function markReported() {
  if (!S.cur || S.cur.readonly) return;
  let changed = false;
  for (const g of [false, true]) { const n = topNumber(g); if (n > (S.cur[TOP(g)] || 0)) { S.cur[TOP(g)] = n; changed = true; } }
  return changed ? touch() : undefined;
}
/* `general`: a general note (no spot on the plan, numbered apart from the pins). */
async function createStop(x, y, kind, general = false) {
  const n = nextNumber(general);
  const st = { id: uid(), surveyId: S.cur.id, n, x, y, sheetId: x != null ? S.cur.sheetId : null, zone: '', note: '', photos: [], issue: false, createdAt: new Date().toISOString(), gps: null };
  if (general) st.general = true;
  try { await idb.put('stops', st); } catch (e) { renderSurvey(); return toast(storageMsg(e)); }
  S.stops.push(st); await touch();
  if (kind && x != null) S.land = { id: st.id, kind };
  S.fresh = st.id;
  S.selId = st.id; renderSurvey(); openSheet();
  $('sZone').focus();
  if (S.cur.gps === true && !general && navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(async pos => {
      const cur = S.stops.find(p => p.id === st.id); if (!cur) return;
      cur.gps = { lat: +pos.coords.latitude.toFixed(6), lon: +pos.coords.longitude.toFixed(6), acc: Math.round(pos.coords.accuracy) };
      await saveStopQ(cur);
      if (S.selId === cur.id) renderGps(cur);
    }, () => {}, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
  }
}
/* Throws (after showing the error) so callers know the stop was not written. */
function saveStop(st) { return tracked(writeStop(st), st.id); }
async function writeStop(st) {
  if (S.cur?.readonly && S.cur.id === st.surveyId) return;
  try { await idb.put('stops', JSON.parse(JSON.stringify(st))); }
  catch (e) { $('sSaved').textContent = 'Not saved'; toast(storageMsg(e)); throw e; }
  if (S.selId === st.id) $('sSaved').textContent = 'Saved on this device';
  await (S.cur && S.cur.id === st.surveyId ? touch() : touchClosed(st.surveyId));
}
const saveStopQ = st => saveStop(st).catch(() => {}); // fire-and-forget: the error is already shown
/* Mark a survey that is no longer open as edited (e.g. a photo finished saving after Back). */
async function touchClosed(id) {
  try {
    const r = await idb.get('surveys', id); if (!r || r.readonly) return;
    r.updatedAt = new Date().toISOString(); r.seq = (r.seq || 0) + 1;
    await idb.put('surveys', r); scheduleSync(5000); driveSoon();
  } catch (e) { toast(storageMsg(e)); }
}
const pending = new Map();
function schedule(st) {
  clearTimeout(pending.get(st.id));
  $('sSaved').textContent = 'Saving…';
  pending.set(st.id, setTimeout(() => { pending.delete(st.id); saveStopQ(st); }, 400));
}
function flushSaves() {
  const done = flushLater();
  for (const [id, t] of pending) {
    clearTimeout(t); pending.delete(id);
    const st = S.stops.find(p => p.id === id); if (st) done.push(saveStopQ(st));
  }
  return Promise.all(done);
}
/* Debounced survey-field saves (name, surveyor, sheet names), keyed so flushSaves can run them now. */
const later = new Map();
function debounce(key, fn, ms) { clearTimeout(later.get(key)?.t); later.set(key, { fn, t: setTimeout(() => { later.delete(key); tracked(fn()); }, ms) }); }   // fn returns its save's promise
function flushLater() { const done = []; for (const [k, v] of later) { clearTimeout(v.t); later.delete(k); done.push(tracked(v.fn())); } return done; }
/* Saves under way: promise → the pin's id ('' for the survey's own fields). */
const under = new Map();
function tracked(p, id = '') {
  const q = Promise.resolve(p); under.set(q, id);
  const end = () => under.delete(q); q.then(end, end);
  return q;
}
/* The app is being hidden, closed or reloaded. The browser may stop before IndexedDB has finished, so whatever isn't
   saved yet is first noted in localStorage, which is written on the spot. The note goes once the saves are in; if they
   never finish, recoverUnsaved() puts it back the next time the app opens. */
const NOTE = 'unsaved';
function flushOnHide() {
  const ids = new Set([...pending.keys(), ...under.values()].filter(Boolean)), stops = S.stops.filter(p => ids.has(p.id));
  const busy = pending.size || later.size || under.size;
  if (!busy || !S.cur || S.cur.readonly) { flushSaves(); return; }
  const note = JSON.stringify({ at: new Date().toISOString(), survey: S.cur, stops });
  ls.set(NOTE, note);
  flushSaves();
  Promise.allSettled([...under.keys()]).then(() => { if (ls.get(NOTE) === note) ls.del(NOTE); });
}
/* Runs once, before the first screen is drawn. Skipped if the survey is gone or was changed after the note was made. */
async function recoverUnsaved() {
  const raw = ls.get(NOTE); if (!raw) return;
  try {
    const { at, survey, stops } = JSON.parse(raw), cur = await idb.get('surveys', survey.id);
    if (cur && !cur.readonly && Date.parse(cur.updatedAt) <= Date.parse(at) + 2000) {   // the saves it was made with may have got part of the way
      for (const p of stops) if (await idb.has('stops', p.id)) await idb.put('stops', p);
      const own = stripSync(cur), sync = Object.fromEntries(Object.entries(cur).filter(([k]) => !(k in own)));   // sync's own bookkeeping stays as stored
      await idb.put('surveys', { ...stripSync(survey), ...sync, updatedAt: at, seq: Math.max(cur.seq || 0, survey.seq || 0) + 1 });
    }
  } catch (e) { console.warn('unsaved edits could not be put back', e); }
  ls.del(NOTE);
}

function openStop(id) { flushSaves(); const ps = S.stops.find(x => x.id === id); if (ps && ps.sheetId && S.cur.sheetId !== ps.sheetId && sheetById(ps.sheetId)) { S.cur.sheetId = ps.sheetId; syncSheet(); S.zoom = 1; touch(false); } S.selId = id; S.armed = false; renderSurvey(); openSheet(); }
function openSheet() { appear($('sheet')); $('sheet').scrollTop = 0; document.body.classList.add('editing'); renderSheet(true); }
function closeSheet() { flushSaves(); vanish($('sheet')); document.body.classList.remove('editing'); S.selId = null; setTimeout(applyUpdate, 300); scheduleSync(1500); }
/* After Done: show the plan (or, with no plan, the top of the survey with + New stop). */
function backToPlan() {
  requestAnimationFrame(() => {
    const target = S.cur && S.cur.mapId ? $('mapPanel') : null;
    if (!target) { window.scrollTo({ top: 0 }); return; }
    const bar = /** @type {HTMLElement | null} */ (document.querySelector('#surveyView .topbar'));
    const y = target.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 8;
    window.scrollTo({ top: Math.max(0, y) });
  });
}

function renderGps(p) {
  $('sGps').textContent = p.gps ? `GPS ${p.gps.lat}, ${p.gps.lon} (±${p.gps.acc} m)` : (S.cur.gps === true && !isNote(p) ? 'GPS: waiting for a fix (optional)' : '');
}
function renderSheet(full) {
  const p = sel(); if (!p) { $('sheet').hidden = true; document.body.classList.remove('editing'); return; }
  const gen = isNote(p);
  $('sNum').textContent = stopTag(p);
  $('sheet').setAttribute('aria-label', gen ? 'General note' : 'Pin details');
  $('sZoneLbl').textContent = gen ? 'Title' : 'Location';
  $('sZone').placeholder = gen ? 'e.g. Access and parking' : 'e.g. Main viewing deck';
  $('sNote').placeholder = gen ? 'Anything that isn’t about one spot: access, weather, general condition…' : 'Conditions, power, mounting, sightlines…';
  $('sIssue').setAttribute('aria-label', gen ? 'Flag this note as an issue' : 'Flag this pin as an issue');
  if (full && !$('sDel').classList.contains('confirm')) $('sDel').textContent = gen ? 'Delete note' : 'Delete pin';
  $('sWhen').textContent = fmtDate(p.createdAt);
  if (full || document.activeElement !== $('sZone')) $('sZone').value = p.zone || '';
  if (full || document.activeElement !== $('sNote')) $('sNote').value = p.note || '';
  for (const [k] of DIM_KEYS) { const el = $('sDim' + k.toUpperCase()); if (full || document.activeElement !== el) el.value = (p.dims && p.dims[k]) || ''; }
  if (full) $('sDims').open = false;                       // tucked away each time a stop opens
  renderDimSum(p);
  const ph = p.photos || [];
  $('sPhotos').innerHTML = ph.map((id, i) => { const n = photoMarks(p, id).length; return `<button data-i="${i}" aria-label="Open photo ${i + 1}${n ? `, ${n} mark${n === 1 ? '' : 's'}` : ''}"><img data-blob="${id}" alt="">${photoName(p, id) ? `<span class="cap">${esc(photoName(p, id))}</span>` : ''}${n ? `<span class="mk">↗${n > 1 ? n : ''}</span>` : ''}</button>`; }).join('');
  $('sPhotos').querySelectorAll('button').forEach(b => (b.onclick = () => openLightbox(+b.dataset.i)));
  hydrate($('sPhotos'));
  const zones = gen ? [] : [...new Set(S.stops.filter(x => !isNote(x)).map(x => x.zone).filter(Boolean))].filter(z => z !== p.zone).slice(-6);
  $('sChips').innerHTML = zones.map(z => `<button class="zchip" type="button">${esc(z)}</button>`).join('');
  $('sChips').querySelectorAll('.zchip').forEach((c, i) => (c.onclick = () => { $('sZone').value = zones[i]; setZone(zones[i]); }));
  if (full || document.activeElement !== $('sCat')) $('sCat').value = p.category || '';
  $('sCatBox').hidden = gen; $('sCatChips').hidden = gen || !!S.cur.readonly;
  renderCatChips(p);
  renderGps(p);
  $('sIssue').checked = !!p.issue; $('sIssueBox').classList.toggle('on', !!p.issue);
  $('sMove').hidden = !S.cur.mapId || gen;
  const ro = !!S.cur.readonly;
  for (const id of ['sZone', 'sCat', 'sNote', 'sDimW', 'sDimD', 'sDimH']) $(id).readOnly = ro;
  $('sDims').hidden = gen || (ro && !hasDims(p));
  $('sIssue').disabled = ro; $('sChips').hidden = ro;
  $('sMove').textContent = p.x == null ? 'Place on plan' : 'Move pin';
  if (full) { $('sStatus').textContent = ''; $('sStatus').className = 'status'; $('sSaved').textContent = ''; }
}
/* Collapsed row shows what's filled in, so the twirl never hides data. */
function renderDimSum(p) { const t = hasDims(p) ? dimsText(p) : 'Optional'; const el = $('sDimSum'); el.textContent = t; el.classList.toggle('set', hasDims(p)); }
/* The last few categories used in this survey, as buttons, so every pin gets the same spelling. */
function renderCatChips(p) {
  const used = new Map();
  if (!isNote(p)) for (const x of [...S.stops].reverse()) if (used.size < 8 && catKey(x) && catKey(x) !== catKey(p) && x.id !== p.id && !used.has(catKey(x))) used.set(catKey(x), catName(x));
  const cats = [...used.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  $('sCatChips').innerHTML = cats.map(c => `<button class="zchip" type="button">${esc(c)}</button>`).join('');
  $('sCatChips').querySelectorAll('.zchip').forEach((b, i) => (b.onclick = e => { $('sCat').value = cats[i]; setCat(cats[i]); renderCatChips(p); if (e.detail === 0) $('sCat').focus(); }));   // pressed with a keyboard: the button is gone, so keep the place
}
function setCat(v) { const p = sel(); if (!p || isNote(p)) return; if (v) p.category = v; else delete p.category; schedule(p); renderStops(); }
function setZone(v) { const p = sel(); if (!p) return; p.zone = v; if (!isNote(p)) S.lastZone = v; schedule(p); renderStops(); }

function renderIssueCount() {
  const n = S.stops.filter(p => p.issue).length;
  $('cIssues').textContent = n; $('cIssuesWrap').hidden = !n;
  $('cIssuesLbl').textContent = n === 1 ? ' issue' : ' issues';
}

/* Start-up wiring (event handlers and the like): main.js calls this once every module has loaded. */
function start() {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnHide(); });
  window.addEventListener('pagehide', flushOnHide);
  $('sClose').onclick = () => { closeSheet(); renderSurvey(); backToPlan(); };
  $('sZone').addEventListener('input', e => setZone(e.target.value.trim()));
  $('sCat').addEventListener('input', e => setCat(e.target.value.trim()));
  $('sCat').addEventListener('blur', () => { flushSaves(); });
  $('sNote').addEventListener('input', e => { const p = sel(); if (!p) return; p.note = e.target.value; schedule(p); });
  $('sZone').addEventListener('blur', () => { flushSaves(); });
  $('sNote').addEventListener('blur', () => { flushSaves(); renderStops(); });
  for (const [k] of DIM_KEYS) {
    const el = $('sDim' + k.toUpperCase());
    el.addEventListener('input', () => {
      const p = sel(); if (!p) return;
      const v = el.value.trim(), d = { ...(p.dims || {}) };
      if (v) d[k] = v; else delete d[k];
      if (Object.keys(d).length) p.dims = d; else delete p.dims;
      schedule(p); renderDimSum(p);
    });
    el.addEventListener('blur', () => { flushSaves(); renderStops(); });
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return; e.preventDefault();
      const next = { W: 'sDimD', D: 'sDimH' }[k.toUpperCase()];
      if (next) $(next).focus(); else el.blur();
    });
  }
  $('sIssue').onchange = async () => {
    const p = sel(); if (!p) return;
    p.issue = $('sIssue').checked;
    $('sIssueBox').classList.toggle('on', p.issue);
    await saveStopQ(p);
    renderMap(); renderStops(); renderIssueCount();
  };
  $('sMove').onclick = startMove;
  twoTap($('sDel'), () => isNote(sel()) ? 'Delete note' : 'Delete pin', 'Tap again to delete', async () => {
    const p = sel(); if (!p) return;
    try {
      for (const id of (p.photos || [])) { await idb.del('blobs', id); dropURL(id); }
      await idb.del('stops', p.id);
      S.stops = S.stops.filter(x => x.id !== p.id);
      closeSheet(); await touch(); renderSurvey(); toast(stopTag(p) + ' deleted');
    } catch (e) { toast('Could not delete: ' + (e.message || e)); }
  });
}

export { backToPlan, closeSheet, createStop, debounce, flushSaves, markReported, nextNumber, openStop, recoverUnsaved, renderIssueCount, renderSheet, saveStop, saveStopQ, start };
