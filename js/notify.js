// notify.js — reminders while Progrex is open (no server push).
// Four kinds: a task reminder, start of the day, end of the day, and an
// evening heads-up about what's due tomorrow.
// Visible tab → in-app toast only. Hidden tab → system notification (if the
// browser allows it) plus a toast waiting for when the user comes back.

const NOTIF_DEFAULTS = { enabled: false, taskReminders: true, leadMin: 10, startOfDay: true, startTime: '08:00', endOfDay: true, endTime: '21:00', dueTomorrow: true, dueTime: '19:00' };
const NOTIF_STALE_MS = 5 * 60 * 1000;   // don't fire things more than 5 min late
const NOTIF_CHECK_MS = 20 * 1000;
const NOTIF_FIRED_KEY = 'progrex_notified';
const NOTIF_LEADS = [0, 5, 10, 15, 30, 60];

// Prefs are per device, kept under their own key so the cloud load at startup
// (which rewrites progrex_state) can't reset them. Always the same object:
// filled in place, never replaced.
const NOTIF_PREFS_KEY = 'progrex_notif_prefs';
let _notifRestored = false;
function notifPrefs() {
  if (!S.notifPrefs || typeof S.notifPrefs !== 'object') S.notifPrefs = {};
  const p = S.notifPrefs;
  if (!_notifRestored) {
    _notifRestored = true;
    try { const v = JSON.parse(localStorage.getItem(NOTIF_PREFS_KEY) || 'null'); if (v && typeof v === 'object') Object.assign(p, v); } catch (e) {}
  }
  Object.keys(NOTIF_DEFAULTS).forEach(k => { if (p[k] === undefined) p[k] = NOTIF_DEFAULTS[k]; });
  return p;
}
function saveNotifPrefs() {
  try { localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(notifPrefs())); } catch (e) {}
}
function notifSupported() { return typeof Notification !== 'undefined'; }
function notifPermission() { return notifSupported() ? Notification.permission : 'unsupported'; }

// ── Fired keys: one small list per day ──
function loadFired(k) {
  try {
    const v = JSON.parse(localStorage.getItem(NOTIF_FIRED_KEY) || 'null');
    if (v && v.date === k && Array.isArray(v.keys)) return v.keys;
  } catch (e) {}
  return [];
}
function saveFired(k, keys) {
  try { localStorage.setItem(NOTIF_FIRED_KEY, JSON.stringify({ date: k, keys: keys.slice(-200) })); } catch (e) {}
}

// Today's tasks from both sources: personal and (when groups exist) group tasks.
function notifTodayTasks(k) {
  const personal = getTasks(k).map(t => ({ id: t.id, text: t.text, time: t.time, done: !!t.done, groupName: null }));
  const group = (typeof groupTasksForDay === 'function' ? (groupTasksForDay(k) || []) : [])
    .map(t => ({ id: t.id, text: t.text, time: t.time || null, done: !!t.done, groupName: t.groupName || null }));
  return { personal, group, all: personal.concat(group) };
}

function notifAt(now, hhmm, minusMin) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return null;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]) - (minusMin || 0));
}

function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

function startOfDayMessage(list) {
  const open = list.filter(t => !t.done);
  const overdue = (typeof getOverdueDays === 'function' ? getOverdueDays() : []).reduce((n, o) => n + o.tasks.length, 0);
  let body;
  if (!open.length) body = 'Nothing planned today. Add a task to get started.';
  else {
    body = `${plural(open.length, 'task')} today`;
    const first = open.filter(t => t.time).sort((a, b) => a.time.localeCompare(b.time))[0];
    if (first) body += ` · first: ${first.text} at ${fmtTime12(first.time)}`;
  }
  if (overdue) body += ` · ${overdue} overdue`;
  return { title: 'Good morning', body };
}

function endOfDayMessage(list) {
  if (!list.length) return null;
  const open = list.filter(t => !t.done).length;
  if (!open) return { title: 'End of day', body: `All ${plural(list.length, 'task')} done today. Nice work!` };
  return { title: 'End of day', body: `${plural(open, 'task')} still open today. You can move ${open === 1 ? 'it' : 'them'} to tomorrow.` };
}

// Tomorrow's open tasks, timed ones in order first. Assignments due at 11:59 PM
// need a warning the evening before, not ten minutes before.
function dueTomorrowMessage(k) {
  const tk = addDays(k, 1);
  const open = notifTodayTasks(tk).all.filter(t => !t.done)
    .sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || String(a.time || '').localeCompare(String(b.time || '')));
  if (!open.length) return null;
  const named = open.slice(0, 2).map(t => t.text + (t.time ? ` at ${fmtTime12(t.time)}` : ''));
  const more = open.length - named.length;
  return {
    title: open.length === 1 ? 'Due tomorrow' : `${open.length} things due tomorrow`,
    body: named.join(', ') + (more ? ` and ${more} more` : ''),
    tag: 'progrex-due',
    open: () => { if (typeof showDay === 'function') showDay(tk); },
  };
}

// Builds every notification that could be due today: [{key, target, make()}]
function notifCandidates(now, k) {
  const p = notifPrefs(), out = [];
  const { all } = notifTodayTasks(k);
  if (p.taskReminders) {
    const lead = NOTIF_LEADS.includes(Number(p.leadMin)) ? Number(p.leadMin) : 10;
    all.filter(t => t.time && !t.done).forEach(t => {
      const target = notifAt(now, t.time, lead);
      if (!target) return;
      out.push({
        key: `${t.groupName ? 'g' : 't'}:${t.id}:${t.time}:${lead}`, target,
        make: () => ({
          title: t.text,
          body: (t.groupName ? t.groupName + ' · ' : '') + (lead ? `Starts at ${fmtTime12(t.time)} (in ${lead} min)` : 'Due now'),
          tag: 'progrex-task-' + t.id,
          open: t.groupName ? null : () => { if (typeof openTaskModal === 'function') openTaskModal(k, t.id); },
        }),
      });
    });
  }
  if (p.startOfDay) {
    const target = notifAt(now, p.startTime, 0);
    if (target) out.push({ key: 'sod:' + p.startTime, target, make: () => ({ ...startOfDayMessage(notifTodayTasks(k).all), tag: 'progrex-sod' }) });
  }
  if (p.endOfDay) {
    const target = notifAt(now, p.endTime, 0);
    if (target) out.push({ key: 'eod:' + p.endTime, target, make: () => { const m = endOfDayMessage(notifTodayTasks(k).all); return m && { ...m, tag: 'progrex-eod' }; } });
  }
  if (p.dueTomorrow) {
    const target = notifAt(now, p.dueTime, 0);
    if (target) out.push({ key: 'due:' + p.dueTime, target, make: () => dueTomorrowMessage(k) });
  }
  return out;
}

// One pass: fire whatever is due (and not more than 5 minutes late).
function notifCheck(now) {
  now = now || new Date();
  if (!S.userId || !notifPrefs().enabled) return [];
  const k = dateKey(now);
  const fired = loadFired(k), fresh = [];
  notifCandidates(now, k).forEach(c => {
    if (fired.includes(c.key)) return;
    const late = now - c.target;
    if (late < 0 || late > NOTIF_STALE_MS) return;
    fired.push(c.key);
    const msg = c.make();
    if (msg) { deliverNotif(msg); fresh.push(msg); }
  });
  saveFired(k, fired);
  return fresh;
}

// ── Delivery ──
function deliverNotif(msg, opts = {}) {
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if ((hidden || opts.forceSystem) && notifPermission() === 'granted') {
    try {
      const n = new Notification(msg.title, { body: msg.body, tag: msg.tag });
      n.onclick = () => { try { window.focus(); } catch (e) {} if (msg.open) msg.open(); n.close && n.close(); };
    } catch (e) {}
  }
  showNotifToast(msg);
}

function notifToastHost() {
  let host = document.getElementById('notif-toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'notif-toasts';
    host.className = 'notif-toasts';
    document.body.appendChild(host);
  }
  return host;
}

const _pendingToastTimers = [];
function showNotifToast(msg) {
  if (typeof document === 'undefined' || !document.body) return;
  const host = notifToastHost();
  // Messages with the same key replace each other instead of piling up
  if (msg.key) [...host.children].filter(c => c.dataset.key === msg.key).forEach(c => c.remove());
  const el = document.createElement('div');
  el.className = 'notif-toast';
  if (msg.key) el.dataset.key = msg.key;
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="notif-toast-text"><div class="notif-toast-title">${esc(msg.title)}</div><div class="notif-toast-body">${esc(msg.body || '')}</div></div>
    ${msg.open ? '<button class="notif-toast-open" type="button">' + esc(msg.openLabel || 'Open') + '</button>' : ''}
    <button class="notif-toast-close" type="button" aria-label="Dismiss">&#10005;</button>`;
  const close = () => { if (el.parentNode) el.parentNode.removeChild(el); };
  const openBtn = el.querySelector('.notif-toast-open');
  if (openBtn) openBtn.onclick = () => { close(); msg.open(); };
  el.querySelector('.notif-toast-close').onclick = close;
  host.appendChild(el);
  while (host.children.length > 4) host.removeChild(host.firstChild);
  // The 8 s countdown starts only while the tab is visible, so a toast
  // created in a background tab is still there when the user returns.
  const arm = () => setTimeout(close, 8000);
  if (document.visibilityState === 'hidden') _pendingToastTimers.push(arm); else arm();
}

// ── Scheduler ──
let _notifStarted = false;
function startNotifications() {
  if (_notifStarted) return;
  _notifStarted = true;
  notifPrefs();
  setInterval(() => notifCheck(), NOTIF_CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    _pendingToastTimers.splice(0).forEach(arm => arm());
    notifCheck();
  });
  notifCheck();
}

// ── Settings section (rendered inside renderSettingsBody) ──
function notifPermissionText() {
  const p = notifPermission();
  if (p === 'unsupported') return 'This browser doesn’t support notifications. Reminders still show inside Progrex.';
  if (p === 'granted') return 'Allowed in this browser.';
  if (p === 'denied') return 'Blocked by your browser, so reminders only show inside Progrex. To allow them: click the icon left of the address bar → Site settings → Notifications → Allow, then reload.';
  return 'Your browser will ask for permission when you turn this on.';
}

function notifSettingsHTML() {
  const p = notifPrefs(), off = p.enabled ? '' : ' disabled';
  const leadLabel = n => n === 0 ? 'At the time' : n === 60 ? '1 hour before' : `${n} min before`;
  return `
    <div class="settings-section notif-settings">
      <h3>Notifications</h3>
      <label class="tm-switch nf-row"><input type="checkbox" id="nf-enabled"${p.enabled ? ' checked' : ''}/><span class="tm-switch-track" aria-hidden="true"></span><span>Turn on reminders</span></label>
      <p class="nf-perm" id="nf-perm">${esc(notifPermissionText())}</p>
      <fieldset class="nf-opts"${off}>
        <div class="nf-line">
          <label class="tm-switch"><input type="checkbox" id="nf-tasks"${p.taskReminders ? ' checked' : ''}/><span class="tm-switch-track" aria-hidden="true"></span><span>Task reminders</span></label>
          <select class="inp sm" id="nf-lead" aria-label="When to remind">${NOTIF_LEADS.map(n => `<option value="${n}"${Number(p.leadMin) === n ? ' selected' : ''}>${leadLabel(n)}</option>`).join('')}</select>
        </div>
        <div class="nf-line">
          <label class="tm-switch"><input type="checkbox" id="nf-sod"${p.startOfDay ? ' checked' : ''}/><span class="tm-switch-track" aria-hidden="true"></span><span>Start of day</span></label>
          <input class="inp sm" type="time" id="nf-sod-time" value="${esc(p.startTime)}" aria-label="Start of day time"/>
        </div>
        <div class="nf-line">
          <label class="tm-switch"><input type="checkbox" id="nf-eod"${p.endOfDay ? ' checked' : ''}/><span class="tm-switch-track" aria-hidden="true"></span><span>End of day</span></label>
          <input class="inp sm" type="time" id="nf-eod-time" value="${esc(p.endTime)}" aria-label="End of day time"/>
        </div>
        <div class="nf-line">
          <label class="tm-switch"><input type="checkbox" id="nf-due"${p.dueTomorrow ? ' checked' : ''}/><span class="tm-switch-track" aria-hidden="true"></span><span>What’s due tomorrow</span></label>
          <input class="inp sm" type="time" id="nf-due-time" value="${esc(p.dueTime)}" aria-label="Time for what's due tomorrow"/>
        </div>
        <p class="nf-hint">An evening heads-up, so homework due at 11:59 PM doesn’t sneak up on you.</p>
        <button class="btn sm" id="nf-test" type="button">Send a test notification</button>
      </fieldset>
      <p class="nf-note">Notifications only arrive while Progrex is open in a tab. On iPhone, add Progrex to your Home Screen first.</p>
    </div>`;
}

function bindNotifSettings(el) {
  const q = s => el.querySelector(s);
  if (!q('#nf-enabled')) return;
  // Read the prefs fresh in every handler, so a re-render can't leave a stale copy.
  const p = new Proxy({}, { get: (_, k) => notifPrefs()[k], set: (_, k, v) => { notifPrefs()[k] = v; return true; } });
  const save = () => { saveNotifPrefs(); };
  q('#nf-enabled').onchange = async e => {
    p.enabled = e.target.checked; save();
    if (p.enabled && notifPermission() === 'default') {
      try { await Notification.requestPermission(); } catch (err) {}
    }
    renderSettingsBody();
  };
  q('#nf-tasks').onchange = e => { p.taskReminders = e.target.checked; save(); };
  q('#nf-lead').onchange = e => { p.leadMin = Number(e.target.value); save(); };
  q('#nf-sod').onchange = e => { p.startOfDay = e.target.checked; save(); };
  q('#nf-eod').onchange = e => { p.endOfDay = e.target.checked; save(); };
  q('#nf-due').onchange = e => { p.dueTomorrow = e.target.checked; save(); };
  const timeIn = (sel, field) => { q(sel).onchange = e => { if (/^\d{2}:\d{2}$/.test(e.target.value)) { p[field] = e.target.value; save(); } }; };
  timeIn('#nf-sod-time', 'startTime');
  timeIn('#nf-eod-time', 'endTime');
  timeIn('#nf-due-time', 'dueTime');
  q('#nf-test').onclick = () => deliverNotif({ title: 'Progrex', body: 'Notifications are working.', tag: 'progrex-test' }, { forceSystem: true });
}
