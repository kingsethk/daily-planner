// plans.js: the free plan (with a small ad tab) and Progrex Plus ($5 a month).
// Nothing here shows until PLANS_ENABLED is true in config.js. To look at it
// before then, open the site with ?plans=preview (that browser tab only).

const PLUS_PRICE = '$5';
const PLUS_FEATURES = ['No ad tab, on any device', 'Helps pay for running Progrex'];
// What the ad tab shows until an ad network is set up.
const HOUSE_ADS = [
  { title: 'Prefer it without the ad tab?', text: `Progrex Plus removes it for ${PLUS_PRICE} a month.`, cta: 'See Plus', act: () => openPlusWindow() },
  { title: 'Plan with your friends', text: 'Start a group, share tasks and see who tops the weekly leaderboard.', cta: 'Open Groups', act: () => switchPage('groups') },
];
const AD_CLOSED_KEY = 'progrex_ad_closed';
const PLAN_KEY = 'progrex_plan';
const PLUS_GRACE_MS = 3 * 86400000; // renewals can take a little while to arrive

const _plansPreview = (() => {
  try {
    if (new URLSearchParams(location.search).get('plans') === 'preview') sessionStorage.setItem('progrex_plans_preview', '1');
    return sessionStorage.getItem('progrex_plans_preview') === '1';
  } catch (e) { return false; }
})();
const plansOn = () => _plansPreview || (typeof PLANS_ENABLED !== 'undefined' && PLANS_ENABLED === true);

// null = not known yet. Ads only ever show to people we know are on the free plan.
let _plan = null; // { plus, until, ending, problem }

function planFromRow(row, now = Date.now()) {
  if (!row) return { plus: false };
  const until = row.current_period_end ? Date.parse(row.current_period_end) : null;
  const paid = ['active', 'trialing', 'past_due'].includes(row.status) && (!until || until + PLUS_GRACE_MS > now);
  return { plus: paid, until, ending: paid && !!row.cancel_at_period_end, problem: paid && row.status === 'past_due' };
}
function isPlus() { return !!(_plan && _plan.plus); }

async function fetchPlan() {
  const uid = S.userId; if (!uid) return null;
  try {
    const { data, error } = await sb.from('subscriptions').select('user_id,status,current_period_end,cancel_at_period_end').eq('user_id', uid).maybeSingle();
    if (error) throw error;
    const plan = planFromRow(data);
    try { localStorage.setItem(PLAN_KEY, JSON.stringify({ uid, row: data || null })); } catch (e) {}
    return plan;
  } catch (e) {
    // Offline: go by what was true last time on this device
    try { const c = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null'); if (c && c.uid === uid) return planFromRow(c.row); } catch (e2) {}
    return _plansPreview ? { plus: false } : null;
  }
}

async function loadPlan() {
  if (!plansOn() || !S.userId) return;
  _plan = await fetchPlan();
  renderAdTab();
  refreshPlanCard();
  welcomeToPlus();
}

// ── Ad tab ───────────────────────────────────────────────────────────────────
// A small tab on the edge of the screen that people open and close. Closing it
// lasts for the rest of the day.
function adClosedToday() { try { return localStorage.getItem(AD_CLOSED_KEY) === dateKey(new Date()); } catch (e) { return false; } }
function setAdClosed(closed) {
  try { if (closed) localStorage.setItem(AD_CLOSED_KEY, dateKey(new Date())); else localStorage.removeItem(AD_CLOSED_KEY); } catch (e) {}
}
function renderAdTab() {
  const old = document.getElementById('ad-tab');
  if (!plansOn() || !_plan || isPlus() || !S.userId) { if (old) old.remove(); return; }
  if (old) return;
  const ad = HOUSE_ADS[new Date().getDate() % HOUSE_ADS.length];
  const el = document.createElement('aside');
  el.id = 'ad-tab';
  el.setAttribute('aria-label', 'Advertisement');
  el.innerHTML = `<button type="button" class="ad-handle" id="ad-handle" aria-controls="ad-panel">Ad</button>
    <div class="ad-panel" id="ad-panel">
      <div class="ad-top"><span class="ad-label">Ad</span><button type="button" class="ad-close" id="ad-close" aria-label="Close ad">&#10005;</button></div>
      <div class="ad-slot" id="ad-slot"><div class="ad-title">${esc(ad.title)}</div><p>${esc(ad.text)}</p><button type="button" class="btn primary sm" id="ad-cta">${esc(ad.cta)}</button></div>
      <button type="button" class="ad-remove" id="ad-remove">Remove ads</button>
    </div>`;
  document.getElementById('app-screen').appendChild(el);
  const show = open => { el.classList.toggle('open', open); el.querySelector('#ad-handle').setAttribute('aria-expanded', String(open)); };
  el.querySelector('#ad-handle').onclick = () => { setAdClosed(false); show(true); el.querySelector('#ad-close').focus(); };
  el.querySelector('#ad-close').onclick = () => { setAdClosed(true); show(false); el.querySelector('#ad-handle').focus(); };
  el.querySelector('#ad-cta').onclick = ad.act;
  el.querySelector('#ad-remove').onclick = openPlusWindow;
  // On phones an open ad would cover the task list, so it starts closed there
  show(!adClosedToday() && !window.matchMedia('(max-width:767px)').matches);
}

// ── Plus window ──────────────────────────────────────────────────────────────
function openPlusWindow() {
  closePlusWindow();
  const el = document.createElement('div');
  el.className = 'modal-backdrop open'; el.id = 'plus-modal';
  el.innerHTML = `<div class="modal plus-modal" role="dialog" aria-modal="true" aria-labelledby="plus-h">
    <div class="plus-head"><h3 id="plus-h">Progrex Plus</h3><button type="button" class="ad-close" id="plus-close" aria-label="Close">&#10005;</button></div>
    <p class="plus-price"><b>${PLUS_PRICE}</b> a month</p>
    <ul class="plus-list">${PLUS_FEATURES.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
    <p class="plus-note">Every planner feature stays free either way. Renews each month until you cancel, which you can do any time in Settings. You pay on Stripe’s secure page. See the <a href="terms.html" target="_blank" rel="noopener">terms</a>.</p>
    <div class="plus-err" id="plus-err" role="alert"></div>
    <button type="button" class="btn primary" id="plus-go">Continue to payment</button>
  </div>`;
  document.body.appendChild(el);
  el.onclick = e => { if (e.target === el) closePlusWindow(); };
  el.querySelector('#plus-close').onclick = closePlusWindow;
  el.querySelector('#plus-go').onclick = e => goToBilling('checkout', e.currentTarget, el.querySelector('#plus-err'));
  el.querySelector('#plus-go').focus();
}
function closePlusWindow() { document.getElementById('plus-modal')?.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('plus-modal')) closePlusWindow(); });

const BILLING_ERRORS = {
  not_open: 'Progrex Plus isn’t open yet. Please check back soon.',
  signed_out: 'Please sign in again, then try once more.',
  already_plus: 'You already have Progrex Plus. Refresh the page if you still see ads.',
  no_subscription: 'There’s no subscription on this account.',
};
async function goToBilling(kind, btn, errEl) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'One moment…'; if (errEl) errEl.textContent = '';
  let msg = 'That didn’t work. Check your connection and try again.';
  try {
    const session = await getSession();
    const r = await fetch('/api/billing/' + kind, { method: 'POST', headers: { Authorization: 'Bearer ' + (session ? session.access_token : '') } });
    const body = await r.json().catch(() => ({}));
    // Only ever follow a link to Stripe
    if (r.ok && /^https:\/\/([a-z0-9-]+\.)*stripe\.com\//i.test(body.url || '')) { location.assign(body.url); return; }
    msg = BILLING_ERRORS[body.error] || msg;
  } catch (e) {}
  btn.disabled = false; btn.textContent = label;
  if (errEl) errEl.textContent = msg;
}

// Back from paying: Stripe tells our server a moment later, so check a few times.
let _welcomed = false;
async function welcomeToPlus() {
  if (_welcomed || new URLSearchParams(location.search).get('plus') !== 'welcome') return;
  _welcomed = true;
  history.replaceState(null, '', location.pathname);
  for (let i = 0; i < 10 && !isPlus(); i++) {
    await new Promise(r => setTimeout(r, 2000));
    _plan = await fetchPlan() || _plan;
  }
  renderAdTab(); refreshPlanCard();
  showNotifToast(isPlus()
    ? { title: 'Welcome to Progrex Plus', body: 'The ad tab is gone. Thank you for supporting Progrex.' }
    : { title: 'Finishing up', body: 'If you completed the payment, Plus will turn on in a minute or two. Refresh to check.' });
}

// ── Settings → Your plan ─────────────────────────────────────────────────────
function planCardInner() {
  if (!_plan) return '<h3>Your plan</h3><p>We couldn’t check your plan. Reopen Settings when you’re online.</p>';
  if (!_plan.plus) return `<h3>Your plan: Free</h3><p>You have every planner feature, with a small ad tab. Plus removes the tab for ${PLUS_PRICE} a month.</p><button type="button" class="btn primary sm" id="plan-upgrade">See Plus</button>`;
  const date = _plan.until ? new Date(_plan.until).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  const line = _plan.problem ? 'Your last payment didn’t go through. Update your card to keep Plus.'
    : _plan.ending ? `Your plan is canceled and ends${date ? ' on ' + date : ' soon'}.` : `No ads.${date ? ` Renews on ${date}.` : ''}`;
  return `<h3>Your plan: Plus</h3><p>${line}</p><button type="button" class="btn sm" id="plan-manage">Manage or cancel</button><div class="plus-err" id="plan-err" role="alert"></div>`;
}
function planSettingsHTML() { return plansOn() ? `<div class="settings-section" id="plan-section">${planCardInner()}</div>` : ''; }
function bindPlanCard() {
  const up = document.getElementById('plan-upgrade'), man = document.getElementById('plan-manage');
  if (up) up.onclick = () => { closeSettings(); openPlusWindow(); };
  if (man) man.onclick = () => goToBilling('portal', man, document.getElementById('plan-err'));
}
function refreshPlanCard() { const el = document.getElementById('plan-section'); if (el) { el.innerHTML = planCardInner(); bindPlanCard(); } }

// Home page wording that depends on whether plans are on
(function setPlanCopy() {
  document.querySelectorAll('[data-plans]').forEach(el => { el.hidden = (el.dataset.plans === 'on') !== plansOn(); });
})();
