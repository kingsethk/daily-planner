// imports.js: calendars brought INTO Progrex (Canvas, Google, Outlook, Apple).
// The server reads the calendar link and turns each event into a task; see
// api/imports.js. Imported tasks get their own category, named after the calendar.

const IMPORT_SYNC_EVERY_MS = 3 * 3600e3;
let _imports = null;          // [{id,name,color,cat_id,last_synced,last_error}] or null when unknown
let _importsMissing = false;  // database change not run yet
let _importBusy = false;

const IMPORT_HELP = [
  ['Canvas', 'On a computer, open Canvas and go to Calendar. Click <b>Calendar Feed</b> (bottom right), then copy the link. The Canvas phone app doesn’t show this link.'],
  ['Google Calendar', 'On a computer: Settings → click the calendar under “Settings for my calendars” → Integrate calendar → copy <b>Secret address in iCal format</b>.'],
  ['Outlook', 'Outlook.com: Settings → Calendar → Shared calendars → Publish a calendar → “Can view all details” → copy the <b>ICS</b> link.'],
  ['Apple Calendar', 'iCloud.com or the Calendar app: share the calendar, turn on <b>Public Calendar</b>, then copy the link.'],
];

async function loadImports() {
  if (!S.userId) return;
  try {
    const { data, error } = await sb.from('calendar_imports').select('id,name,color,cat_id,last_synced,last_error').order('created_at');
    if (error) { _importsMissing = /calendar_imports|schema cache|PGRST205|42P01/i.test((error.code || '') + ' ' + (error.message || '')); throw error; }
    _importsMissing = false; _imports = data || [];
  } catch (e) { if (!_importsMissing) _imports = _imports || null; }
}

async function importsApi(payload) {
  const session = await getSession();
  const r = await fetch('/api/imports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') },
    body: JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...payload }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'That didn’t work. Check your connection and try again.');
  return body;
}

// Pull the new tasks and categories onto the screen
async function afterImportChange() {
  try {
    if (typeof syncPendingWrites === 'function') await syncPendingWrites();
    const [tasks, cats] = await Promise.all([dbLoadTasks(), dbLoadCategories()]);
    if (getPending().length) return; // never write over changes that haven't synced yet
    if (tasks && Object.keys(tasks).length) S.tasks = mergeRemoteTasks(tasks);
    S.customCats = cats || S.customCats;
    saveLocal(); injectCatStyles(); renderTasksWidget(); renderCalWidget();
  } catch (e) {}
}

// Runs at start-up: quietly re-reads calendars that haven't been checked for a while
async function autoSyncImports() {
  await loadImports();
  if (!_imports || !_imports.length) return;
  const stale = _imports.some(i => !i.last_synced || Date.now() - Date.parse(i.last_synced) > IMPORT_SYNC_EVERY_MS);
  if (!stale || _importBusy) return;
  _importBusy = true;
  try { const r = await importsApi({ action: 'sync' }); await afterImportChange(); await loadImports(); refreshImportsCard(); tellAboutSync(r.results); }
  catch (e) {} finally { _importBusy = false; }
}
function startImports() { setTimeout(autoSyncImports, 4000); }

// ── Telling people about the tasks an import made ────────────────────────────
// A popup when a calendar is first added; a small message for later syncs.
function closeImportPopup() { document.getElementById('imp-modal')?.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('imp-modal')) closeImportPopup(); });

const countTasks = n => `${n} new task${n === 1 ? '' : 's'}`;
function sampleWhen(t) {
  const d = new Date(t.date + 'T00:00:00');
  const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (!t.time) return day;
  const [h, m] = t.time.split(':').map(Number);
  return day + ', ' + new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function showDay(date) {
  const d = new Date(date + 'T00:00:00');
  closeSettings(); switchPage('planner');
  S.calYear = d.getFullYear(); S.calMonth = d.getMonth(); S.selectedKey = dateKey(d);
  renderTasksWidget(); renderCalWidget();
}

// sets: [{ name, added, sample: [{title,date,time}] }]
function openImportPopup(sets) {
  closeImportPopup();
  const total = sets.reduce((n, s) => n + s.added, 0);
  const sample = sets.flatMap(s => s.sample || []).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 4);
  const names = sets.map(s => s.name).join(' and ');
  const el = document.createElement('div');
  el.className = 'modal-backdrop open'; el.id = 'imp-modal';
  el.innerHTML = `<div class="modal imp-modal" role="dialog" aria-modal="true" aria-labelledby="imp-h">
    <h3 id="imp-h">${countTasks(total)} from ${esc(names)}</h3>
    <p>Progrex turns each event in this calendar into a task on its date, and adds new ones as they appear.</p>
    <ul class="imp-list">${sample.map(t => `<li><span class="imp-list-t">${esc(t.title)}</span><span class="imp-list-d">${esc(sampleWhen(t))}</span></li>`).join('')}</ul>
    ${total > sample.length ? `<p class="imp-more">and ${total - sample.length} more</p>` : ''}
    <p class="imp-note">Don’t want them? Remove the calendar in Settings and its unfinished tasks go too.</p>
    <div class="modal-actions"><button type="button" class="btn primary" id="imp-see">See the first one</button><button type="button" class="btn" id="imp-ok">Got it</button></div>
  </div>`;
  document.body.appendChild(el);
  el.onclick = e => { if (e.target === el) closeImportPopup(); };
  el.querySelector('#imp-ok').onclick = closeImportPopup;
  const see = el.querySelector('#imp-see');
  if (sample.length) see.onclick = () => { closeImportPopup(); showDay(sample[0].date); }; else see.remove();
  (sample.length ? see : el.querySelector('#imp-ok')).focus();
}

function tellAboutSync(results) {
  const sets = (results || []).filter(r => r && r.added > 0);
  if (!sets.length || typeof showNotifToast !== 'function') return;
  const total = sets.reduce((n, s) => n + s.added, 0);
  const first = sets[0].sample && sets[0].sample[0];
  showNotifToast({
    title: `${countTasks(total)} from ${sets.map(s => s.name).join(' and ')}`,
    body: first ? first.title + (total > 1 ? ` and ${total - 1} more` : '') : '',
    open: () => openImportPopup(sets),
  });
}

function timeAgo(iso) {
  if (!iso) return 'not yet';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); return h < 24 ? h + ' hr ago' : Math.round(h / 24) + ' days ago';
}

function importsCardInner() {
  if (_importsMissing) return '<h3>Bring calendars into Progrex</h3><p>Calendar importing is almost ready. Check back soon.</p>';
  const list = _imports === null ? '<p>Loading your calendars…</p>' : _imports.map(i => `
    <div class="imp-row">
      <span class="cat-swatch" style="background:${/^#[0-9a-f]{6}$/i.test(i.color) ? i.color : '#5B7BC0'}"></span>
      <span class="imp-main"><span class="imp-name">${esc(i.name)}</span>
        <span class="imp-sub${i.last_error ? ' err' : ''}">${i.last_error ? esc(i.last_error) : 'Updated ' + timeAgo(i.last_synced)}</span></span>
      <button class="btn sm" data-imp-sync="${esc(i.id)}">Sync</button>
      <button class="cat-row-del" data-imp-del="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">&#10005;</button>
    </div>`).join('');
  return `<h3>Bring calendars into Progrex</h3>
    <p>Add Canvas assignments, Google, Outlook or Apple calendars. Each event is added to your tasks on its date and updates every few hours.</p>
    ${list}
    <div class="imp-form">
      <input class="inp" id="imp-name" maxlength="40" placeholder="Name, e.g. Canvas" aria-label="Calendar name"/>
      <input class="inp" id="imp-url" type="url" placeholder="Paste the calendar link (https:// or webcal://)" aria-label="Calendar link" autocomplete="off"/>
      <button class="btn primary sm" id="imp-add">Add calendar</button>
    </div>
    <div class="imp-msg" id="imp-msg" role="status"></div>
    <details class="imp-help"><summary>Where do I find the link?</summary>
      ${IMPORT_HELP.map(([n, t]) => `<p><b>${n}:</b> ${t}</p>`).join('')}
      <p>Keep these links private: anyone who has one can see that calendar.</p>
    </details>`;
}
function importsSettingsHTML() { return `<div class="settings-section" id="imports-section">${importsCardInner()}</div>`; }
function refreshImportsCard() { const el = document.getElementById('imports-section'); if (el) { el.innerHTML = importsCardInner(); bindImports(); } }

function bindImports() {
  const sec = document.getElementById('imports-section'); if (!sec) return;
  if (_imports === null && !_importsMissing) loadImports().then(refreshImportsCard);
  const msg = t => { const m = document.getElementById('imp-msg'); if (m) m.textContent = t; };
  const add = sec.querySelector('#imp-add');
  if (add) add.onclick = async () => {
    const name = sec.querySelector('#imp-name').value.trim(), url = sec.querySelector('#imp-url').value.trim();
    if (!url) return msg('Paste the calendar link first.');
    add.disabled = true; add.textContent = 'Adding…'; msg('Reading the calendar. This can take a few seconds.');
    try {
      const r = await importsApi({ action: 'add', name: name || 'Calendar', url });
      await afterImportChange(); await loadImports(); refreshImportsCard();
      const n = r.result && r.result.events;
      msg(r.result && r.result.error ? r.result.error : `Added ${n} event${n === 1 ? '' : 's'} as tasks.`);
      if (r.result && r.result.added > 0) openImportPopup([r.result]);
    } catch (e) { msg(e.message); add.disabled = false; add.textContent = 'Add calendar'; }
  };
  sec.querySelectorAll('[data-imp-sync]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Syncing…';
    try { const r = await importsApi({ action: 'sync', id: b.dataset.impSync }); await afterImportChange(); await loadImports(); refreshImportsCard();
      const x = r.results && r.results[0]; msg(x && x.error ? x.error : `Up to date: ${x ? x.events : 0} events.`); tellAboutSync(r.results); }
    catch (e) { msg(e.message); b.disabled = false; b.textContent = 'Sync'; }
  });
  sec.querySelectorAll('[data-imp-del]').forEach(b => b.onclick = async () => {
    const imp = (_imports || []).find(i => i.id === b.dataset.impDel);
    if (!confirm(`Remove ${imp ? imp.name : 'this calendar'}? Its tasks that aren’t done yet will be removed too. Finished ones stay.`)) return;
    b.disabled = true;
    try { await importsApi({ action: 'remove', id: b.dataset.impDel }); await afterImportChange(); await loadImports(); refreshImportsCard(); msg('Calendar removed.'); }
    catch (e) { msg(e.message); b.disabled = false; }
  });
}
