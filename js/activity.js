// activity.js: tells the server "this account is using Progrex right now",
// every couple of minutes while the page is open and visible. Only a time is
// stored (see supabase/migrations/20261220_activity_and_owner.sql); it powers
// the active-user numbers on the owner dashboard.

const ACTIVITY_EVERY_MS = 2 * 60 * 1000;
let _activityTimer = null, _activityOff = false, _activityLast = 0;

async function touchActivity() {
  if (_activityOff || !S.userId || !navigator.onLine || document.visibilityState !== 'visible') return;
  if (Date.now() - _activityLast < 60 * 1000) return;
  _activityLast = Date.now();
  try {
    const { error } = await sb.rpc('touch_activity');
    // Before the database change is run the function doesn't exist: stop asking.
    if (error && /touch_activity|PGRST202|42883|404/.test((error.code || '') + ' ' + (error.message || ''))) _activityOff = true;
  } catch (e) {}
}

function startActivity() {
  if (_activityTimer) return;
  touchActivity();
  _activityTimer = setInterval(touchActivity, ACTIVITY_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touchActivity(); });
}
