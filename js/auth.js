// auth.js — login, signup, magic link, session management

// ── SUPABASE AUTH CALLS ───────────────────────────────────────────────────────
async function signInWithEmail(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

// Where emailed links come back to: this page, without any "#section" (see
// tidyAuthHash in db.js for what goes wrong otherwise).
function emailReturnUrl() { return window.location.origin + window.location.pathname + window.location.search; }

async function signUpWithEmail(email, password) {
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: emailReturnUrl()
    }
  });
  if (error) throw error;
  return data;
}

async function signInWithMagicLink(email) {
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: emailReturnUrl(),
      shouldCreateUser: true
    }
  });
  if (error) throw error;
}

async function signOut() {
  // Try to push unsynced changes first; warn before throwing any away.
  if (getPending().length) await syncPendingWrites();
  const unsynced = getPending().length + failedCount();
  if (unsynced && !confirm(unsynced + ' change' + (unsynced === 1 ? '' : 's') + " haven't reached the cloud yet and will be lost if you sign out now. Sign out anyway?")) return;
  const { error } = await sb.auth.signOut();
  if (error) {
    // The session is still active, so keep all local data.
    alert('Could not sign out: ' + (error.message || 'network error') + '. Please try again.');
    return;
  }
  ['tasks','goals','notes','noteGroups','journal','customCats','pending','failed','rewards','plan'].forEach(k => {
    localStorage.removeItem('progrex_' + k);
  });
  localStorage.removeItem('progrex_state');
  // Reload so no in-memory data from this account carries into the next sign-in
  location.reload();
}

async function getSession() {
  const { data } = await sb.auth.getSession();
  return data?.session || null;
}

// ── AUTH STATE LISTENER ───────────────────────────────────────────────────────
// A password-reset link puts "type=recovery" in the URL. While in recovery the
// reset form stays on screen even though the user technically has a session.
// Resolves once every script on the page has loaded. A saved sign-in can be
// confirmed before app.js and ui.js have arrived, so starting the app waits for it.
const _pageReady = new Promise(done => {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', done, { once: true });
  else done();
});

let _recoveryMode = /type=recovery/.test(window.location.hash);
function isRecoveryMode() { return _recoveryMode; }

function showResetForm() {
  setAuthMode('reset');
  const land = document.getElementById('landing');
  if (land) land.hidden = true;
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app-screen').style.display = 'none';
}

// The callback must not await Supabase calls (supabase-js can deadlock on its
// auth lock), so work is deferred with setTimeout. onUserSignedIn is idempotent,
// so INITIAL_SESSION + SIGNED_IN + TOKEN_REFRESHED only start the app once.
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    _recoveryMode = true;
    setTimeout(() => _pageReady.then(() => { showResetForm(); if (session) return onUserSignedIn(session.user); }), 0);
  } else if (event === 'SIGNED_OUT') {
    setTimeout(showAuthScreen, 0);
  } else if (session && ['SIGNED_IN', 'INITIAL_SESSION', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
    setTimeout(() => _pageReady.then(() => onUserSignedIn(session.user)), 0);
  }
});

// ── AUTH SCREEN HELPERS ───────────────────────────────────────────────────────
// Signed-out visitors see the home page first; its buttons open the sign-in card.
// Password-reset links and pending group invites go straight to the card.
function showLanding() {
  const land = document.getElementById('landing');
  if (!land) return openAuth('login');
  land.hidden = false;
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app-screen').style.display = 'none';
}

function openAuth(mode) {
  const land = document.getElementById('landing');
  if (land) land.hidden = true;
  setAuthMode(mode || 'login');
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app-screen').style.display = 'none';
  window.scrollTo(0, 0);
  const first = document.querySelector('#auth-' + (mode || 'login') + '-form input');
  if (first && window.matchMedia('(hover:hover)').matches) first.focus();
}

function showAuthScreen() {
  let invite = false;
  try { const v = JSON.parse(localStorage.getItem('progrex_join') || 'null'); invite = !!(v && v.code && Date.now() - v.at < 24 * 3600e3); } catch (e) {}
  if (!_recoveryMode && !invite) {
    showLanding();
    document.getElementById('auth-error').textContent = '';
    document.getElementById('auth-success').textContent = '';
    return;
  }
  const land = document.getElementById('landing');
  if (land) land.hidden = true;
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app-screen').style.display = 'none';
  document.getElementById('auth-error').textContent = '';
  document.getElementById('auth-success').textContent = '';
}

function showApp() {
  const land = document.getElementById('landing');
  if (land) land.hidden = true;
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app-screen').style.display = 'block';
}

function authError(msg) {
  const el = document.getElementById('auth-error');
  if (el) el.textContent = msg;
  const succ = document.getElementById('auth-success');
  if (succ) succ.textContent = '';
}

function authSuccess(msg) {
  const el = document.getElementById('auth-success');
  if (el) el.textContent = msg;
  const err = document.getElementById('auth-error');
  if (err) err.textContent = '';
}

function setLoading(btnId, loading, defaultText) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = loading;
  btn.textContent = loading ? 'Please wait...' : defaultText;
}

// ── AUTH MODE SWITCHER ────────────────────────────────────────────────────────
let _authMode = 'login';

function setAuthMode(mode) {
  _authMode = mode;
  const forms = {
    login:  document.getElementById('auth-login-form'),
    signup: document.getElementById('auth-signup-form'),
    magic:  document.getElementById('auth-magic-form'),
    reset:  document.getElementById('auth-reset-form'),
    forgot: document.getElementById('auth-forgot-form'),
  };
  Object.values(forms).forEach(f => { if (f) f.style.display = 'none'; });
  authError('');
  authSuccess('');

  const titles = {
    login:  ['Welcome back',    'Sign in to your Progrex account'],
    signup: ['Create account',  'Start organizing your life with Progrex'],
    magic:  ['Magic link',      'Get a login link sent to your email — no password needed'],
    reset:  ['New password',    'Choose a new password for your account'],
    forgot: ['Reset password',  "Enter your email and we'll send you a link to choose a new password"],
  };
  const [title, subtitle] = titles[mode] || ['Progrex', ''];
  const t = document.getElementById('auth-title');
  const s = document.getElementById('auth-subtitle');
  if (t) t.textContent = title;
  if (s) s.textContent = subtitle;
  if (forms[mode]) forms[mode].style.display = 'block';
}

// ── SETUP AUTH LISTENERS ──────────────────────────────────────────────────────
function setupAuthListeners() {

  // ── HOME PAGE ──
  document.querySelectorAll('#landing [data-auth]').forEach(b => b.addEventListener('click', () => openAuth(b.dataset.auth)));
  document.getElementById('auth-back')?.addEventListener('click', showLanding);
  const support = document.getElementById('lp-support');
  if (support && typeof GOFUNDME === 'string') support.href = GOFUNDME;

  // ── LOGIN ──
  document.getElementById('auth-login-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email')?.value.trim();
    const pass  = document.getElementById('auth-pass')?.value;
    if (!email || !pass) return authError('Please enter your email and password.');
    setLoading('auth-login-btn', true, 'Sign In');
    try {
      await signInWithEmail(email, pass);
      // onAuthStateChange handles the rest
    } catch(e) {
      authError(friendlyError(e.message));
      setLoading('auth-login-btn', false, 'Sign In');
    }
  });

  // Enter key on login form
  ['auth-email', 'auth-pass'].forEach(id => {
    document.getElementById(id)?.addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('auth-login-btn')?.click();
    });
  });

  // ── SIGN UP ──
  document.getElementById('auth-signup-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email-2')?.value.trim();
    const pass  = document.getElementById('auth-pass-2')?.value;
    const conf  = document.getElementById('auth-pass-conf')?.value;
    if (!email) return authError('Please enter your email address.');
    if (!pass)  return authError('Please choose a password.');
    if (pass.length < 6) return authError('Password must be at least 6 characters.');
    if (pass !== conf)   return authError('Passwords do not match — please try again.');
    setLoading('auth-signup-btn', true, 'Create Account');
    try {
      const result = await signUpWithEmail(email, pass);
      // If email confirmation is required, user will be null but session won't start yet
      if (result.user && !result.session) {
        authSuccess('Account created! Check your email for a confirmation link, then come back and sign in.');
        setAuthMode('login');
      } else if (result.session) {
        // Auto-confirmed (email confirmation disabled in Supabase)
        authSuccess('Account created! Signing you in...');
      } else {
        authSuccess('Check your email for a confirmation link to activate your account.');
        setAuthMode('login');
      }
      setLoading('auth-signup-btn', false, 'Create Account');
    } catch(e) {
      authError(friendlyError(e.message));
      setLoading('auth-signup-btn', false, 'Create Account');
    }
  });

  // Enter key on signup form
  ['auth-email-2', 'auth-pass-2', 'auth-pass-conf'].forEach(id => {
    document.getElementById(id)?.addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('auth-signup-btn')?.click();
    });
  });

  // ── MAGIC LINK ──
  document.getElementById('auth-magic-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email-magic')?.value.trim();
    if (!email) return authError('Please enter your email address.');
    if (!email.includes('@')) return authError('Please enter a valid email address.');
    setLoading('auth-magic-btn', true, 'Send Magic Link');
    try {
      await signInWithMagicLink(email);
      authSuccess('Magic link sent! Check your inbox and click the link to sign in. Check spam if you do not see it.');
      setLoading('auth-magic-btn', false, 'Send Magic Link');
    } catch(e) {
      authError(friendlyError(e.message));
      setLoading('auth-magic-btn', false, 'Send Magic Link');
    }
  });

  document.getElementById('auth-email-magic')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('auth-magic-btn')?.click();
  });

  // ── PASSWORD RESET ──
  document.getElementById('auth-reset-btn')?.addEventListener('click', async () => {
    const pass = document.getElementById('auth-new-pass')?.value;
    const conf = document.getElementById('auth-new-pass-conf')?.value;
    if (!pass || pass.length < 6) return authError('Password must be at least 6 characters.');
    if (pass !== conf) return authError('Passwords do not match.');
    setLoading('auth-reset-btn', true, 'Update Password');
    const { error } = await sb.auth.updateUser({ password: pass });
    if (error) {
      authError(friendlyError(error.message));
      setLoading('auth-reset-btn', false, 'Update Password');
    } else {
      _recoveryMode = false;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      authSuccess('Password updated! You are now signed in.');
      setLoading('auth-reset-btn', false, 'Update Password');
      showApp();
    }
  });

  // ── FORGOT PASSWORD ──
  // Supabase emails a link back to this page; opening it fires
  // PASSWORD_RECOVERY, which shows the "New password" form above.
  document.getElementById('auth-forgot-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email-forgot')?.value.trim();
    if (!email || !email.includes('@')) return authError('Please enter the email address you signed up with.');
    setLoading('auth-forgot-btn', true, 'Send Reset Link');
    let error = null;
    try {
      ({ error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname }));
    } catch (e) { error = e; }
    setLoading('auth-forgot-btn', false, 'Send Reset Link');
    if (error) return authError(friendlyError(error.message));
    // Same message whether or not the account exists, so emails can't be probed.
    authSuccess('If an account exists for that email, a reset link is on its way. Check your inbox (and spam).');
  });
  document.getElementById('auth-email-forgot')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('auth-forgot-btn')?.click();
  });

  // ── MODE SWITCHERS ──
  document.getElementById('go-forgot')?.addEventListener('click', () => {
    const typed = document.getElementById('auth-email')?.value.trim();
    setAuthMode('forgot');
    const f = document.getElementById('auth-email-forgot');
    if (f && typed) f.value = typed;
  });
  document.getElementById('go-login-3')?.addEventListener('click', () => setAuthMode('login'));
  document.getElementById('go-signup')?.addEventListener('click',  () => setAuthMode('signup'));
  document.getElementById('go-login')?.addEventListener('click',   () => setAuthMode('login'));
  document.getElementById('go-magic')?.addEventListener('click',   () => setAuthMode('magic'));
  document.getElementById('go-login-2')?.addEventListener('click', () => setAuthMode('login'));
  document.getElementById('go-magic-2')?.addEventListener('click', () => setAuthMode('magic'));
}

// ── FRIENDLY ERROR MESSAGES ───────────────────────────────────────────────────
function friendlyError(msg) {
  if (!msg) return 'Something went wrong. Please try again.';
  if (msg.includes('Invalid login credentials'))  return 'Wrong email or password. Please try again.';
  if (msg.includes('Email not confirmed'))         return 'Please check your email and click the confirmation link first.';
  if (msg.includes('User already registered'))     return 'An account with this email already exists. Try signing in instead.';
  if (msg.includes('Password should be'))          return 'Password must be at least 6 characters.';
  if (msg.includes('Unable to validate'))          return 'Invalid email address. Please check and try again.';
  if (msg.includes('Email rate limit'))            return 'Too many attempts. Please wait a few minutes and try again.';
  if (msg.includes('over_email_send_rate_limit'))  return 'Too many emails sent. Please wait a minute and try again.';
  if (msg.includes('network'))                     return 'Network error — check your internet connection.';
  return msg;
}
