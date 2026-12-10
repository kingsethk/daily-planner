// tour.js — the guided tour. Shown once after a person first signs in on a
// device, and again any time from Settings → Help.

const TOUR_KEY = 'progrex_tour_done';

// Finds the first matching element that is actually on screen, so one step can
// point at the top nav on a computer and the bottom bar on a phone.
function tourPick(selectors) {
  for (const s of [].concat(selectors || [])) {
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el;
    }
  }
  return null;
}

const TOUR_STEPS = [
  { page: 'planner', title: 'Welcome to Progrex',
    body: 'Here is a quick look at the main parts. It takes about a minute, and you can watch it again any time from Settings, under Help.' },
  { page: 'planner', target: '#w-tasks', title: 'Your tasks',
    body: 'Tap <b>+ Add a task</b> to add one. You can give it a time, priority, category, subtasks, and make it repeat. Tick the box when it is done, or tap a task to edit it.' },
  { page: 'planner', target: '#rw-strip', title: 'Streaks and levels',
    body: 'Finishing tasks, goals and journal entries earns XP and levels you up. Get something done every day to keep your streak going. Tap here to see your badges.' },
  { page: 'planner', target: '#w-calendar', title: 'Calendar',
    body: 'See which days have tasks. Tap a day to plan it, or tap <b>Expand</b> for month, week and day views.' },
  { page: 'planner', target: '#w-goals', title: 'Goals',
    body: 'For bigger things. Break a goal into steps and tick them off as you go.' },
  { page: 'journal', target: ['.bottom-nav [data-page="journal"]', 'nav [data-page="journal"]'], title: 'Journal',
    body: 'A place to write about your day. One entry per day, and you can look back at older ones.' },
  { page: 'notes', target: ['.bottom-nav [data-page="notes"]', 'nav [data-page="notes"]'], title: 'Notes',
    body: 'Keep notes for anything: class notes, lists, ideas. They are saved as you type.' },
  { page: 'groups', target: ['.bottom-nav [data-page="groups"]', 'nav [data-page="groups"]'], title: 'Groups and clubs',
    body: 'Start a group with friends or join one with a code. Members share tasks and see a weekly leaderboard. Clubs are public groups anyone can find and join.' },
  { page: 'planner', target: ['.bottom-nav [data-action="settings"]', '#settings-btn'], title: 'Settings',
    body: 'Add your own categories, turn on reminders, connect your calendar app and back up your data. <b>Help</b> is in here too, if you want to see this tour again.' },
  { page: 'planner', title: 'You are all set',
    body: 'A good first step: add one task for today and tick it off.' },
];

let _tour = null;          // { i, el, hole, card, onMove, onKey, lastFocus }
let _tourCheckedFor = null; // the account the first-run check last ran for

function tourDone() { try { return !!localStorage.getItem(TOUR_KEY + ':' + (S.userId || 'local')); } catch (e) { return true; } }
function tourMarkDone() { try { localStorage.setItem(TOUR_KEY + ':' + (S.userId || 'local'), '1'); } catch (e) {} }

// Called from initApp. Only the first time on this device for this account,
// and only when nothing else (an invite, a password reset) is on screen.
function maybeStartTour() {
  const who = S.userId || 'local';
  if (_tourCheckedFor === who) return;
  _tourCheckedFor = who;
  if (tourDone()) return;
  setTimeout(() => {
    const app = document.getElementById('app-screen');
    const busy = document.querySelector('.modal-backdrop.open, .settings-panel.open');
    if (_tour || busy || (app && getComputedStyle(app).display === 'none')) return;
    startTour();
  }, 900);
}

function startTour() {
  if (_tour) return;
  tourMarkDone();
  if (typeof closeSettings === 'function') closeSettings();
  const el = document.createElement('div');
  el.id = 'tour';
  el.innerHTML = `<div class="tour-hole" aria-hidden="true"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" tabindex="-1">
      <div class="tour-count" id="tour-count"></div>
      <h3 id="tour-title"></h3>
      <p id="tour-body"></p>
      <div class="tour-dots" aria-hidden="true">${TOUR_STEPS.map(() => '<span></span>').join('')}</div>
      <div class="tour-btns">
        <button class="btn ghost sm" id="tour-skip">Skip tour</button>
        <span style="flex:1"></span>
        <button class="btn sm" id="tour-back">Back</button>
        <button class="btn primary sm" id="tour-next">Next</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  _tour = { i: 0, el, hole: el.querySelector('.tour-hole'), card: el.querySelector('.tour-card'), lastFocus: document.activeElement };
  el.querySelector('#tour-skip').onclick = endTour;
  el.querySelector('#tour-back').onclick = () => tourGo(_tour.i - 1);
  el.querySelector('#tour-next').onclick = () => (_tour.i >= TOUR_STEPS.length - 1 ? endTour() : tourGo(_tour.i + 1));
  _tour.onMove = () => tourPlace();
  _tour.onKey = e => {
    if (!_tour) return;
    if (e.key === 'Escape') { e.preventDefault(); endTour(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); _tour.i < TOUR_STEPS.length - 1 ? tourGo(_tour.i + 1) : endTour(); }
    else if (e.key === 'ArrowLeft' && _tour.i > 0) { e.preventDefault(); tourGo(_tour.i - 1); }
    else if (e.key === 'Tab') { // keep focus inside the card
      const f = [..._tour.card.querySelectorAll('button:not([disabled])')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  window.addEventListener('resize', _tour.onMove);
  window.addEventListener('scroll', _tour.onMove, true);
  document.addEventListener('keydown', _tour.onKey, true);
  tourGo(0);
}

function tourGo(i) {
  if (!_tour) return;
  i = Math.max(0, Math.min(TOUR_STEPS.length - 1, i));
  _tour.i = i;
  const s = TOUR_STEPS[i], last = i === TOUR_STEPS.length - 1;
  if (s.page && typeof switchPage === 'function' && !document.getElementById('page-' + s.page)?.classList.contains('active')) switchPage(s.page);
  _tour.card.querySelector('#tour-count').textContent = `${i + 1} of ${TOUR_STEPS.length}`;
  _tour.card.querySelector('#tour-title').textContent = s.title;
  _tour.card.querySelector('#tour-body').innerHTML = s.body;
  _tour.card.querySelectorAll('.tour-dots span').forEach((d, n) => d.classList.toggle('on', n === i));
  _tour.card.querySelector('#tour-back').hidden = i === 0;
  _tour.card.querySelector('#tour-skip').hidden = last;
  const next = _tour.card.querySelector('#tour-next');
  next.textContent = i === 0 ? 'Show me' : last ? 'Done' : 'Next';
  const t = tourPick(s.target);
  if (t) {
    const r = t.getBoundingClientRect();
    if (r.top < 70 || r.bottom > window.innerHeight - 120) t.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
  tourPlace();
  next.focus({ preventScroll: true });
}

// Puts the spotlight on the step's element and the card next to it.
function tourPlace() {
  if (!_tour) return;
  const s = TOUR_STEPS[_tour.i], hole = _tour.hole, card = _tour.card;
  const vw = window.innerWidth, vh = window.innerHeight, pad = 8, gap = 14, m = 12;
  const t = tourPick(s.target);
  card.style.left = card.style.top = '';
  if (!t) {
    hole.classList.add('none');
    _tour.el.classList.add('centered');
    return;
  }
  _tour.el.classList.remove('centered');
  hole.classList.remove('none');
  const r = t.getBoundingClientRect();
  // Keep the spotlight on screen even for a tall widget
  const top = Math.max(m, r.top - pad), bottom = Math.min(vh - m, r.bottom + pad);
  const left = Math.max(m, r.left - pad), right = Math.min(vw - m, r.right + pad);
  Object.assign(hole.style, { top: top + 'px', left: left + 'px', width: (right - left) + 'px', height: Math.max(0, bottom - top) + 'px' });
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let y;
  if (bottom + gap + ch <= vh - m) y = bottom + gap;            // below
  else if (top - gap - ch >= m) y = top - gap - ch;              // above
  else y = vh - ch - m - (vw < 768 ? 84 : 0);                    // over it, clear of the phone bar
  let x = (left + right) / 2 - cw / 2;
  x = Math.max(m, Math.min(vw - cw - m, x));
  card.style.left = x + 'px';
  card.style.top = Math.max(m, y) + 'px';
}

function endTour() {
  if (!_tour) return;
  window.removeEventListener('resize', _tour.onMove);
  window.removeEventListener('scroll', _tour.onMove, true);
  document.removeEventListener('keydown', _tour.onKey, true);
  _tour.el.remove();
  const back = _tour.lastFocus;
  _tour = null;
  if (typeof switchPage === 'function') switchPage('planner');
  if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
}
