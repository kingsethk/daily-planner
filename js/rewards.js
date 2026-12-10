// rewards.js — XP, levels, streaks, badges and group leaderboards.
//
// Rules
//   Task done: 10 XP (+5 if high priority). XP counts for up to 25 tasks a day.
//   Group task done: 15 XP. Goal completed: 50 XP. Journal entry (20+ words, written that day): 5 XP.
//   Un-checking takes the same XP back, so checking on and off earns nothing.
//   Streak: days in a row with at least one finished task, group task or goal.
//   Level n starts at 50·n·(n−1) XP, so each level needs 100 more XP than the last.
//
// Storage: progrex_rewards in localStorage (per account) and one row in the
// user_stats table (supabase/migrations/20261210_rewards.sql). Badges, once
// earned, are kept.

const RW_KEY = 'progrex_rewards';
const RW_DAILY_TASK_CAP = 25;
const RW_LOG_DAYS = 60;     // how long un-checking can still take XP back
const RW_DAY_HISTORY = 400; // days of activity kept for streaks

const RW_XP = { task: 10, high: 5, group: 15, goal: 50, journal: 5 };

const BADGES = [
  { id: 'first-task',  name: 'First step',     how: 'Finish your first task',                     icon: 'check',  test: r => r.c.done >= 1 },
  { id: 'tasks-10',    name: 'Getting going',  how: 'Finish 10 tasks',                            icon: 'check',  test: r => r.c.done >= 10 },
  { id: 'tasks-100',   name: 'Century',        how: 'Finish 100 tasks',                           icon: 'medal',  test: r => r.c.done >= 100 },
  { id: 'tasks-500',   name: 'Unstoppable',    how: 'Finish 500 tasks',                           icon: 'crown',  test: r => r.c.done >= 500 },
  { id: 'streak-3',    name: 'Warming up',     how: 'Reach a 3-day streak',                       icon: 'flame',  test: r => r.best >= 3 },
  { id: 'streak-7',    name: 'One full week',  how: 'Reach a 7-day streak',                       icon: 'flame',  test: r => r.best >= 7 },
  { id: 'streak-30',   name: 'Habit formed',   how: 'Reach a 30-day streak',                      icon: 'flame',  test: r => r.best >= 30 },
  { id: 'streak-100',  name: 'Legendary',      how: 'Reach a 100-day streak',                     icon: 'crown',  test: r => r.best >= 100 },
  { id: 'early-bird',  name: 'Early bird',     how: 'Finish a task before 8 AM',                  icon: 'sun',    test: r => r.c.early >= 1 },
  { id: 'night-owl',   name: 'Night owl',      how: 'Finish a task after 10 PM',                  icon: 'moon',   test: r => r.c.night >= 1 },
  { id: 'high-five',   name: 'High five',      how: 'Finish 5 high-priority tasks',               icon: 'flag',   test: r => r.c.high >= 5 },
  { id: 'clean-sweep', name: 'Clean sweep',    how: 'Finish every task on a day with 3 or more',  icon: 'sparkle',test: r => r.c.sweep >= 1 },
  { id: 'goal-getter', name: 'Goal getter',    how: 'Complete a goal',                            icon: 'target', test: r => r.c.goals >= 1 },
  { id: 'team-player', name: 'Team player',    how: 'Finish a group or club task',                icon: 'people', test: r => r.c.group >= 1 },
  { id: 'journaler',   name: 'Dear diary',     how: 'Write in your journal on 7 different days',  icon: 'book',   test: r => r.c.journal >= 7 },
  { id: 'level-5',     name: 'Level 5',        how: 'Reach level 5',                              icon: 'star',   test: r => rwLevel(r.xp) >= 5 },
  { id: 'level-10',    name: 'Level 10',       how: 'Reach level 10',                             icon: 'star',   test: r => rwLevel(r.xp) >= 10 },
];

const RW_ICONS = {
  check:  '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  medal:  '<circle cx="12" cy="14" r="6"/><path d="M9 3l3 5 3-5M12 11.5v5M10 14h4"/>',
  crown:  '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  flame:  '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5z"/>',
  sun:    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:   '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  flag:   '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  sparkle:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.5 3.5 5.2"/>',
  book:   '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h4"/>',
  star:   '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z"/>',
  lock:   '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};
const rwIcon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RW_ICONS[name] || ''}</svg>`;

// ── Pure helpers ──────────────────────────────────────────────────────────────
function rwLevel(xp) { return Math.max(1, Math.floor((1 + Math.sqrt(1 + Math.max(0, xp) / 12.5)) / 2)); }
function rwLevelStart(n) { return 50 * n * (n - 1); }
function rwToday() { return dateKey(new Date()); }
function rwAddDays(k, n) { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return dateKey(d); }
function rwWeekStart(k) { const d = new Date((k || rwToday()) + 'T12:00:00'); const off = (d.getDay() + 6) % 7; d.setDate(d.getDate() - off); return dateKey(d); }

function rwBlank(uid) {
  return { v: 1, uid: uid || null, xp: 0, best: 0, week: { start: rwWeekStart(), xp: 0 }, badges: {}, days: {}, log: {},
    c: { done: 0, high: 0, group: 0, goals: 0, journal: 0, early: 0, night: 0, sweep: 0 }, seeded: false, updated: 0 };
}
function rwNormalize(r, uid) {
  const b = rwBlank(uid);
  if (!r || typeof r !== 'object') return b;
  const num = v => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0);
  const out = { ...b, uid: r.uid || uid || null, xp: num(r.xp), best: num(r.best), seeded: !!r.seeded, updated: num(r.updated) };
  out.week = r.week && typeof r.week.start === 'string' ? { start: r.week.start, xp: num(r.week.xp) } : b.week;
  out.badges = r.badges && typeof r.badges === 'object' ? { ...r.badges } : {};
  out.days = {}; Object.entries(r.days || {}).forEach(([k, n]) => { if (/^\d{4}-\d\d-\d\d$/.test(k) && num(n)) out.days[k] = num(n); });
  out.log = {}; Object.entries(r.log || {}).forEach(([k, e]) => { if (e && /^\d{4}-\d\d-\d\d$/.test(e.day)) out.log[k] = { xp: num(e.xp), day: e.day }; });
  Object.keys(b.c).forEach(k => { out.c[k] = num((r.c || {})[k]); });
  return out;
}

// Days in a row with activity, ending today (or yesterday, since today isn't over).
function rwStreak(r, today) {
  today = today || rwToday();
  let k = r.days[today] ? today : rwAddDays(today, -1);
  let n = 0;
  while (r.days[k]) { n++; k = rwAddDays(k, -1); }
  return n;
}
function rwLongestRun(days) {
  const keys = Object.keys(days).filter(k => days[k] > 0).sort();
  let best = 0, run = 0, prev = null;
  keys.forEach(k => { run = prev && rwAddDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; });
  return best;
}

// ── State ─────────────────────────────────────────────────────────────────────
let R = rwBlank();
let _rwRemote = 'unknown'; // 'ok' | 'missing' (table not installed) | 'offline'
let _rwSaveTimer = null;
let _rwLastGain = null;    // { xp, at } for the little "+10 XP" flash

function rwReadLocal(uid) {
  try { const r = JSON.parse(localStorage.getItem(RW_KEY) || 'null'); if (r && (!uid || r.uid === uid)) return rwNormalize(r, uid); } catch (e) {}
  return null;
}

function rwPrune() {
  const cutLog = rwAddDays(rwToday(), -RW_LOG_DAYS), cutDays = rwAddDays(rwToday(), -RW_DAY_HISTORY);
  Object.keys(R.log).forEach(k => { if (R.log[k].day < cutLog) delete R.log[k]; });
  Object.keys(R.days).forEach(k => { if (k < cutDays) delete R.days[k]; });
}

function rwRow() {
  return {
    user_id: S.userId, xp: R.xp, level: rwLevel(R.xp), streak: rwStreak(R), best_streak: R.best,
    last_active: Object.keys(R.days).sort().pop() || null,
    week_start: R.week.start, week_xp: R.week.xp, badges: R.badges,
    data: { v: 1, days: R.days, log: R.log, c: R.c, seeded: R.seeded }, updated_at: new Date().toISOString(),
  };
}

function saveRewards() {
  rwPrune();
  R.updated = Date.now();
  try { localStorage.setItem(RW_KEY, JSON.stringify(R)); } catch (e) {}
  if (!S.userId || _rwRemote !== 'ok') return;
  clearTimeout(_rwSaveTimer);
  _rwSaveTimer = setTimeout(() => {
    _rwSaveTimer = null;
    writeOrQueue({ type: 'upsert', table: 'user_stats', data: rwRow(), options: { onConflict: 'user_id' } });
  }, 1500);
}

// Build a starting point from existing history, so current users don't start at zero.
function rwSeedFromHistory() {
  const r = rwBlank(S.userId);
  const cutLog = rwAddDays(rwToday(), -RW_LOG_DAYS), wk = rwWeekStart();
  Object.keys(S.tasks || {}).sort().forEach(k => {
    if (k > rwToday()) return;
    const done = (S.tasks[k] || []).filter(t => t.done);
    if (!done.length) return;
    r.days[k] = done.length;
    done.forEach((t, i) => {
      const xp = i < RW_DAILY_TASK_CAP ? RW_XP.task + (t.priority === 'high' ? RW_XP.high : 0) : 0;
      r.xp += xp; r.c.done++;
      if (t.priority === 'high') r.c.high++;
      if (k >= wk) r.week.xp += xp;
      if (k >= cutLog) r.log[t.id] = { xp, day: k };
    });
    if (done.length >= 3 && done.length === (S.tasks[k] || []).length) r.c.sweep++;
  });
  (S.goals || []).filter(g => g.done).forEach(g => { r.xp += RW_XP.goal; r.c.goals++; r.log['goal:' + g.id] = { xp: RW_XP.goal, day: rwToday() }; });
  r.c.journal = Object.values(S.journal || {}).filter(b => rwWords(b) >= 20).length;
  r.best = rwLongestRun(r.days);
  r.seeded = true;
  return r;
}

function rwWords(body) {
  const text = String(body || '').replace(/<[^>]*>/g, ' ');
  return (text.match(/\S+/g) || []).length;
}

// Merge two records of the same account: keep the one with more progress, and every badge.
function rwMerge(a, b) {
  if (!a) return b; if (!b) return a;
  const base = (b.xp > a.xp || (b.xp === a.xp && b.updated > a.updated)) ? b : a;
  const other = base === a ? b : a;
  const out = rwNormalize(base, base.uid);
  Object.entries(other.badges).forEach(([id, d]) => { if (!out.badges[id]) out.badges[id] = d; });
  out.best = Math.max(out.best, other.best);
  return out;
}

async function loadRewards() {
  const uid = S.userId;
  let local = rwReadLocal(uid);
  let remote = null;
  if (uid) {
    try {
      const { data, error } = await sb.from('user_stats').select('*').eq('user_id', uid).maybeSingle();
      if (error) {
        _rwRemote = /relation|does not exist|schema cache|PGRST205|42P01/i.test((error.code || '') + ' ' + (error.message || '')) ? 'missing' : 'offline';
      } else {
        _rwRemote = 'ok';
        if (data) {
          const d = data.data || {};
          remote = rwNormalize({ uid, xp: data.xp, best: data.best_streak, week: { start: data.week_start, xp: data.week_xp },
            badges: data.badges, days: d.days, log: d.log, c: d.c, seeded: d.seeded !== false, updated: Date.parse(data.updated_at) || 0 }, uid);
        }
      }
    } catch (e) { _rwRemote = 'offline'; }
  }
  R = rwMerge(local, remote) || rwSeedFromHistory();
  if (!R.seeded) R = rwMerge(R, rwSeedFromHistory());
  // Offline with nothing saved: the history may be incomplete, so count it again next time
  R.seeded = !!(local && local.seeded) || _rwRemote === 'ok';
  R.uid = uid || R.uid;
  rwRollWeek();
  R.best = Math.max(R.best, rwStreak(R));
  rwCheckBadges(true);
  saveRewards();
  rwRefresh();
}

function rwRollWeek() {
  const wk = rwWeekStart();
  if (R.week.start !== wk) R.week = { start: wk, xp: 0 };
}

// ── Earning and taking back ──────────────────────────────────────────────────
function rwGain(key, xp, kind) {
  if (R.log[key]) return 0; // already counted
  rwRollWeek();
  const today = rwToday();
  R.log[key] = { xp, day: today };
  R.xp += xp; R.week.xp += xp;
  if (kind !== 'journal') R.days[today] = (R.days[today] || 0) + 1;
  R.best = Math.max(R.best, rwStreak(R));
  if (xp) _rwLastGain = { xp, at: Date.now() };
  return xp;
}
function rwUndo(key, kind) {
  const e = R.log[key]; if (!e) return false;
  rwRollWeek();
  R.xp = Math.max(0, R.xp - e.xp);
  if (rwWeekStart(e.day) === R.week.start) R.week.xp = Math.max(0, R.week.xp - e.xp);
  if (kind !== 'journal' && R.days[e.day]) { R.days[e.day]--; if (!R.days[e.day]) delete R.days[e.day]; }
  delete R.log[key];
  return true;
}
function rwTasksDoneToday() {
  const today = rwToday();
  return Object.entries(R.log).filter(([k, e]) => e.day === today && !k.includes(':')).length;
}

// Called by putTask whenever a task's done state changes.
function onTaskDoneChange(k, t, done) {
  const before = rwLevel(R.xp);
  if (done) {
    if (R.log[t.id]) return;
    const capped = rwTasksDoneToday() >= RW_DAILY_TASK_CAP;
    const xp = capped ? 0 : RW_XP.task + (t.priority === 'high' ? RW_XP.high : 0);
    rwGain(t.id, xp, 'task');
    R.c.done++;
    if (t.priority === 'high') R.c.high++;
    const h = new Date().getHours();
    if (h < 8) R.c.early++;
    if (h >= 22) R.c.night++;
    const day = (S.tasks[k] || []);
    if (k === rwToday() && day.length >= 3 && day.every(x => x.id === t.id || x.done)) R.c.sweep++;
  } else {
    if (rwUndo(t.id, 'task')) {
      R.c.done = Math.max(0, R.c.done - 1);
      if (t.priority === 'high') R.c.high = Math.max(0, R.c.high - 1);
    }
  }
  rwAfterChange(before);
}

function onGroupTaskDoneChange(id, done) {
  const before = rwLevel(R.xp), key = 'g:' + id;
  if (done) { if (!R.log[key]) { rwGain(key, RW_XP.group, 'group'); R.c.group++; } }
  else if (rwUndo(key, 'group')) R.c.group = Math.max(0, R.c.group - 1);
  rwAfterChange(before);
}

function onGoalDoneChange(goal, done) {
  const before = rwLevel(R.xp), key = 'goal:' + goal.id;
  if (done) { if (!R.log[key]) { rwGain(key, RW_XP.goal, 'goal'); R.c.goals++; } }
  else if (rwUndo(key, 'goal')) R.c.goals = Math.max(0, R.c.goals - 1);
  rwAfterChange(before);
}

function onJournalSaved(date, body) {
  const key = 'j:' + date;
  if (date !== rwToday() || R.log[key] || rwWords(body) < 20) return;
  const before = rwLevel(R.xp);
  rwGain(key, RW_XP.journal, 'journal');
  R.c.journal++;
  rwAfterChange(before);
}

function rwAfterChange(levelBefore) {
  const after = rwLevel(R.xp);
  if (after > levelBefore) rwToast('Level ' + after + '!', 'You reached level ' + after + '. Keep it up.');
  rwCheckBadges(false);
  saveRewards();
  rwRefresh();
}

function rwCheckBadges(quiet) {
  const today = rwToday();
  BADGES.forEach(b => {
    if (!R.badges[b.id] && b.test(R)) {
      R.badges[b.id] = today;
      if (!quiet) rwToast('Badge earned: ' + b.name, b.how + '.');
    }
  });
}

function rwToast(title, body) {
  if (typeof showNotifToast === 'function') showNotifToast({ title, body, open: openAchievements });
}

// ── UI: strip on the Tasks widget ────────────────────────────────────────────
function rewardsStripHTML() {
  const lvl = rwLevel(R.xp), start = rwLevelStart(lvl), next = rwLevelStart(lvl + 1);
  const pct = Math.min(100, Math.round((R.xp - start) / (next - start) * 100));
  const streak = rwStreak(R), activeToday = !!R.days[rwToday()];
  const flash = _rwLastGain && Date.now() - _rwLastGain.at < 1500 ? `<span class="rw-flash">+${_rwLastGain.xp} XP</span>` : '';
  const streakText = streak ? `${streak}-day streak` : 'No streak yet';
  const streakSub = streak ? (activeToday ? 'Done for today' : 'Finish a task to keep it') : 'Finish a task to start one';
  return `<button type="button" class="rw-strip" id="rw-strip" aria-label="Your progress: level ${lvl}, ${R.xp} XP, ${streakText}. Open achievements">
    <span class="rw-card rw-streak${streak && !activeToday ? ' at-risk' : ''}">
      <span class="rw-card-ic">${rwIcon('flame', 18)}</span>
      <span class="rw-card-main"><span class="rw-card-big">${streakText}</span><span class="rw-card-sub">${streakSub}</span></span>
    </span>
    <span class="rw-card rw-level">
      <span class="rw-card-ic sage">${rwIcon('star', 18)}</span>
      <span class="rw-card-main"><span class="rw-card-big">Level ${lvl}${flash}</span>
        <span class="rw-bar"><i style="width:${pct}%"></i></span>
        <span class="rw-card-sub">${R.xp - start} / ${next - start} XP to level ${lvl + 1}</span></span>
    </span>
  </button>`;
}

function rwRefresh() {
  const strip = document.getElementById('rw-strip');
  if (strip) strip.outerHTML = rewardsStripHTML();
  if (document.getElementById('rw-modal')?.classList.contains('open')) renderAchievements();
}

document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#rw-strip')) openAchievements(); });

// ── UI: achievements window ──────────────────────────────────────────────────
let _rwReturnFocus = null;
function openAchievements() {
  let m = document.getElementById('rw-modal');
  if (!m) {
    m = document.createElement('div');
    m.className = 'modal-backdrop'; m.id = 'rw-modal';
    m.innerHTML = '<div class="modal rw-modal" role="dialog" aria-modal="true" aria-labelledby="rw-title" tabindex="-1" id="rw-modal-body"></div>';
    document.getElementById('app-screen')?.appendChild(m) || document.body.appendChild(m);
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('#rw-close')) closeAchievements(); });
    m.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAchievements(); } });
  }
  _rwReturnFocus = document.activeElement;
  renderAchievements();
  m.classList.add('open');
  document.getElementById('rw-modal-body')?.focus();
}
function closeAchievements() {
  document.getElementById('rw-modal')?.classList.remove('open');
  if (_rwReturnFocus && _rwReturnFocus.focus) { try { _rwReturnFocus.focus(); } catch (e) {} }
}

function renderAchievements() {
  const body = document.getElementById('rw-modal-body'); if (!body) return;
  rwRollWeek();
  const lvl = rwLevel(R.xp), start = rwLevelStart(lvl), next = rwLevelStart(lvl + 1);
  const pct = Math.min(100, Math.round((R.xp - start) / (next - start) * 100));
  const earned = BADGES.filter(b => R.badges[b.id]).length;
  const fmt = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return d; } };
  body.innerHTML = `
    <div class="rw-head"><h3 id="rw-title">Your progress</h3><button type="button" class="btn ghost sm" id="rw-close" aria-label="Close">&#10005;</button></div>
    <div class="rw-level-card">
      <div class="rw-level-ring">${lvl}</div>
      <div class="rw-level-info">
        <div class="rw-level-name">Level ${lvl}</div>
        <div class="rw-bar lg"><i style="width:${pct}%"></i></div>
        <div class="rw-card-sub">${R.xp - start} / ${next - start} XP to level ${lvl + 1}</div>
      </div>
    </div>
    <div class="rw-stats">
      <div class="rw-stat"><span class="rw-stat-n">${rwStreak(R)}</span><span class="rw-stat-l">day streak</span></div>
      <div class="rw-stat"><span class="rw-stat-n">${R.best}</span><span class="rw-stat-l">best streak</span></div>
      <div class="rw-stat"><span class="rw-stat-n">${R.week.xp}</span><span class="rw-stat-l">XP this week</span></div>
      <div class="rw-stat"><span class="rw-stat-n">${R.xp}</span><span class="rw-stat-l">total XP</span></div>
    </div>
    <h4 class="rw-sub">Badges <span>${earned} of ${BADGES.length}</span></h4>
    <ul class="rw-badges">${BADGES.map(b => {
      const d = R.badges[b.id];
      return `<li class="rw-badge${d ? ' on' : ''}"><span class="rw-badge-ic">${rwIcon(d ? b.icon : 'lock', 20)}</span>
        <span class="rw-badge-txt"><span class="rw-badge-name">${esc(b.name)}</span><span class="rw-badge-how">${d ? 'Earned ' + esc(fmt(d)) : esc(b.how)}</span></span></li>`;
    }).join('')}</ul>
    <details class="rw-rules"><summary>How to earn XP</summary>
      <ul>
        <li>Finish a task: <b>10 XP</b>, or <b>15 XP</b> if it's high priority</li>
        <li>Finish a group or club task: <b>15 XP</b></li>
        <li>Complete a goal: <b>50 XP</b></li>
        <li>Write 20+ words in today's journal: <b>5 XP</b></li>
        <li>XP counts for up to ${RW_DAILY_TASK_CAP} tasks a day. Un-checking a task takes its XP back.</li>
        <li>Your streak grows each day you finish at least one task, group task or goal.</li>
      </ul>
    </details>
    ${_rwRemote === 'missing' ? '<p class="rw-note">Your progress is saved on this device. It will sync to your account once the server update is installed.</p>' : ''}`;
}

// ── Group leaderboards ───────────────────────────────────────────────────────
const _rwBoards = {}; // gid -> { rows, error, at }
async function loadLeaderboard(gid) {
  try {
    const { data, error } = await sb.rpc('group_leaderboard', { p_group_id: gid });
    _rwBoards[gid] = error ? { rows: [], error: /function|schema cache|does not exist|PGRST202/i.test(error.message || '') ? 'missing' : 'error', at: Date.now() }
                           : { rows: data || [], error: null, at: Date.now() };
  } catch (e) { _rwBoards[gid] = { rows: [], error: 'error', at: Date.now() }; }
  if (typeof renderGroupsPage === 'function' && document.getElementById('page-groups')?.classList.contains('active')
      && !(typeof groupsPageBusy === 'function' && groupsPageBusy())) renderGroupsPage();
}

function rwBoardRows(rows) {
  const wk = rwWeekStart(), yesterday = rwAddDays(rwToday(), -1);
  return (rows || []).map(r => ({
    ...r,
    weekXp: r.week_start === wk ? (r.week_xp || 0) : 0,
    liveStreak: r.last_active && r.last_active >= yesterday ? (r.streak || 0) : 0,
    me: r.user_id === S.userId,
  })).sort((a, b) => b.weekXp - a.weekXp || (b.xp || 0) - (a.xp || 0));
}

function leaderboardCardHTML(g) {
  const b = _rwBoards[g.id];
  let inner;
  if (!b) inner = '<p class="g-help">Loading…</p>';
  else if (b.error === 'missing') inner = '<p class="g-help">Leaderboards turn on once the server update is installed.</p>';
  else if (b.error) inner = '<p class="g-help">Couldn’t load the leaderboard. Check your connection.</p>';
  else {
    const rows = rwBoardRows(b.rows);
    inner = rows.length ? `<ol class="rw-board">${rows.map((r, i) => `<li class="${r.me ? 'me' : ''}">
        <span class="rw-rank${i < 3 ? ' top' : ''}">${i + 1}</span>
        <span class="rw-who"><span class="rw-who-name">${esc(r.display_name || 'Member')}${r.me ? ' (you)' : ''}</span>
          <span class="rw-who-sub">Level ${r.level || 1}${r.liveStreak ? ` · ${rwIcon('flame', 12)} ${r.liveStreak}` : ''}</span></span>
        <span class="rw-pts">${r.weekXp}<small> XP</small></span></li>`).join('')}</ol>`
      : '<p class="g-help">No one has earned XP yet this week.</p>';
  }
  return `<div class="g-card"><div class="g-card-head"><h4>Leaderboard</h4><span class="g-help rw-board-note">This week · resets Monday</span></div>${inner}</div>`;
}
