// db.js — all Supabase database operations
// Each function tries Supabase first, falls back to localStorage

// Emailed sign-in links end in "#access_token=...". A link requested from a page
// that already had a "#section" in its address comes back as
// "#section#access_token=...", which the auth library can't read. Tidy it up
// before the library looks.
let _linkError = ''; // why an emailed link didn't work, if it didn't
(function tidyAuthHash() {
  try {
    const h = window.location.hash || '';
    const at = Math.max(h.lastIndexOf('#access_token='), h.lastIndexOf('#error='));
    if (at > 0) history.replaceState(null, '', window.location.pathname + window.location.search + h.slice(at));
    if (at >= 0 && h.slice(at).startsWith('#error=')) _linkError = new URLSearchParams(h.slice(at + 1)).get('error_code') || 'error';
  } catch (e) {}
})();

// A request that never answers would leave the app stuck on a blank page, so
// reads and sign-in checks give up after a while and the normal error handling
// (offline copy, retry) takes over. Writes are left alone: they are queued, and
// cutting one off could make it run twice.
const REQUEST_TIMEOUT_MS = 10000;
function fetchWithTimeout(url, opts) {
  const o = opts || {};
  const isRead = !o.method || o.method === 'GET' || /\/auth\/v1\/token\?grant_type=refresh_token/.test(String(url));
  if (!isRead || o.signal) return fetch(url, o);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { ...o, signal: ctl.signal }).finally(() => clearTimeout(timer));
}
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { fetch: fetchWithTimeout } });

// ── SYNC STATUS ───────────────────────────────────────────────────────────────
let _online = navigator.onLine;
window.addEventListener('online',  () => { _online = true;  syncPendingWrites(); });
window.addEventListener('offline', () => { _online = false; showSyncStatus('Offline — saved locally'); });

function showSyncStatus(msg) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.textContent = msg;
  el.style.opacity = '1';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.opacity = '0'; }, 3000);
}

// Pending writes queue for offline support
const PENDING_KEY = 'progrex_pending';
function getPending() { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch(e) { return []; } }
function setPending(q) { try { if (q.length) localStorage.setItem(PENDING_KEY, JSON.stringify(q)); else localStorage.removeItem(PENDING_KEY); } catch(e) {} }
function addPending(op) { const q = getPending(); q.push(op); setPending(q); }
function clearPending() { try { localStorage.removeItem(PENDING_KEY); } catch(e) {} }

// Ops the server keeps rejecting with a permanent error (constraint, RLS,
// bad request) are moved here after MAX_TRIES so one bad row can't block the
// whole queue. Network errors and transient server errors never count.
const FAILED_KEY = 'progrex_failed';
const MAX_TRIES = 5;
function getFailed() { try { return JSON.parse(localStorage.getItem(FAILED_KEY) || '[]'); } catch(e) { return []; } }
function failedCount() { return getFailed().length; }
function parkFailed(op) {
  try { const f = getFailed(); f.push(op); localStorage.setItem(FAILED_KEY, JSON.stringify(f)); } catch(e) {}
}

// Postgres classes 22 (bad data), 23 (constraint), 42 (permission/schema) and
// PostgREST PGRST1xx/2xx (bad request/schema) fail the same way every time.
// Anything else (5xx, network, PGRST301 expired JWT) is treated as transient.
function isPermanentError(err) {
  const code = String((err && err.code) || '');
  return /^(22|23|42)/.test(code) || /^PGRST[12]\d\d$/.test(code);
}

// Runs one queued/immediate operation. Returns true on success.
// supabase-js reports failures as { error } instead of throwing, so check both.
// A column the database doesn't have yet (migration not run):
// PostgREST says PGRST204, Postgres says 42703.
function isUnknownColumnError(err) {
  const code = String((err && err.code) || '');
  return code === 'PGRST204' || code === '42703';
}
// Columns added by a migration that may not have been run yet. Upserts that
// fail on them are retried without them, so saving never breaks.
const OPTIONAL_COLS = { tasks: ['priority', 'description', 'subtasks', 'series_id', 'recur_freq', 'series_until'] };
const _legacySchema = {}; // table -> true while the DB lacks the new columns (re-checked on every load)
function stripOptional(table, data) {
  const strip = row => { const out = { ...row }; (OPTIONAL_COLS[table] || []).forEach(c => { delete out[c]; }); return out; };
  return Array.isArray(data) ? data.map(strip) : strip(data);
}
// Shown once per page load when the new task columns are missing, so the
// user knows those fields stay on this device until the migration is run.
let _legacyNoticeShown = false;
function notifyLegacySchema() {
  if (_legacyNoticeShown || typeof document === 'undefined' || !document.body) return;
  _legacyNoticeShown = true;
  try {
    const el = document.createElement('div');
    el.id = 'legacy-schema-notice';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:900;max-width:min(92vw,460px);padding:10px 36px 10px 14px;border-radius:10px;background:#1f2937;color:#fff;font-size:13px;line-height:1.4;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    el.textContent = "New task fields aren't syncing yet — they're saved on this device only.";
    const x = document.createElement('button');
    x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '×';
    x.style.cssText = 'position:absolute;right:8px;top:6px;background:none;border:0;color:#fff;font-size:18px;cursor:pointer';
    x.onclick = () => el.remove();
    el.appendChild(x);
    document.body.appendChild(el);
  } catch(e) {}
}

async function runOp(op) {
  try {
    let res;
    if (op.type === 'upsert') {
      const data = _legacySchema[op.table] ? stripOptional(op.table, op.data) : op.data;
      const doUpsert = d => op.options ? sb.from(op.table).upsert(d, op.options) : sb.from(op.table).upsert(d);
      res = await doUpsert(data);
      if (res && res.error && OPTIONAL_COLS[op.table] && !_legacySchema[op.table] && isUnknownColumnError(res.error)) {
        _legacySchema[op.table] = true;
        notifyLegacySchema();
        console.warn(`Progrex: the "${op.table}" table is missing new columns. Run supabase/migrations/20261208_tasks_phase1.sql. Saving without them for now.`);
        res = await doUpsert(stripOptional(op.table, op.data));
      }
    } else if (op.type === 'delete') {
      let q = sb.from(op.table).delete().eq('id', op.id);
      if (op.userId) q = q.eq('user_id', op.userId);
      res = await q;
    } else {
      return true; // unknown op: drop it
    }
    if (res && res.error) {
      if (isPermanentError(res.error)) op.tries = (op.tries || 0) + 1;
      return false;
    }
    return true;
  } catch(e) {
    return false;
  }
}

// Retry the queue every 30s while it has ops and we are online.
const RETRY_MS = 30000;
let _retryTimer = null;
let _syncing = false;
function scheduleSync(delay) {
  clearTimeout(_retryTimer);
  _retryTimer = setTimeout(() => { _retryTimer = null; syncPendingWrites(); }, delay);
}

// Try the write now if online. If anything is already queued (or a sync is
// running), queue behind it so writes always reach the server in order.
let _inflight = 0; // direct writes still waiting on the server
let _writeSeq = 0; // bumps on every write, so a reload can tell a write happened meanwhile
async function writeOrQueue(op, okMsg) {
  _writeSeq++;
  if (_online && !_syncing && !_inflight && !getPending().length) {
    _inflight++;
    let ok;
    try { ok = await runOp(op); } finally { _inflight--; }
    if (ok) {
      if (okMsg) showSyncStatus(okMsg);
      // Writes queued while this one was in flight can go now
      if (getPending().length) syncPendingWrites();
      return true;
    }
    // Failed: put it AHEAD of anything queued while it was in flight,
    // so the server still sees writes in the order the user made them.
    setPending([op, ...getPending()]);
    showSyncStatus('Sync failed — will retry');
    scheduleSync(RETRY_MS);
    return false;
  }
  addPending(op);
  if (_online && !_inflight) syncPendingWrites(); // waits for an in-flight direct write
  else showSyncStatus('Offline — saved locally');
  return false;
}

function syncStatusText() {
  const n = failedCount();
  if (n) return `${n} change${n === 1 ? '' : 's'} failed to sync`;
  return getPending().length ? 'Some changes not synced yet' : 'Synced ✓';
}

async function syncPendingWrites() {
  if (_syncing || _inflight || !_online) return;
  const q = getPending();
  if (!q.length) return;
  _syncing = true; // set before any await so two syncs never overlap
  let stoppedOnFailure = false;
  try {
    const user = await getUser();
    if (!user) { scheduleSync(RETRY_MS); return; } // auth check failed (e.g. network); keep retrying
    let i = 0;
    for (; i < q.length; i++) {
      if (await runOp(q[i])) continue;
      if ((q[i].tries || 0) >= MAX_TRIES) { parkFailed(q[i]); continue; }
      stoppedOnFailure = true;
      break; // stop on first failure, retry later
    }
    // Keep failed op and everything after it, plus anything queued meanwhile
    const added = getPending().slice(q.length);
    setPending([...q.slice(i), ...added]);
    showSyncStatus(syncStatusText());
  } finally {
    _syncing = false;
  }
  // Ops queued during the sync run right away; after a failure, back off.
  if (getPending().length && _online) scheduleSync(stoppedOnFailure ? RETRY_MS : 0);
}

// ── USER ──────────────────────────────────────────────────────────────────────
// Calls made at the same time share one request (loading asks six times at once,
// and the auth library would run them one after another).
let _getUserPromise = null;
function getUser() {
  if (!_getUserPromise) {
    _getUserPromise = sb.auth.getUser()
      .then(({ data }) => data?.user || null)
      .finally(() => { _getUserPromise = null; });
  }
  return _getUserPromise;
}
// A failed load must not look like "you have no data": throw, so the caller
// keeps the copy saved on this device.
function rowsOrThrow({ data, error }) { if (error) throw error; return data; }

// ── LOCAL CACHE ───────────────────────────────────────────────────────────────
// Kept small on purpose:
//  - Goals, notes, journal and categories live only inside progrex_state
//    (saveLocal writes it), not in a second copy under their own keys.
//  - Tasks are stored without default values or empty days, and finished
//    tasks older than LOCAL_DONE_DAYS stay in the cloud only.
const STATE_CACHED = ['goals', 'notes', 'noteGroups', 'journal', 'customCats'];
const LOCAL_DONE_DAYS = 60;
const TASK_DEFAULTS = { done: false, time: null, cat: 'none', priority: 'medium', description: '',
  autoMove: false, seriesId: null, recurFreq: null, seriesUntil: null };
const TASK_LIST_FIELDS = ['subtasks', 'recurDays'];

function compactTasks(map) {
  const out = {};
  const d = new Date(); d.setDate(d.getDate() - LOCAL_DONE_DAYS);
  const cutoff = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  Object.keys(map || {}).forEach(k => {
    const list = (map[k] || []).filter(t => t && !(t.done && k < cutoff)).map(t => {
      const c = {};
      Object.keys(t).forEach(f => {
        const v = t[f];
        if (f in TASK_DEFAULTS && v === TASK_DEFAULTS[f]) return;
        if (TASK_LIST_FIELDS.includes(f) && Array.isArray(v) && !v.length) return;
        if (v === undefined) return;
        c[f] = v;
      });
      return c;
    });
    if (list.length) out[k] = list;
  });
  return out;
}
function expandTasks(map) {
  if (!map) return null;
  const out = {};
  Object.keys(map).forEach(k => {
    out[k] = (map[k] || []).map(t => ({ ...TASK_DEFAULTS, subtasks: [], recurDays: [], ...t }));
  });
  return out;
}
function readLocalState() {
  try { return JSON.parse(localStorage.getItem('progrex_state') || 'null'); } catch(e) { return null; }
}

const LS = {
  get: (k) => {
    if (STATE_CACHED.includes(k)) { const st = readLocalState(); return st && st[k] !== undefined ? st[k] : null; }
    try {
      const v = JSON.parse(localStorage.getItem('progrex_' + k) || 'null');
      return k === 'tasks' ? expandTasks(v) : v;
    } catch(e) { return null; }
  },
  set: (k, v) => {
    if (STATE_CACHED.includes(k)) return; // saveLocal() stores these in progrex_state
    try { localStorage.setItem('progrex_' + k, JSON.stringify(k === 'tasks' ? compactTasks(v) : v)); } catch(e) {}
  },
};
// Remove the duplicate copies older versions kept.
try { STATE_CACHED.forEach(k => localStorage.removeItem('progrex_' + k)); } catch(e) {}

// ── TASKS ─────────────────────────────────────────────────────────────────────
const PRIORITIES = ['high', 'medium', 'low'];
// Database row -> app task. Every Phase 1 field has a default, so rows saved
// before the migration (or by older app versions) load fine.
function taskFromRow(t) {
  return {
    id: t.id, text: t.text, done: !!t.done, time: t.time || null,
    cat: t.cat || 'none', recurDays: t.recur_days || [], autoMove: !!t.auto_move,
    priority: PRIORITIES.includes(t.priority) ? t.priority : 'medium',
    description: t.description || '',
    subtasks: Array.isArray(t.subtasks) ? t.subtasks.filter(s => s && s.id).map(s => ({ id: s.id, text: String(s.text || ''), done: !!s.done })) : [],
    seriesId: t.series_id || null,
    recurFreq: t.recur_freq || null,
    seriesUntil: t.series_until || null,
  };
}

// App task -> database row.
function taskToRow(date, task, userId) {
  return {
    id: task.id, user_id: userId, date, text: task.text, done: !!task.done,
    time: task.time || null, cat: task.cat || 'none',
    recur_days: task.recurDays || [], auto_move: !!task.autoMove,
    priority: PRIORITIES.includes(task.priority) ? task.priority : 'medium',
    description: task.description || '',
    subtasks: (task.subtasks || []).map(s => ({ id: s.id, text: s.text, done: !!s.done })),
    series_id: task.seriesId || null,
    recur_freq: task.recurFreq || null,
    series_until: task.seriesUntil || null,
    updated_at: new Date().toISOString(),
  };
}

async function dbLoadTasks() {
  if (!_online) return LS.get('tasks') || {};
  const user = await getUser();
  if (!user) return LS.get('tasks') || {};
  // Page through all rows: Supabase returns at most 1000 per request, and
  // repeating tasks easily go past that.
  const PAGE = 1000, rows = [];
  for (let from = 0; from < 50 * PAGE; from += PAGE) {
    const { data, error } = await sb.from('tasks').select('*').eq('user_id', user.id)
      .order('date', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (error || !data) return LS.get('tasks') || {};
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  // Rows without the new columns mean the migration hasn't been run. Re-checked
  // on every load, so a tab picks the migration up as soon as it's applied.
  if (rows.length) {
    const legacy = !('priority' in rows[0]) || !('series_until' in rows[0]);
    _legacySchema.tasks = legacy;
    if (legacy) notifyLegacySchema();
  }
  // Convert array to {date: [tasks]} map
  const map = {};
  rows.forEach(t => {
    if (!map[t.date]) map[t.date] = [];
    map[t.date].push(taskFromRow(t));
  });
  LS.set('tasks', map);
  return map;
}

async function dbSaveTask(date, task, userId) {
  return writeOrQueue({ type: 'upsert', table: 'tasks', data: taskToRow(date, task, userId) }, 'Saved');
}

// Saves many tasks in one request (e.g. every occurrence of a repeating task):
// one queued op per 500 rows instead of one per task.
async function dbSaveTasksBatch(pairs, userId) {
  const rows = pairs.map(([date, task]) => taskToRow(date, task, userId));
  for (let i = 0; i < rows.length; i += 500) {
    await writeOrQueue({ type: 'upsert', table: 'tasks', data: rows.slice(i, i + 500) }, 'Saved');
  }
}

async function dbDeleteTask(taskId, userId) {
  return writeOrQueue({ type: 'delete', table: 'tasks', id: taskId, userId }, 'Deleted');
}

// ── GOALS ─────────────────────────────────────────────────────────────────────
async function dbLoadGoals() {
  if (!_online) return LS.get('goals') || [];
  const user = await getUser();
  if (!user) return LS.get('goals') || [];
  const gData = rowsOrThrow(await sb.from('goals').select('*').eq('user_id', user.id).order('created_at'));
  const stData = rowsOrThrow(await sb.from('subtasks').select('*').eq('user_id', user.id).order('created_at'));
  if (!gData) return LS.get('goals') || [];
  const goals = gData.map(g => ({
    id: g.id, text: g.text, done: g.done, deadline: g.deadline,
    subtasks: (stData || []).filter(s => s.goal_id === g.id).map(s => ({ id: s.id, text: s.text, done: s.done })),
  }));
  LS.set('goals', goals);
  return goals;
}

async function dbSaveGoal(goal, userId) {
  const row = { id: goal.id, user_id: userId, text: goal.text, done: goal.done, deadline: goal.deadline || null };
  return writeOrQueue({ type: 'upsert', table: 'goals', data: row }, 'Saved');
}

async function dbDeleteGoal(goalId, userId) {
  return writeOrQueue({ type: 'delete', table: 'goals', id: goalId, userId });
}

async function dbSaveSubtask(subtask, goalId, userId) {
  const row = { id: subtask.id, goal_id: goalId, user_id: userId, text: subtask.text, done: subtask.done };
  return writeOrQueue({ type: 'upsert', table: 'subtasks', data: row });
}

async function dbDeleteSubtask(subtaskId, userId) {
  return writeOrQueue({ type: 'delete', table: 'subtasks', id: subtaskId, userId });
}

// ── NOTES ─────────────────────────────────────────────────────────────────────
async function dbLoadNotes() {
  if (!_online) return { notes: LS.get('notes') || [], groups: LS.get('noteGroups') || [] };
  const user = await getUser();
  if (!user) return { notes: LS.get('notes') || [], groups: LS.get('noteGroups') || [] };
  const nData = rowsOrThrow(await sb.from('notes').select('*').eq('user_id', user.id).order('updated_at', { ascending: false }));
  const gData = rowsOrThrow(await sb.from('note_groups').select('*').eq('user_id', user.id).order('created_at'));
  const notes = (nData || []).map(n => ({ id: n.id, title: n.title, body: n.body, groupId: n.group_id, updatedAt: n.updated_at }));
  const groups = (gData || []).map(g => ({ id: g.id, name: g.name }));
  LS.set('notes', notes);
  LS.set('noteGroups', groups);
  return { notes, groups };
}

async function dbSaveNote(note, userId) {
  const row = { id: note.id, user_id: userId, title: note.title || 'Untitled', body: note.body || '', group_id: note.groupId || null, updated_at: new Date().toISOString() };
  return writeOrQueue({ type: 'upsert', table: 'notes', data: row });
}

async function dbDeleteNote(noteId, userId) {
  return writeOrQueue({ type: 'delete', table: 'notes', id: noteId, userId });
}

async function dbSaveNoteGroup(group, userId) {
  const row = { id: group.id, user_id: userId, name: group.name };
  return writeOrQueue({ type: 'upsert', table: 'note_groups', data: row });
}

async function dbDeleteNoteGroup(groupId, userId) {
  return writeOrQueue({ type: 'delete', table: 'note_groups', id: groupId, userId });
}

// ── JOURNAL ───────────────────────────────────────────────────────────────────
async function dbLoadJournal() {
  if (!_online) return LS.get('journal') || {};
  const user = await getUser();
  if (!user) return LS.get('journal') || {};
  const data = rowsOrThrow(await sb.from('journal').select('*').eq('user_id', user.id));
  const map = {};
  (data || []).forEach(j => { map[j.date] = j.body; });
  LS.set('journal', map);
  return map;
}

async function dbSaveJournal(date, body, userId) {
  const row = { user_id: userId, date, body, updated_at: new Date().toISOString() };
  return writeOrQueue({ type: 'upsert', table: 'journal', data: row, options: { onConflict: 'user_id,date' } });
}

// ── CATEGORIES ────────────────────────────────────────────────────────────────
async function dbLoadCategories() {
  if (!_online) return LS.get('customCats') || [];
  const user = await getUser();
  if (!user) return LS.get('customCats') || [];
  const data = rowsOrThrow(await sb.from('categories').select('*').eq('user_id', user.id).order('created_at'));
  const cats = (data || []).map(c => ({ id: c.id, label: c.label, color: c.color }));
  LS.set('customCats', cats);
  return cats;
}

async function dbSaveCategory(cat, userId) {
  const row = { id: cat.id, user_id: userId, label: cat.label, color: cat.color };
  return writeOrQueue({ type: 'upsert', table: 'categories', data: row });
}

async function dbDeleteCategory(catId, userId) {
  return writeOrQueue({ type: 'delete', table: 'categories', id: catId, userId });
}

// ── WIDGET LAYOUT ─────────────────────────────────────────────────────────────
// Best-effort: layout is also kept in localStorage, so a failed save is not queued.
async function dbSaveWidgetLayout(layout, userId) {
  const row = { user_id: userId, layout, updated_at: new Date().toISOString() };
  if (_online) { await sb.from('widget_layouts').upsert(row, { onConflict: 'user_id' }); }
}

async function dbLoadWidgetLayout() {
  if (!_online) return null;
  const user = await getUser();
  if (!user) return null;
  const { data } = await sb.from('widget_layouts').select('layout').eq('user_id', user.id).maybeSingle();
  return data?.layout || null;
}

// ── CLEAR ALL (Settings → Danger Zone) ───────────────────────────────────────
// Deletes every row this user owns. Returns the tables that failed.
async function dbDeleteAllUserData(userId) {
  const tables = ['subtasks', 'goals', 'tasks', 'notes', 'note_groups', 'journal', 'categories', 'widget_layouts', 'calendar_tokens', 'user_stats'];
  const results = await Promise.all(tables.map(async t => {
    try { const { error } = await sb.from(t).delete().eq('user_id', userId); return error ? t : null; }
    catch(e) { return t; }
  }));
  return results.filter(Boolean); // tables that failed
}

// ── LOAD ALL (called on login) ────────────────────────────────────────────────
async function dbLoadAll() {
  const [tasks, goals, { notes, groups }, journal, customCats, widgetLayout] = await Promise.all([
    dbLoadTasks(), dbLoadGoals(), dbLoadNotes(),
    dbLoadJournal(), dbLoadCategories(), dbLoadWidgetLayout(),
  ]);
  return { tasks, goals, notes, noteGroups: groups, journal, customCats, widgetLayout };
}
