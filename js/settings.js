/* Survey settings panel. */
import { $, esc, fmtDate, ls, surveyDay, toast, twoTap } from './util.js';
import { dropURL, idb } from './db.js';
import { S, touch } from './state.js';
import { expSoon } from './list.js';
import { renderMap, renderSurvey, sheetById, showList, syncSheet } from './sheets.js';
import { renderStops } from './plan.js';
import { debounce, flushSaves } from './stops.js';
import { releaseSheetBlobs } from './planfile.js';
import { addPendingDelete, keepSurvey, SYNC } from './sync.js';

/* ---------------- settings ---------------- */
/* Optional details for the report's cover page: field → where it's kept on the survey. */
const COVER = [['setClient', 'client'], ['setAddress', 'address'], ['setProjectNo', 'projectNo']];
const dayValue = iso => { const d = new Date(iso), z = n => String(n).padStart(2, '0'); return isNaN(+d) ? '' : `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
function renderSettings(full) {
  const s = S.cur;
  if (full || document.activeElement !== $('setSurveyor')) $('setSurveyor').value = s.surveyor || '';
  for (const [id, k] of COVER) if (full || document.activeElement !== $(id)) $(id).value = s[k] || '';
  if (full || document.activeElement !== $('setDate')) $('setDate').value = dayValue(surveyDay(s));
  $('setMeta').checked = s.reportMeta === true;
  $('setGps').checked = s.gps === true;
  $('replaceMap').textContent = s.mapId ? 'Replace this sheet' : 'Load plan';
  $('shareBox').hidden = !SYNC.available || !!s.readonly;
  $('setPublic').checked = !!s.public;
  $('keepInfo').textContent = s.remote && s.expiresAt
    ? `Saved to your account. It will be deleted from all devices on ${fmtDate(new Date(s.expiresAt).toISOString(), false)}, ${SYNC.keepDays || 30} days after its last change, unless you change it or keep it.`
    : 'Not uploaded to your account yet. That happens automatically when there is a signal.';
  $('keepRow').hidden = !expSoon(s);
  $('replaceHint').hidden = !(s.mapId && S.stops.some(p => p.x != null && p.sheetId === s.sheetId));
  renderSheetSettings(full);
}
function renderSheetSettings(full) {
  const box = $('sheetSettings'), s = S.cur;
  box.hidden = !s.sheets.length;
  const key = s.sheets.map(sh => sh.id + ':' + S.stops.filter(p => p.sheetId === sh.id && p.x != null).length).join('|');
  if (!full && key === S.sheetKey && box.contains(document.activeElement)) return;
  if (!full && key === S.sheetKey) return;
  S.sheetKey = key;
  box.innerHTML = `<span class="fl">Plan sheets</span>` + s.sheets.map(sh => {
    const n = S.stops.filter(p => p.sheetId === sh.id && p.x != null).length;
    return `<div class="shrow"><input class="field" data-id="${sh.id}" value="${esc(sh.name)}" maxlength="40" aria-label="Sheet name">
      <span class="sub">${n} pin${n === 1 ? '' : 's'}</span>
      ${n ? '' : `<button class="btn danger" data-del="${sh.id}">Remove</button>`}</div>`;
  }).join('') + `<div class="row"><button class="btn" id="setAddSheet">+ Add sheet</button></div>`;
  box.querySelectorAll('input[data-id]').forEach(inp => {
    inp.oninput = () => {
      const sh = S.cur && sheetById(inp.dataset.id); if (!sh) return;
      sh.name = inp.value.trim() || 'Sheet';   // at once: a redraw before the save (say, dropping a pin) refills the box from it
      debounce('sheet:' + sh.id, () => { const saved = touch(); if (S.cur) { renderMap(); renderStops(); } return saved; }, 400);
    };
  });
  box.querySelectorAll('button[data-del]').forEach(b => twoTap(b, 'Remove', 'Tap again', async () => {
    const id = b.dataset.del, sh = sheetById(id); if (!sh) return;
    s.sheets = s.sheets.filter(x => x.id !== id);
    if (s.sheetId === id) s.sheetId = s.sheets[0]?.id || null;
    syncSheet(); await touch();
    await releaseSheetBlobs(sh, s.sheets);
    $('mapPanel').dataset.mode = ''; S.sheetKey = ''; renderSurvey(true); toast('Sheet removed');
  }));
  $('setAddSheet').onclick = () => { S.fileMode = 'add'; $('mapFile').click(); };
}
/* Remove a survey and everything it uses from this device. */
async function deleteLocal(id) {
  const s = await idb.get('surveys', id);
  const stops = await idb.byIndex('stops', 'surveyId', id);
  for (const p of stops) { for (const b of (p.photos || [])) { await idb.del('blobs', b); dropURL(b); } await idb.del('stops', p.id); }
  if (s) for (const b of new Set([s.mapId, ...(s.sheets || []).flatMap(sh => [sh.mapId, sh.pdfId])].filter(Boolean))) { await idb.del('blobs', b); dropURL(b); }
  await idb.del('surveys', id);
}
async function deleteSurveyAction() {
  const s = S.cur; if (!s) return;
  try {
    flushSaves();
    if (!s.readonly && (s.remote || SYNC.available)) addPendingDelete(s.id); // also if its first upload may be in flight (a 404 clears it)
    await deleteLocal(s.id);
    toast(s.readonly ? 'Removed from this device' : s.remote ? 'Survey deleted on all your devices' : 'Survey deleted');
    showList();
  } catch (e) { toast('Could not delete: ' + (e.message || e)); }
}

/* Start-up wiring (event handlers and the like): main.js calls this once every module has loaded. */
function start() {
  $('setSurveyor').addEventListener('input', () => {
    if (!S.cur) return;
    S.cur.surveyor = $('setSurveyor').value.trim();
    debounce('surveyor', () => { if (!S.cur) return; ls.set('surveyor', S.cur.surveyor); $('svSurveyor').textContent = S.cur.surveyor ? 'Surveyor: ' + S.cur.surveyor : ''; return touch(); }, 500);
  });
  for (const [id, k] of COVER) $(id).addEventListener('input', () => {
    if (!S.cur) return;
    /* Kept on the survey at once, saved a moment later: a redraw in between (say, dropping a pin) refills these boxes from it */
    const v = $(id).value.trim(); if (v) S.cur[k] = v; else delete S.cur[k];
    debounce(k, () => touch(), 500);
  });
  /* An emptied date goes back to the day the survey was created. Desktop browsers send half-typed years (0002) as they go,
     and nothing at all for an unfinished or impossible date (badInput): those leave the saved date alone. */
  $('setDate').onchange = () => { const el = $('setDate'), v = el.value; if (!S.cur || el.validity.badInput || (v && v < '1900')) return; if (v) S.cur.date = v; else delete S.cur.date; touch(); };
  $('setDate').onblur = () => { if (S.cur) $('setDate').value = dayValue(surveyDay(S.cur)); };
  $('setMeta').onchange = () => { S.cur.reportMeta = $('setMeta').checked; touch(); };
  $('setGps').onchange = () => { S.cur.gps = $('setGps').checked; touch(); };
  $('setPublic').onchange = async () => {
    S.cur.public = $('setPublic').checked; await touch();
    toast(S.cur.public ? 'Public: the team will see it (read-only) once it syncs.' : 'Private: only you can see it now.', 3500);
  };
  $('keepBtn').onclick = () => keepSurvey(S.cur.id, $('keepBtn'));
  $('replaceMap').onclick = () => { S.fileMode = S.cur.mapId ? 'replace' : 'add'; $('mapFile').click(); };
  twoTap($('delSurvey'), 'Delete survey', 'Tap again to delete for good', deleteSurveyAction);
}

export { deleteLocal, deleteSurveyAction, renderSettings, start };
