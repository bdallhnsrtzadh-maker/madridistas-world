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
  let currentProfile = null;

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
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c =>
      ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  }
  function toast(text) {
    const t = $('toast');
    if (!t) return;
    t.textContent = text;
    t.style.display = 'block';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.style.display = 'none'; }, 3000);
  }
  function ensureProfileStyles() {
    if ($('mwProfileStyles')) return;
    const style = document.createElement('style');
    style.id = 'mwProfileStyles';
    style.textContent = `
      .mw-profile-btn{margin-top:10px;width:100%}
      .mw-profile-modal{display:none;position:fixed;inset:0;z-index:80;background:#020914e8;align-items:center;justify-content:center;padding:16px}
      .mw-profile-modal.open{display:flex}
      .mw-profile-panel{width:min(720px,100%);max-height:92vh;overflow:auto;background:#0d2038;border:1px solid rgba(196,215,238,.18);border-radius:20px;padding:22px;box-shadow:0 18px 55px #0008}
      .mw-profile-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
      .mw-profile-head h2{margin:0;font-size:22px}
      .mw-profile-close{border:0;background:transparent;color:#9eb0c5;font-size:28px}
      .mw-profile-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      .mw-profile-grid label{display:block;color:#9eb0c5;font-size:12px}
      .mw-profile-grid input,.mw-profile-grid select,.mw-profile-grid textarea{display:block;width:100%;margin-top:6px;padding:11px;border-radius:10px;border:1px solid rgba(196,215,238,.16);background:#07182b;color:#f4f7fb}
      .mw-profile-grid textarea{min-height:86px;resize:vertical}
      .mw-profile-wide{grid-column:1/-1}
      .mw-avatar-row{display:flex;align-items:center;gap:14px;margin:12px 0 18px}
      .mw-avatar{width:76px;height:76px;border-radius:50%;object-fit:cover;background:#183657;border:2px solid #d9b66d;display:grid;place-items:center;font-size:28px;color:#f0d99e;overflow:hidden}
      .mw-profile-note{color:#9eb0c5;font-size:11px;margin:8px 0}
      .mw-profile-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:18px;flex-wrap:wrap}
      .mw-directory{margin-top:18px}
      .mw-directory-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px}
      .mw-member{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid rgba(196,215,238,.12);background:#07182b;border-radius:12px;min-width:0}
      .mw-member img,.mw-member .mw-member-placeholder{width:38px;height:38px;border-radius:50%;object-fit:cover;background:#183657;display:grid;place-items:center;flex:0 0 38px}
      .mw-member strong{display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .mw-member small{display:block;color:#9eb0c5;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .mw-profile-message{font-size:12px;color:#f0d99e;min-height:18px;margin-top:10px}
      @media(max-width:620px){.mw-profile-grid{grid-template-columns:1fr}.mw-profile-wide{grid-column:auto}.mw-directory-grid{grid-template-columns:1fr 1fr}.mw-profile-panel{padding:16px}}
    `;
    document.head.appendChild(style);
  }
  function ensureProfileModal() {
    if ($('mwProfileModal')) return;
    ensureProfileStyles();
    const wrap = document.createElement('div');
    wrap.className = 'mw-profile-modal';
    wrap.id = 'mwProfileModal';
    wrap.innerHTML = `
      <div class="mw-profile-panel" role="dialog" aria-modal="true" aria-labelledby="mwProfileTitle">
        <div class="mw-profile-head"><div><div class="eyebrow">MADRIDISTAS WORLD</div><h2 id="mwProfileTitle">Your supporter profile</h2></div><button class="mw-profile-close" type="button" id="mwProfileClose" aria-label="Close">×</button></div>
        <div class="mw-avatar-row"><div class="mw-avatar" id="mwAvatarPreview">♛</div><div><strong id="mwProfileName">Madridista</strong><div class="mw-profile-note" id="mwJoined">Member</div></div></div>
        <form id="mwProfileForm">
          <div class="mw-profile-grid">
            <label>Display name<input name="display_name" maxlength="40" required></label>
            <label>Username<input name="username" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" required placeholder="3–20 letters, numbers or _"></label>
            <label>Country<input name="country" maxlength="60" placeholder="e.g. Iran"></label>
            <label>Favourite Real Madrid player<input name="favorite_player" maxlength="60" placeholder="e.g. Jude Bellingham"></label>
            <label>Preferred language<select name="language"><option value="en">English</option><option value="fa">فارسی</option><option value="de">Deutsch</option><option value="ja">日本語</option></select></label>
            <label>Profile picture<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <label class="mw-profile-wide">Bio<textarea name="bio" maxlength="250" placeholder="Tell other Madridistas a little about yourself (max 250 characters)"></textarea></label>
          </div>
          <div class="mw-profile-note">Your username must be unique. Your public profile details can be seen by other visitors. Do not add private contact information.</div>
          <div class="mw-profile-message" id="mwProfileMessage" role="status" aria-live="polite"></div>
          <div class="mw-profile-actions"><button type="button" class="ghost" id="mwProfileCancel">Close</button><button type="submit" class="primary" id="mwProfileSave">Save profile</button></div>
        </form>
      </div>`;
    document.body.appendChild(wrap);
    $('mwProfileClose').onclick = closeProfile;
    $('mwProfileCancel').onclick = closeProfile;
    wrap.addEventListener('click', e => { if (e.target === wrap) closeProfile(); });
    $('mwProfileForm').elements.avatar.addEventListener('change', previewAvatar);
    $('mwProfileForm').addEventListener('submit', saveProfile);
  }
  function closeProfile() {
    const el = $('mwProfileModal');
    if (el) el.classList.remove('open');
  }
  function profileMessage(text, error) {
    const el = $('mwProfileMessage');
    if (el) {
      el.textContent = text || '';
      el.style.color = error ? '#ff9b9b' : '#65d6ae';
    }
  }
  function previewAvatar() {
    const file = $('mwProfileForm').elements.avatar.files[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      profileMessage('Choose an image smaller than 3 MB.', true);
      $('mwProfileForm').elements.avatar.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      $('mwAvatarPreview').innerHTML = '';
      const img = document.createElement('img');
      img.src = reader.result;
      img.alt = 'Avatar preview';
      img.className = 'mw-avatar';
      $('mwAvatarPreview').replaceWith(img);
      img.id = 'mwAvatarPreview';
    };
    reader.readAsDataURL(file);
  }
  function setAvatar(url) {
    const old = $('mwAvatarPreview');
    if (!old) return;
    if (url) {
      const img = document.createElement('img');
      img.id = 'mwAvatarPreview';
      img.className = 'mw-avatar';
      img.alt = 'Profile picture';
      img.src = url;
      old.replaceWith(img);
    } else {
      old.textContent = '♛';
    }
  }
  async function loadProfile(user) {
    const { data, error } = await client.from('profiles')
      .select('id,display_name,avatar_url,created_at,username,country,favorite_player,bio,language')
      .eq('id', user.id).maybeSingle();
    if (error) {
      console.warn('Profile load:', error.message);
      return null;
    }
    currentProfile = data;
    return data;
  }
  async function openProfile() {
    if (!currentSession || !currentSession.user) {
      setMode('login'); show(); return;
    }
    ensureProfileModal();
    profileMessage('Loading your profile…');
    $('mwProfileModal').classList.add('open');
    const user = currentSession.user;
    const profile = await loadProfile(user);
    if (!profile) {
      profileMessage('Could not load your profile. Check the profiles table permissions.', true);
      return;
    }
    const f = $('mwProfileForm');
    f.elements.display_name.value = profile.display_name || user.user_metadata?.display_name || '';
    f.elements.username.value = profile.username || '';
    f.elements.country.value = profile.country || '';
    f.elements.favorite_player.value = profile.favorite_player || '';
    f.elements.bio.value = profile.bio || '';
    f.elements.language.value = profile.language || 'en';
    f.elements.avatar.value = '';
    $('mwProfileName').textContent = profile.display_name || 'Madridista';
    const joined = profile.created_at ? new Date(profile.created_at).toLocaleDateString() : 'Member';
    $('mwJoined').textContent = 'Member since ' + joined;
    setAvatar(profile.avatar_url);
    profileMessage('');
  }
  async function saveProfile(event) {
    event.preventDefault();
    if (!currentSession || !currentSession.user) return;
    const user = currentSession.user;
    const f = $('mwProfileForm');
    const saveBtn = $('mwProfileSave');
    const fd = new FormData(f);
    const username = String(fd.get('username') || '').trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      profileMessage('Username must be 3–20 characters: letters, numbers and underscores only.', true);
      return;
    }
    const displayName = String(fd.get('display_name') || '').trim();
    if (!displayName) {
      profileMessage('Please enter a display name.', true);
      return;
    }
    saveBtn.disabled = true;
    profileMessage('Saving…');
    try {
      let avatarUrl = currentProfile && currentProfile.avatar_url ? currentProfile.avatar_url : null;
      const file = f.elements.avatar.files[0];
      if (file) {
        if (file.size > 3 * 1024 * 1024) throw new Error('Choose an image smaller than 3 MB.');
        if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Use a JPG, PNG or WebP image.');
        const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
        const path = user.id + '/' + Date.now() + '.' + ext;
        const { error: uploadError } = await client.storage.from('avatars').upload(path, file, { upsert: false, contentType: file.type });
        if (uploadError) throw uploadError;
        const { data: publicData } = client.storage.from('avatars').getPublicUrl(path);
        avatarUrl = publicData.publicUrl;
      }
      const payload = {
        display_name: displayName,
        username,
        country: String(fd.get('country') || '').trim() || null,
        favorite_player: String(fd.get('favorite_player') || '').trim() || null,
        bio: String(fd.get('bio') || '').trim() || null,
        language: String(fd.get('language') || 'en'),
        avatar_url: avatarUrl,
        updated_at: new Date().toISOString()
      };
      const { data, error } = await client.from('profiles').update(payload).eq('id', user.id)
        .select('id,display_name,avatar_url,created_at,username,country,favorite_player,bio,language').single();
      if (error) {
        if (error.code === '23505') throw new Error('That username is already taken. Choose another one.');
        if (error.code === '42501') throw new Error('Database permission denied. Run the profile RLS SQL file included with this ZIP.');
        throw error;
      }
      currentProfile = data;
      $('mwProfileName').textContent = data.display_name;
      setAvatar(data.avatar_url);
      profileMessage('Profile saved successfully.');
      toast('Profile updated.');
      await loadDirectory();
    } catch (error) {
      profileMessage(error.message || 'Could not save your profile.', true);
    } finally {
      saveBtn.disabled = false;
    }
  }
  function ensureDirectory() {
    const community = document.querySelector('#community') || document.querySelector('[data-i="communitySpace"]')?.closest('section');
    if (!community || $('mwDirectory')) return;
    const card = community.querySelector('.grid-2 .card');
    if (!card) return;
    const box = document.createElement('div');
    box.className = 'mw-directory';
    box.id = 'mwDirectory';
    box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><strong>Madridistas directory</strong><span class="pill" id="mwMemberCount">Members: —</span></div><div class="mw-directory-grid" id="mwMemberGrid"><span class="empty">Loading community…</span></div>`;
    card.appendChild(box);
  }
  async function loadDirectory() {
    ensureDirectory();
    if (!$('mwDirectory')) return;
    const countResult = await client.from('profiles').select('id', { count: 'exact', head: true });
    if (countResult.error) {
      $('mwMemberCount').textContent = 'Members unavailable';
      $('mwMemberGrid').innerHTML = '<span class="empty">Public profile access is not enabled yet. Run the included SQL setup.</span>';
      return;
    }
    $('mwMemberCount').textContent = 'Members: ' + (countResult.count || 0);
    const { data, error } = await client.from('profiles')
      .select('id,display_name,avatar_url,username,country,favorite_player,created_at')
      .order('created_at', { ascending: false }).limit(9);
    if (error) {
      $('mwMemberGrid').innerHTML = '<span class="empty">Could not load member profiles.</span>';
      return;
    }
    $('mwMemberGrid').innerHTML = '';
    (data || []).forEach(p => {
      const item = document.createElement('div');
      item.className = 'mw-member';
      if (p.avatar_url) {
        const img = document.createElement('img');
        img.src = p.avatar_url; img.alt = '';
        item.appendChild(img);
      } else {
        const avatar = document.createElement('span');
        avatar.className = 'mw-member-placeholder'; avatar.textContent = '♛';
        item.appendChild(avatar);
      }
      const info = document.createElement('span');
      info.style.minWidth = '0';
      info.innerHTML = `<strong>${esc(p.display_name || 'Madridista')}</strong><small>${esc(p.username ? '@' + p.username : (p.country || 'Madridista'))}</small>`;
      item.appendChild(info);
      $('mwMemberGrid').appendChild(item);
    });
    if (!data || !data.length) $('mwMemberGrid').innerHTML = '<span class="empty">Be the first Madridista to complete a profile.</span>';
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
      $('authUser').innerHTML = '<strong>Signed in</strong><br><span></span><br><button type="button" class="ghost mw-profile-btn" id="openProfileBtn">Edit profile</button><button type="button" class="ghost mw-profile-btn" id="signOutBtn">Sign out</button>';
      $('authUser').querySelector('span').textContent = user.email || '';
      $('openProfileBtn').onclick = openProfile;
      $('signOutBtn').onclick = async () => {
        const { error } = await client.auth.signOut();
        if (error) say(error.message, 'error');
        else { $('authUser').hidden = true; status.hidden = true; $('loginBtn').textContent = 'Sign in'; say('You have signed out.', 'success'); }
      };
      loadProfile(user).then(() => loadDirectory());
    } else {
      status.hidden = true;
      $('loginBtn').textContent = 'Sign in';
      $('authUser').hidden = true;
      currentProfile = null;
      loadDirectory();
    }
  }

  if (!cfg || !cfg.url || !cfg.publishableKey || !window.supabase) {
    console.error('Supabase configuration or client library is missing.');
    return;
  }
  client = window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  $('loginBtn').onclick = () => { if (currentSession) openProfile(); else { setMode('login'); show(); } };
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
