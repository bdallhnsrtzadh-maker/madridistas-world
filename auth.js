(function () {
  'use strict';
  const cfg = window.MW_SUPABASE_CONFIG;
  const $ = (id) => document.getElementById(id);
  const modal = $('modal');
  const form = $('authForm');
  const message = $('authMessage');
  const submit = $('authSubmit');
  const tabs = { login: $('tabLogin'), signup: $('tabSignup'), reset: $('tabReset') };
  let mode = 'login';
  let client = null;
  let currentSession = null;

  function say(text, type) {
    message.textContent = text || '';
    message.className = 'auth-message' + (type ? ' ' + type : '');
  }
  function show() {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    say('');
  }
  function hide() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    say('');
  }
  function setMode(next) {
    mode = next;
    Object.entries(tabs).forEach(([key, button]) => button.classList.toggle('active', key === next));
    $('nameField').hidden = next !== 'signup';
    $('passwordField').hidden = next === 'reset';
    $('authPassword').required = next !== 'reset';
    $('authPassword').autocomplete = next === 'signup' ? 'new-password' : 'current-password';
    $('modalTitle').textContent = next === 'login' ? 'Welcome back, Madridista' :
      next === 'signup' ? 'Join Madridistas World' : 'Reset your password';
    $('modalText').textContent = next === 'login' ? 'Sign in with your email and password.' :
      next === 'signup' ? 'Create your supporter account. You may need to confirm your email.' :
      'We will email you a secure password-reset link.';
    submit.textContent = next === 'login' ? 'Sign in' : next === 'signup' ? 'Create account' : 'Send reset link';
    say('');
  }
  function showSignedIn(session) {
    currentSession = session;
    const user = session && session.user;
    const status = $('authStatus');
    if (user) {
      status.hidden = false;
      status.textContent = user.email || 'Signed in';
      $('loginBtn').textContent = 'Account';
      $('authUser').hidden = false;
      $('authUser').innerHTML = '<strong>Signed in</strong><br><span></span><br><button type="button" class="ghost" id="signOutBtn">Sign out</button>';
      $('authUser').querySelector('span').textContent = user.email || '';
      $('signOutBtn').onclick = async () => {
        const { error } = await client.auth.signOut();
        if (error) say(error.message, 'error');
        else { $('authUser').hidden = true; status.hidden = true; $('loginBtn').textContent = 'Sign in'; say('You have signed out.', 'success'); }
      };
    } else {
      status.hidden = true;
      $('loginBtn').textContent = 'Sign in';
      $('authUser').hidden = true;
    }
  }

  if (!cfg || !cfg.url || !cfg.publishableKey || !window.supabase) {
    console.error('Supabase configuration or client library is missing.');
    return;
  }
  client = window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  $('loginBtn').onclick = () => { setMode('login'); show(); };
  $('joinBtn').onclick = () => { setMode('signup'); show(); };
  $('closeModal').onclick = hide;
  modal.addEventListener('click', (event) => { if (event.target === modal) hide(); });
  tabs.login.onclick = () => setMode('login');
  tabs.signup.onclick = () => setMode('signup');
  tabs.reset.onclick = () => setMode('reset');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    say('');
    submit.disabled = true;
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    try {
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        const displayName = $('authName').value.trim();
        const { data, error } = await client.auth.signUp({
          email, password,
          options: { data: { display_name: displayName || email.split('@')[0] } }
        });
        if (error) throw error;
        if (data.session) {
          showSignedIn(data.session);
          say('Account created and signed in.', 'success');
        } else {
          say('Registration received. Check your email and confirm the address before signing in.', 'success');
        }
      } else if (mode === 'login') {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        showSignedIn(data.session);
        say('You are signed in successfully.', 'success');
      } else {
        const redirectTo = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : undefined;
        const { error } = await client.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
        if (error) throw error;
        say('If an account exists for this address, a password-reset email has been sent.', 'success');
      }
    } catch (error) {
      say(error.message || 'Something went wrong. Please try again.', 'error');
    } finally {
      submit.disabled = false;
    }
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) console.warn(error);
    showSignedIn(data.session);
  });
  client.auth.onAuthStateChange((_event, session) => showSignedIn(session));
  setMode('login');
})();
