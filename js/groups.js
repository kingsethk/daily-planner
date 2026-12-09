// groups.js — groups (private) and clubs (public)
// Everyone in a group sees its tasks; only leaders add or remove them. Each
// member ticks tasks off for themselves. A task drops off everyone's list once
// it's over: one minute after its time, or the next day if it has no time.
// Data lives in Supabase only (see supabase/migrations/20261209_groups.sql);
// nothing here is stored on the device.

const G = {
  loaded: false, loading: null, error: '',
  groups: [],          // [{id,name,kind,description,color,role}]
  invites: [],         // email invites waiting for me: [{group_id,name,kind,color,invited_by_name}]
  codes: {},           // gid -> invite code (leaders only)
  tasks: [],           // group_tasks rows for upcoming dates, all my groups
  done: new Set(),     // task ids I've ticked off
  members: {},         // gid -> [{user_id,role,display_name,joined_at}]
  doneBy: {},          // gid -> {task_id: count}
  view: 'home',        // home | new | join | clubs | group
  activeId: null,
  clubs: [], clubQuery: '',
  msg: '', msgKind: '',
};
const GROUP_COLORS = ['#D9663A', '#4F7D62', '#5B7BC0', '#C98A2E', '#B4537A', '#7A68B8', '#3E8A8A', '#8A7E75'];
const safeColor = c => (/^#[0-9a-fA-F]{6}$/.test(c || '') ? c : '#D9663A');

// ── Invite links: ?join=CODE ─────────────────────────────────────────────────
(function captureInvite() {
  try {
    const code = new URLSearchParams(location.search).get('join');
    if (code) {
      // localStorage (not sessionStorage): a sign-up/magic-link email opens a new tab
      localStorage.setItem('progrex_join', JSON.stringify({ code: code.trim().toUpperCase().slice(0, 12), at: Date.now() }));
      const u = new URL(location.href); u.searchParams.delete('join');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
  } catch (e) {}
})();
function inviteLink(code) { return `${location.origin}${location.pathname}?join=${encodeURIComponent(code)}`; }

// ── Expiry ───────────────────────────────────────────────────────────────────
function isGroupTaskOver(t, now = new Date()) {
  const today = dateKey(now);
  if (t.date < today) return true;
  if (t.date > today || !t.time) return false;
  const [h, m] = t.time.split(':').map(Number);
  return now >= new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m + 1);
}

// ── Load ─────────────────────────────────────────────────────────────────────
// force: wait for a load already running, then load again (after a change,
// so an older in-flight result can't overwrite it).
async function loadGroups(force) {
  if (!S.userId) return;
  if (!navigator.onLine) { if (!G.loaded) { G.error = 'network'; refreshGroupViews(); } return; }
  if (G.loading) { if (!force) return G.loading; try { await G.loading; } catch (e) {} if (G.loading) return G.loading; }
  G.loading = (async () => {
    try {
      const { data: mem, error } = await sb.from('group_members')
        .select('role, group:groups(id,name,kind,description,color)').eq('user_id', S.userId);
      if (error) throw error;
      const { data: inv } = await sb.rpc('my_invites');
      G.invites = inv || [];
      G.groups = (mem || []).filter(m => m.group).map(m => ({ ...m.group, role: m.role }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const ids = G.groups.map(g => g.id);
      G.tasks = []; G.done = new Set();
      if (ids.length) {
        const from = addDays(todayKey, -1);
        const { data: tasks, error: e2 } = await sb.from('group_tasks').select('*')
          .in('group_id', ids).gte('date', from).order('date').order('time', { nullsFirst: false }).limit(1000);
        if (e2) throw e2;
        G.tasks = tasks || [];
        const tids = G.tasks.map(t => t.id);
        if (tids.length) {
          const { data: done, error: e3 } = await sb.from('group_task_done').select('task_id')
            .eq('user_id', S.userId).in('task_id', tids);
          if (e3) throw e3;
          G.done = new Set((done || []).map(d => d.task_id));
        }
      }
      G.loaded = true; G.error = '';
      if (G.activeId && !G.groups.some(g => g.id === G.activeId)) { G.activeId = null; G.view = 'home'; }
    } catch (e) {
      // Tables not created yet (migration not run) or offline: keep quiet in the planner
      G.error = /relation|does not exist|schema cache/i.test(e.message || '') ? 'setup' : 'network';
    } finally {
      G.loading = null;
    }
    refreshGroupViews();
    await handlePendingInvite();
  })();
  return G.loading;
}

function refreshGroupViews() {
  renderGroupTasksSection();
  if (document.getElementById('cal-popout-modal')?.classList.contains('open') && typeof _calPopView !== 'undefined' && _calPopView === 'day') renderCalPopout();
  if (document.getElementById('page-groups')?.classList.contains('active') && !groupsPageBusy()) renderGroupsPage();
}
// Typing in a form on the groups page? Then background updates wait.
function groupsPageBusy() {
  const root = document.getElementById('groups-root'); if (!root) return false;
  const a = document.activeElement;
  if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  const add = root.querySelector('#g-add');
  return !!(add && !add.hidden);
}

async function handlePendingInvite() {
  let code = null;
  try { const v = JSON.parse(localStorage.getItem('progrex_join') || 'null'); if (v && v.code && Date.now() - v.at < 24 * 3600e3) code = v.code; } catch (e) {}
  if (!S.userId || G.error === 'setup' || !G.loaded) return;
  try { localStorage.removeItem('progrex_join'); } catch (e) {}
  if (!code) return;
  if (!confirm(`Join the group with invite code ${code}?`)) return;
  await groupAction(async () => {
    const { data, error } = await sb.rpc('join_group_by_code', { p_code: code });
    if (error) throw error;
    G.activeId = data; G.view = 'group';
  }, 'You joined the group.');
  switchPage('groups');
}

// ── Group tasks in the planner ───────────────────────────────────────────────
function groupById(id) { return G.groups.find(g => g.id === id) || null; }

// Used by the task list, the calendar day view and notifications.
function groupTasksForDay(k) {
  const now = new Date();
  return G.tasks.filter(t => t.date === k && !isGroupTaskOver(t, now)).map(t => {
    const g = groupById(t.group_id) || {};
    return { id: t.id, text: t.text, time: t.time, done: G.done.has(t.id), priority: t.priority,
      description: t.description, groupId: t.group_id, groupName: g.name || '', color: safeColor(g.color) };
  }).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
}

function groupTaskRowHTML(t) {
  const pm = PRIORITY_META[t.priority] || PRIORITY_META.medium;
  return `<div class="gtask${t.done ? ' done' : ''}" data-gtask="${esc(t.id)}" data-group="${esc(t.groupId)}" tabindex="0" role="button" aria-label="${esc(t.text)} — ${esc(t.groupName)}">
    <button class="task-check${t.done ? ' on' : ''}" data-gcheck="${esc(t.id)}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}">${t.done ? '<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>' : ''}</button>
    <span class="gtask-main"><span class="gtask-name">${esc(t.text)}</span>
      <span class="gtask-meta"><span class="gtask-badge" style="background:${t.color}22;color:${t.color}">${esc(t.groupName)}</span>${t.time ? `<span>${fmtTime12(t.time)}</span>` : ''}${t.priority !== 'medium' ? `<span class="prio-flag" style="color:${pm.color}">${pm.label}</span>` : ''}</span></span>
  </div>`;
}

// Section under the personal task list (and in the calendar day view).
function groupTasksSectionHTML(k) {
  const list = groupTasksForDay(k);
  if (!list.length) return '<div id="group-tasks-section"></div>';
  const left = list.filter(t => !t.done).length;
  return `<div id="group-tasks-section" class="group-tasks-section">
    <div class="section-label gt-label">Group tasks · ${left ? `${left} to do` : 'all done'}</div>
    ${list.map(groupTaskRowHTML).join('')}
  </div>`;
}

function bindGroupTaskRows(root) {
  if (!root) return;
  root.querySelectorAll('[data-gcheck]').forEach(b => { b.onclick = e => { e.stopPropagation(); toggleGroupTaskDone(b.dataset.gcheck); }; });
  root.querySelectorAll('.gtask[data-gtask]').forEach(r => {
    const open = () => { G.activeId = r.dataset.group; G.view = 'group'; if (typeof closeCalPopout === 'function') closeCalPopout(); switchPage('groups'); };
    r.onclick = open;
    r.onkeydown = e => { if (e.target !== r) return; if (e.key === 'Enter') { e.preventDefault(); open(); } else if (e.key === ' ') { e.preventDefault(); toggleGroupTaskDone(r.dataset.gtask); } };
  });
}

// Re-draws just the group section of the task widget (no full re-render).
let _gtSig = '';
function renderGroupTasksSection() {
  const old = document.getElementById('group-tasks-section');
  if (!old) return;
  const html = groupTasksSectionHTML(S.selectedKey);
  _gtSig = html;
  const wrap = document.createElement('div'); wrap.innerHTML = html;
  const fresh = wrap.firstElementChild;
  old.replaceWith(fresh);
  bindGroupTaskRows(fresh);
}
// Drop tasks off the list as soon as they're over.
setInterval(() => {
  if (!G.tasks.length) return;
  const html = groupTasksSectionHTML(S.selectedKey);
  if (html !== _gtSig) refreshGroupViews();
}, 30 * 1000);
// Pick up new group tasks from leaders now and then.
setInterval(() => { if (document.visibilityState === 'visible') loadGroups(); }, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && G.loaded) loadGroups(); });

async function toggleGroupTaskDone(id) {
  const t = G.tasks.find(x => x.id === id); if (!t) return;
  const was = G.done.has(id);
  was ? G.done.delete(id) : G.done.add(id);
  refreshGroupViews();
  const q = was
    ? sb.from('group_task_done').delete().eq('task_id', id).eq('user_id', S.userId)
    : sb.from('group_task_done').upsert({ task_id: id, user_id: S.userId, group_id: t.group_id }, { onConflict: 'task_id,user_id', ignoreDuplicates: true });
  const { error } = await q;
  if (error) {
    was ? G.done.add(id) : G.done.delete(id);
    refreshGroupViews();
    showSyncStatus('Could not update the group task. Check your connection.');
  } else {
    if (typeof onGroupTaskDoneChange === 'function') onGroupTaskDoneChange(id, !was);
  }
  if (!error && G.doneBy[t.group_id]) {
    const c = G.doneBy[t.group_id]; c[id] = Math.max(0, (c[id] || 0) + (was ? -1 : 1));
  }
}

// ── Actions ──────────────────────────────────────────────────────────────────
function friendlyGroupError(e) {
  const m = (e && e.message) || '';
  if (/No group has that code/i.test(m)) return 'No group has that code. Check it and try again.';
  if (/at least one leader/i.test(m)) return 'A group needs at least one leader. Make someone else a leader first.';
  if (/Only leaders/i.test(m) || /row-level security/i.test(m)) return 'Only group leaders can do that.';
  if (/network|fetch/i.test(m)) return 'Network error — check your connection.';
  if (/relation|does not exist|schema cache|function .* does not exist/i.test(m)) return 'Groups aren’t set up on the server yet.';
  return m || 'Something went wrong. Please try again.';
}
async function groupAction(fn, okMsg) {
  try {
    await fn();
    G.msg = okMsg || ''; G.msgKind = 'ok';
    await loadGroups(true);
    if (G.activeId && G.view === 'group') await loadGroupDetail(G.activeId);
    return true;
  } catch (e) {
    G.msg = friendlyGroupError(e); G.msgKind = 'err';
    renderGroupsPage();
    return false;
  }
}

async function loadGroupDetail(gid) {
  const [{ data: mem }, { data: done }] = await Promise.all([
    sb.from('group_members').select('user_id,role,display_name,joined_at').eq('group_id', gid).order('joined_at'),
    sb.from('group_task_done').select('task_id').eq('group_id', gid),
  ]);
  G.members[gid] = mem || [];
  if (groupById(gid)?.role === 'leader') {
    const { data: code } = await sb.rpc('get_invite_code', { p_group_id: gid });
    if (code) G.codes[gid] = code;
  }
  const c = {}; (done || []).forEach(d => { c[d.task_id] = (c[d.task_id] || 0) + 1; });
  G.doneBy[gid] = c;
  if (typeof loadLeaderboard === 'function') loadLeaderboard(gid);
  if (document.getElementById('page-groups')?.classList.contains('active') && !groupsPageBusy()) renderGroupsPage();
}
// Typing in a form on the groups page? Then background updates wait.
function groupsPageBusy() {
  const root = document.getElementById('groups-root'); if (!root) return false;
  const a = document.activeElement;
  if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  const add = root.querySelector('#g-add');
  return !!(add && !add.hidden);
}

// ── Groups page ──────────────────────────────────────────────────────────────
function openGroup(gid) { G.activeId = gid; G.view = 'group'; G.msg = ''; renderGroupsPage(); loadGroupDetail(gid); }
function setGroupsView(v) { G.view = v; G.msg = ''; if (v !== 'group') G.activeId = null; renderGroupsPage(); if (v === 'clubs') searchClubs(G.clubQuery); }

function renderGroupsPage() {
  const root = document.getElementById('groups-root'); if (!root) return;
  if (!G.loaded && !G.error) { root.innerHTML = '<div class="groups-empty">Loading your groups…</div>'; loadGroups(); return; }
  if (G.error === 'setup') { root.innerHTML = '<div class="groups-empty">Groups are almost ready: the database update hasn’t been applied yet.</div>'; return; }
  if (!navigator.onLine || (G.error === 'network' && !G.loaded)) { root.innerHTML = '<div class="groups-empty">Groups need an internet connection. <button class="btn sm" id="g-retry">Try again</button></div>'; root.querySelector('#g-retry').onclick = () => { G.error = ''; loadGroups(); }; return; }
  const list = G.groups.map(g => `<button class="g-item${g.id === G.activeId ? ' active' : ''}" data-gopen="${esc(g.id)}">
      <span class="g-dot" style="background:${safeColor(g.color)}"></span>
      <span class="g-item-main"><span class="g-item-name">${esc(g.name)}</span><span class="g-item-sub">${g.kind === 'club' ? 'Club' : 'Group'}${g.role === 'leader' ? ' · Leader' : ''}</span></span>
    </button>`).join('');
  root.innerHTML = `<div class="groups-layout${G.view !== 'home' ? ' has-main' : ''}">
    <aside class="groups-side">
      <div class="groups-side-head"><h2>Groups &amp; Clubs</h2></div>
      <div class="groups-side-actions">
        <button class="btn primary sm" data-gview="new">+ New</button>
        <button class="btn sm" data-gview="join">Join with code</button>
        <button class="btn sm" data-gview="clubs">Find clubs</button>
      </div>
      ${G.invites.length ? `<div class="g-invites"><div class="g-invites-head">Invitations</div>${G.invites.map(i => `<div class="g-invite-item"><span class="g-dot" style="background:${safeColor(i.color)}"></span>
        <span class="g-item-main"><span class="g-item-name">${esc(i.name)}</span><span class="g-item-sub">${i.kind === 'club' ? 'Club' : 'Group'} · from ${esc(i.invited_by_name)}</span></span>
        <button class="btn primary sm" data-gaccept="${esc(i.group_id)}">Join</button><button class="g-icon-btn" data-gdecline="${esc(i.group_id)}" aria-label="Decline invite" title="Decline">&#10005;</button></div>`).join('')}</div>` : ''}
      <div class="groups-list">${list || '<div class="groups-side-empty">You\u2019re not in any groups yet.</div>'}</div>
    </aside>
    <section class="groups-main">${G.view !== 'home' ? '<button class="btn ghost sm g-back" data-gview="home">&#8249; All groups</button>' : ''}${groupsMainHTML()}</section>
  </div>`;
  bindGroupsPage(root);
}

function msgHTML() { return G.msg ? `<div class="g-msg ${G.msgKind === 'err' ? 'err' : 'ok'}" role="${G.msgKind === 'err' ? 'alert' : 'status'}">${esc(G.msg)}</div>` : ''; }

function groupsMainHTML() {
  if (G.view === 'new') return `<div class="g-card"><h3>New group or club</h3>${msgHTML()}
    <label class="composer-field"><span class="add-label">Name</span><input class="inp" id="g-new-name" maxlength="60" placeholder="e.g. Chemistry study group"/></label>
    <div class="composer-field"><span class="add-label">Type</span>
      <div class="g-kind">
        <label class="g-kind-opt"><input type="radio" name="g-kind" value="group" checked/><span><strong>Group</strong> · private. People join with your invite link or code, or accept an email invite from you.</span></label>
        <label class="g-kind-opt"><input type="radio" name="g-kind" value="club"/><span><strong>Club</strong> · public. Anyone on Progrex can find it and join.</span></label>
      </div></div>
    <label class="composer-field"><span class="add-label">Description (optional)</span><textarea class="inp" id="g-new-desc" rows="2" maxlength="500"></textarea></label>
    <div class="composer-field"><span class="add-label">Color</span><div class="g-colors">${GROUP_COLORS.map((c, i) => `<label class="g-color"><input type="radio" name="g-color" value="${c}"${i === 0 ? ' checked' : ''}/><span style="background:${c}" aria-label="${c}"></span></label>`).join('')}</div></div>
    <div class="g-actions"><button class="btn ghost" data-gview="home">Cancel</button><button class="btn primary" id="g-create">Create</button></div></div>`;
  if (G.view === 'join') return `<div class="g-card"><h3>Join with a code</h3>${msgHTML()}
    <p class="g-help">Ask the group leader for the 6-character code or invite link.</p>
    <div class="g-inline"><input class="inp g-code-inp" id="g-join-code" maxlength="12" placeholder="ABC234" autocomplete="off"/><button class="btn primary" id="g-join">Join</button></div></div>`;
  if (G.view === 'clubs') return `<div class="g-card"><h3>Find clubs</h3>${msgHTML()}
    <input class="inp" type="search" id="g-club-q" placeholder="Search clubs" value="${esc(G.clubQuery)}"/>
    <div class="g-clubs">${G.clubs.length ? G.clubs.map(c => `<div class="g-club"><span class="g-dot" style="background:${safeColor(c.color)}"></span>
      <span class="g-item-main"><span class="g-item-name">${esc(c.name)}</span><span class="g-item-sub">${c.member_count} member${c.member_count == 1 ? '' : 's'}${c.description ? ' · ' + esc(c.description.slice(0, 90)) : ''}</span></span>
      ${c.is_member ? `<button class="btn sm" data-gopen="${esc(c.id)}">Open</button>` : `<button class="btn primary sm" data-gjoinclub="${esc(c.id)}">Join</button>`}</div>`).join('') : '<div class="groups-side-empty">No clubs found. Start one with “+ New”.</div>'}</div></div>`;
  if (G.view === 'group') return groupDetailHTML();
  return `<div class="groups-empty"><h3>Plan together</h3><p>Groups are private: share an invite link or invite people by email. Clubs are public: anyone can find and join them.</p><p>Leaders add tasks, everyone in the group sees them in their planner, and each person ticks them off for themselves. Tasks drop off once they’re over.</p></div>`;
}

function groupDetailHTML() {
  const g = groupById(G.activeId);
  if (!g) return '<div class="groups-empty">This group is no longer available.</div>';
  const leader = g.role === 'leader', mem = G.members[g.id], counts = G.doneBy[g.id] || {};
  const tasks = G.tasks.filter(t => t.group_id === g.id && !isGroupTaskOver(t));
  const byDate = {}; tasks.forEach(t => { (byDate[t.date] = byDate[t.date] || []).push(t); });
  const dayLbl = k => (k === todayKey ? 'Today' : k === addDays(todayKey, 1) ? 'Tomorrow' : fmtKey(k).big);
  const memberCount = mem ? mem.length : null;
  const taskRows = Object.keys(byDate).sort().map(k => `<div class="g-day">${esc(dayLbl(k))}</div>${byDate[k].map(t => {
    const pm = PRIORITY_META[t.priority] || PRIORITY_META.medium, done = G.done.has(t.id);
    return `<div class="g-task${done ? ' done' : ''}">
      <button class="task-check${done ? ' on' : ''}" data-gcheck="${esc(t.id)}" aria-label="${done ? 'Mark not done' : 'Mark done'}">${done ? '<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>' : ''}</button>
      <span class="g-task-time">${t.time ? fmtTime12(t.time) : 'Anytime'}</span>
      <span class="g-item-main"><span class="g-item-name">${esc(t.text)}</span>${t.description ? `<span class="g-item-sub">${esc(t.description)}</span>` : ''}
        <span class="g-task-meta">${t.priority !== 'medium' ? `<span class="prio-flag" style="color:${pm.color}">${pm.label}</span>` : ''}${leader && memberCount ? `<span>${counts[t.id] || 0}/${memberCount} done</span>` : ''}</span></span>
      ${leader ? `<button class="g-icon-btn" data-gdeltask="${esc(t.id)}" aria-label="Remove task" title="Remove task">&#10005;</button>` : ''}
    </div>`;
  }).join('')}`).join('');
  return `<div class="g-card g-head" style="--gc:${safeColor(g.color)}">
      <div class="g-head-row"><span class="g-dot lg" style="background:${safeColor(g.color)}"></span><div><h3>${esc(g.name)}</h3>
      <div class="g-item-sub">${g.kind === 'club' ? 'Public club' : 'Private group'}${memberCount != null ? ` · ${memberCount} member${memberCount === 1 ? '' : 's'}` : ''} · You’re ${leader ? 'a leader' : 'a member'}</div></div></div>
      ${g.description ? `<p class="g-help">${esc(g.description)}</p>` : ''}
      ${msgHTML()}
      ${leader ? `<div class="g-invite">
        <div><div class="add-label">Invite code</div><div class="g-code">${esc(G.codes[g.id] || '…')}</div></div>
        <div class="g-invite-btns"><button class="btn sm" id="g-copy-link">Copy invite link</button><button class="btn sm ghost" id="g-new-code">New code</button></div>
      </div>
      <div class="g-inline"><input class="inp" type="email" id="g-add-email" placeholder="Invite someone by email"/><button class="btn sm" id="g-add-member">Invite</button></div>` : ''}
    </div>
    <div class="g-card"><div class="g-card-head"><h4>Tasks</h4>${leader ? '<button class="btn primary sm" id="g-show-add">+ Add task</button>' : ''}</div>
      ${leader ? `<div class="g-add" id="g-add" hidden>
        <input class="inp" id="g-t-text" maxlength="300" placeholder="Task, e.g. Team meeting"/>
        <div class="g-add-row"><label><span class="add-label">Date</span><input class="inp" type="date" id="g-t-date" value="${esc(S.selectedKey >= todayKey ? S.selectedKey : todayKey)}" min="${todayKey}"/></label>
        <label><span class="add-label">Time (optional)</span><input class="inp" type="time" id="g-t-time"/></label>
        <label><span class="add-label">Priority</span><select class="inp" id="g-t-prio"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option></select></label></div>
        <textarea class="inp" id="g-t-desc" rows="2" maxlength="2000" placeholder="Details (optional)"></textarea>
        <div class="g-actions"><button class="btn ghost sm" id="g-t-cancel">Cancel</button><button class="btn primary sm" id="g-t-save">Add to group</button></div>
      </div>` : ''}
      ${taskRows || `<div class="groups-side-empty">${leader ? 'No upcoming tasks. Add one for everyone.' : 'No upcoming tasks.'}</div>`}
      <p class="g-help small">Tasks drop off once they’re over: one minute after their time, or the next day if they have no time.</p>
    </div>
    ${typeof leaderboardCardHTML === 'function' ? leaderboardCardHTML(g) : ''}
    <div class="g-card"><h4>Members</h4>
      ${mem ? mem.map(m => `<div class="g-member"><span class="g-avatar">${esc((m.display_name || '?')[0].toUpperCase())}</span>
        <span class="g-item-main"><span class="g-item-name">${esc(m.display_name || 'member')}${m.user_id === S.userId ? ' (you)' : ''}</span></span>
        ${m.role === 'leader' ? '<span class="g-role">Leader</span>' : ''}
        ${leader && m.user_id !== S.userId ? `<button class="btn sm ghost" data-grole="${esc(m.user_id)}" data-to="${m.role === 'leader' ? 'member' : 'leader'}">${m.role === 'leader' ? 'Make member' : 'Make leader'}</button><button class="g-icon-btn" data-gkick="${esc(m.user_id)}" aria-label="Remove from group" title="Remove from group">&#10005;</button>` : ''}
      </div>`).join('') : '<div class="groups-side-empty">Loading members…</div>'}
    </div>
    <div class="g-danger">
      <button class="btn sm ghost" id="g-leave">Leave ${g.kind === 'club' ? 'club' : 'group'}</button>
      ${leader ? `<button class="btn sm ghost" id="g-rename">Rename</button><button class="btn sm danger" id="g-delete">Delete ${g.kind === 'club' ? 'club' : 'group'}</button>` : ''}
    </div>`;
}

let _clubTimer = null;
async function searchClubs(q) {
  G.clubQuery = q || '';
  const { data, error } = await sb.rpc('club_directory', { p_query: G.clubQuery });
  if (error) { G.msg = friendlyGroupError(error); G.msgKind = 'err'; }
  G.clubs = data || [];
  if (G.view === 'clubs') {
    const inp = document.getElementById('g-club-q'), pos = inp ? inp.selectionStart : null, focused = document.activeElement === inp;
    renderGroupsPage();
    const n = document.getElementById('g-club-q'); if (n && focused) { n.focus(); if (pos != null) n.setSelectionRange(pos, pos); }
  }
}

function bindGroupsPage(root) {
  const $ = id => root.querySelector('#' + id);
  root.querySelectorAll('[data-gview]').forEach(b => { b.onclick = () => setGroupsView(b.dataset.gview); });
  root.querySelectorAll('[data-gopen]').forEach(b => { b.onclick = () => openGroup(b.dataset.gopen); });
  root.querySelectorAll('[data-gaccept]').forEach(b => { b.onclick = () => groupAction(async () => {
    const { error } = await sb.rpc('respond_invite', { p_group_id: b.dataset.gaccept, p_accept: true });
    if (error) throw error;
    G.activeId = b.dataset.gaccept; G.view = 'group';
  }, 'You joined.'); });
  root.querySelectorAll('[data-gdecline]').forEach(b => { b.onclick = () => groupAction(async () => {
    const { error } = await sb.rpc('respond_invite', { p_group_id: b.dataset.gdecline, p_accept: false });
    if (error) throw error;
  }, 'Invite declined.'); });
  bindGroupTaskRows(root);
  const g = groupById(G.activeId);

  if ($('g-create')) $('g-create').onclick = async () => {
    const name = $('g-new-name').value.trim();
    if (!name) { $('g-new-name').focus(); return; }
    const kind = root.querySelector('input[name="g-kind"]:checked').value;
    const color = root.querySelector('input[name="g-color"]:checked').value;
    $('g-create').disabled = true;
    await groupAction(async () => {
      const { data, error } = await sb.rpc('create_group', { p_name: name, p_kind: kind, p_description: $('g-new-desc').value.trim(), p_color: color });
      if (error) throw error;
      G.activeId = data.id; G.view = 'group';
    }, kind === 'club' ? 'Club created. Anyone can find it under “Find clubs”.' : 'Group created. Share the invite link to bring people in.');
  };
  if ($('g-join')) {
    const go = async () => {
      const code = $('g-join-code').value.trim(); if (!code) return;
      await groupAction(async () => {
        const { data, error } = await sb.rpc('join_group_by_code', { p_code: code });
        if (error) throw error;
        G.activeId = data; G.view = 'group';
      }, 'You joined the group.');
    };
    $('g-join').onclick = go;
    $('g-join-code').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('g-join-code')?.focus(), 20);
  }
  if ($('g-club-q')) $('g-club-q').oninput = e => { clearTimeout(_clubTimer); _clubTimer = setTimeout(() => searchClubs(e.target.value), 300); };
  root.querySelectorAll('[data-gjoinclub]').forEach(b => { b.onclick = () => groupAction(async () => {
    const { error } = await sb.rpc('join_club', { p_group_id: b.dataset.gjoinclub });
    if (error) throw error;
    G.activeId = b.dataset.gjoinclub; G.view = 'group';
  }, 'You joined the club.'); });

  if (!g) return;
  if ($('g-copy-link')) $('g-copy-link').onclick = async () => {
    if (!G.codes[g.id]) return;
    const link = inviteLink(G.codes[g.id]);
    try { await navigator.clipboard.writeText(link); G.msg = 'Invite link copied.'; G.msgKind = 'ok'; }
    catch (e) { prompt('Copy this invite link:', link); }
    renderGroupsPage();
  };
  if ($('g-new-code')) $('g-new-code').onclick = () => {
    if (!confirm('Make a new invite code? The old code and link will stop working.')) return;
    groupAction(async () => { const { data, error } = await sb.rpc('regenerate_invite_code', { p_group_id: g.id }); if (error) throw error; G.codes[g.id] = data; }, 'New invite code made.');
  };
  if ($('g-add-member')) {
    const add = async () => {
      const email = $('g-add-email').value.trim(); if (!email.includes('@')) { $('g-add-email').focus(); return; }
      await groupAction(async () => {
        const { error } = await sb.rpc('invite_by_email', { p_group_id: g.id, p_email: email });
        if (error) throw error;
      }, 'If that email has a Progrex account, they\u2019ll see your invite on their Groups page. You can also send them the invite link.');
    };
    $('g-add-member').onclick = add;
    $('g-add-email').onkeydown = e => { if (e.key === 'Enter') add(); };
  }
  if ($('g-show-add')) $('g-show-add').onclick = () => { $('g-add').hidden = false; $('g-show-add').hidden = true; $('g-t-text').focus(); };
  if ($('g-t-cancel')) $('g-t-cancel').onclick = () => { $('g-add').hidden = true; $('g-show-add').hidden = false; };
  if ($('g-t-save')) {
    const save = async () => {
      const text = $('g-t-text').value.trim(), date = $('g-t-date').value, time = $('g-t-time').value || null;
      if (!text) { $('g-t-text').focus(); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { $('g-t-date').focus(); return; }
      if (isGroupTaskOver({ date, time })) { G.msg = 'That time has already passed. Pick a later date or time.'; G.msgKind = 'err'; renderGroupsPage(); return; }
      $('g-t-save').disabled = true;
      await groupAction(async () => {
        const { error } = await sb.from('group_tasks').insert({ group_id: g.id, text, date, time, priority: $('g-t-prio').value, description: $('g-t-desc').value.trim(), created_by: S.userId });
        if (error) throw error;
      }, 'Task added for everyone in the group.');
    };
    $('g-t-save').onclick = save;
    $('g-t-text').onkeydown = e => { if (e.key === 'Enter') save(); };
  }
  root.querySelectorAll('[data-gdeltask]').forEach(b => { b.onclick = () => {
    if (!confirm('Remove this task for everyone in the group?')) return;
    groupAction(async () => { const { data, error } = await sb.from('group_tasks').delete().eq('id', b.dataset.gdeltask).select('id'); if (error) throw error; if (!data || !data.length) throw new Error('Only leaders can do that.'); }, 'Task removed.');
  }; });
  root.querySelectorAll('[data-grole]').forEach(b => { b.onclick = () => groupAction(async () => {
    const { error } = await sb.rpc('set_member_role', { p_group_id: g.id, p_user_id: b.dataset.grole, p_role: b.dataset.to });
    if (error) throw error;
  }, b.dataset.to === 'leader' ? 'They’re now a leader.' : 'They’re now a member.'); });
  root.querySelectorAll('[data-gkick]').forEach(b => { b.onclick = () => {
    if (!confirm('Remove this person from the group?')) return;
    groupAction(async () => { const { data, error } = await sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', b.dataset.gkick).select('user_id'); if (error) throw error; if (!data || !data.length) throw new Error('Only leaders can do that.'); }, 'Removed.');
  }; });
  if ($('g-leave')) $('g-leave').onclick = () => {
    const lastLeader = g.role === 'leader' && (G.members[g.id] || []).filter(m => m.role === 'leader').length <= 1 && (G.members[g.id] || []).length > 1;
    if (!confirm(lastLeader ? 'You’re the only leader. If you leave, the longest-standing member becomes leader. Leave?' : `Leave ${g.name}?`)) return;
    groupAction(async () => { const { error } = await sb.rpc('leave_group', { p_group_id: g.id }); if (error) throw error; G.activeId = null; G.view = 'home'; }, 'You left the group.');
  };
  if ($('g-rename')) $('g-rename').onclick = () => {
    const name = (prompt('New name:', g.name) || '').trim(); if (!name || name === g.name) return;
    groupAction(async () => { const { data, error } = await sb.from('groups').update({ name: name.slice(0, 60) }).eq('id', g.id).select('id'); if (error) throw error; if (!data || !data.length) throw new Error('Only leaders can do that.'); }, 'Renamed.');
  };
  if ($('g-delete')) $('g-delete').onclick = () => {
    if (!confirm(`Delete ${g.name} for everyone? Its tasks will be removed too. This can’t be undone.`)) return;
    groupAction(async () => { const { data, error } = await sb.from('groups').delete().eq('id', g.id).select('id'); if (error) throw error; if (!data || !data.length) throw new Error('Only leaders can do that.'); G.activeId = null; G.view = 'home'; }, 'Deleted.');
  };
}
