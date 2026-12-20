// admin.js: the owner dashboard. The numbers come from /api/admin/stats, which
// only answers accounts listed in the app_admins table.
const sbAdmin = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const nf = n => n == null ? '–' : Number(n).toLocaleString();
let data = null, query = '', showAll = false;

function ago(iso) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' hr ago';
  const d = Math.round(h / 24); return d < 31 ? d + (d === 1 ? ' day ago' : ' days ago') : new Date(iso).toLocaleDateString();
}
const day = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const shortDay = k => new Date(k + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function message(html) { $('ad').innerHTML = '<h1>Owner dashboard</h1><p class="ad-msg">' + html + '</p>'; }

async function load() {
  $('ad-refresh').disabled = true;
  try {
    const { data: s } = await sbAdmin.auth.getSession();
    const session = s && s.session;
    if (!session) return message('Sign in to Progrex first, then come back to this page. <a href="/">Go to Progrex</a>');
    const r = await fetch('/api/admin/stats?tz=' + encodeURIComponent(TZ), { headers: { Authorization: 'Bearer ' + session.access_token } });
    const body = await r.json().catch(() => ({}));
    if (r.status === 401) return message('Your sign-in has expired. <a href="/">Open Progrex</a> to sign in again, then reload this page.');
    if (body.error === 'not_set_up') return message('The dashboard isn’t set up yet. Run <code>supabase/migrations/20261220_activity_and_owner.sql</code> in Supabase, then add your account to <code>app_admins</code>.');
    if (body.error === 'not_owner') return message('This page is only for the owner of Progrex.');
    if (!r.ok) return message('Couldn’t load the numbers. Try Refresh in a minute.');
    data = body; render();
  } catch (e) {
    message('Couldn’t load the numbers. Check your connection and try Refresh.');
  } finally { $('ad-refresh').disabled = false; }
}

function tile(n, label, sub, live) {
  return `<div class="ad-tile${live ? ' live' : ''}"><div class="n">${nf(n)}</div><div class="l">${esc(label)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>`;
}

function chart(signups) {
  const max = Math.max(1, ...signups.map(d => d.n));
  const total = signups.reduce((a, d) => a + d.n, 0);
  const bars = signups.map(d => `<div class="ad-bar${d.n ? '' : ' zero'}" tabindex="0" aria-label="${esc(shortDay(d.date))}: ${d.n} sign-up${d.n === 1 ? '' : 's'}">
      <i style="height:${(d.n / max) * 100}%"></i><span class="ad-tip">${esc(shortDay(d.date))}: <b>${d.n}</b> sign-up${d.n === 1 ? '' : 's'}</span></div>`).join('');
  return `<div class="ad-card"><h2>New accounts, last 30 days</h2>
    <p class="ad-sub">${nf(total)} in total · busiest day ${nf(max === 1 && !total ? 0 : max)}</p>
    <div class="ad-chart" role="img" aria-label="New accounts per day for the last 30 days">${bars}</div>
    <div class="ad-axis"><span>${esc(shortDay(signups[0].date))}</span><span>${esc(shortDay(signups[signups.length - 1].date))}</span></div>
    <details class="ad-table"><summary>Show as a table</summary><table><thead><tr><th>Day</th><th class="num">New accounts</th></tr></thead>
      <tbody>${signups.slice().reverse().map(d => `<tr><td>${esc(shortDay(d.date))}</td><td class="num">${d.n}</td></tr>`).join('')}</tbody></table></details>
  </div>`;
}

function rows() {
  const q = query.trim().toLowerCase();
  const list = data.users.filter(u => !q || u.email.toLowerCase().includes(q));
  const shown = showAll ? list : list.slice(0, 100);
  return { list, html: shown.map(u => `<tr>
      <td class="em">${u.online ? '<span class="ad-dot" title="Online now"></span>' : ''}${esc(u.email)}${u.confirmed ? '' : '<span class="ad-tag">not confirmed</span>'}</td>
      <td>${esc(day(u.joined))}</td>
      <td>${u.online ? 'Online now' : esc(ago(u.lastSeen))}</td>
      <td class="num">${nf(u.daysActive)}</td>
      <td>${esc(ago(u.lastSignIn))}</td></tr>`).join('') };
}

function renderTable() {
  const { list, html } = rows();
  $('ad-rows').innerHTML = html || '<tr><td colspan="5">No accounts match.</td></tr>';
  $('ad-count').textContent = query ? `${list.length} of ${data.users.length}` : `${data.users.length}`;
  $('ad-more').hidden = showAll || list.length <= 100;
}

function render() {
  const d = data, t = d.totals || {};
  $('ad-updated').textContent = 'Updated ' + new Date(d.generated).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  $('ad').innerHTML = `<h1>Owner dashboard</h1>
    ${d.tracking ? '' : '<p class="ad-msg">Active-user numbers start once the database change is run.</p>'}
    <div class="ad-tiles">
      ${tile(d.online, 'Online now', 'Progrex open in the last 5 min', true)}
      ${tile(d.activeToday, 'Used it today')}
      ${tile(d.active7, 'This week', 'last 7 days')}
      ${tile(d.active30, 'This month', 'last 30 days')}
      ${tile(d.accounts, 'Accounts', `${nf(d.new7)} new this week`)}
      ${t.plus != null ? tile(t.plus, 'Plus subscribers') : ''}
    </div>
    ${chart(d.signups)}
    <div class="ad-card"><h2>Everything in Progrex</h2><p class="ad-sub">Totals across all accounts</p>
      <div class="ad-totals">${[['Tasks', t.tasks], ['Goals', t.goals], ['Notes', t.notes], ['Journal entries', t.journal], ['Groups', t.groups], ['Imported calendars', t.imports]]
        .filter(([, n]) => n != null).map(([l, n]) => `<span><b>${nf(n)}</b> ${l}</span>`).join('')}</div></div>
    <div class="ad-card"><div class="ad-head"><h2>Accounts <span class="ad-tag" id="ad-count"></span></h2>
      <input class="inp" id="ad-search" type="search" placeholder="Search by email" aria-label="Search accounts by email" value="${esc(query)}"/></div>
      <p class="ad-sub">Most recently active first. You only see accounts and activity times here, never anyone’s tasks, notes or journal.</p>
      <div class="ad-scroll"><table><thead><tr><th>Email</th><th>Joined</th><th>Last active</th><th class="num">Days used</th><th>Last sign-in</th></tr></thead><tbody id="ad-rows"></tbody></table></div>
      <button class="btn sm ad-more" id="ad-more" type="button">Show all</button></div>`;
  renderTable();
  $('ad-search').oninput = e => { query = e.target.value; renderTable(); };
  $('ad-more').onclick = () => { showAll = true; renderTable(); };
}

$('ad-refresh').onclick = load;
load();
setInterval(() => { if (document.visibilityState === 'visible' && document.activeElement?.id !== 'ad-search') load(); }, 60000);
