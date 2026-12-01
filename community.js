(function () {
  'use strict';
  const cfg = window.MW_SUPABASE_CONFIG;
  if (!cfg || !window.supabase) return;
  const db = window.supabase.createClient(cfg.url, cfg.publishableKey);
  const root = document.getElementById('mwCommunityFeed');
  if (!root) return;
  let currentUser = null;
  let profiles = {};
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const say = (message, error) => {
    const node = root.querySelector('#mwCommunityMessage');
    if (node) { node.textContent = message || ''; node.classList.toggle('error', !!error); }
  };
  const timeAgo = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'});
  };
  function addStyles() {
    if (document.getElementById('mwFeedStyles')) return;
    const style = document.createElement('style');
    style.id = 'mwFeedStyles';
    style.textContent = [
      '#mwCommunityFeed{margin-top:20px}',
      '.mw-feed-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}',
      '.mw-feed-head h3{margin:0}',
      '.mw-compose,.mw-post{background:linear-gradient(145deg,#122d49,#0b1d32);border:1px solid var(--line);border-radius:16px;padding:17px;margin-bottom:13px}',
      '.mw-compose textarea,.mw-comment-form input{width:100%;padding:12px;border:1px solid var(--line);border-radius:11px;background:#07182b;color:var(--text);font:inherit;resize:vertical}',
      '.mw-compose textarea{min-height:92px;margin:10px 0}',
      '.mw-feed-actions{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}',
      '.mw-feed-message{min-height:18px;color:var(--green);font-size:12px;margin:8px 0}',
      '.mw-feed-message.error{color:#ff9b9b}',
      '.mw-post-top{display:flex;align-items:center;gap:10px;margin-bottom:12px}',
      '.mw-post-avatar{width:38px;height:38px;flex:0 0 38px;border-radius:50%;object-fit:cover;background:#29445f;display:grid;place-items:center;color:var(--gold2);font-weight:800}',
      '.mw-post-author{min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.mw-post-author strong{font-size:13px}.mw-post-author small{font-size:10px;color:var(--muted)}',
      '.mw-post-content{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;font-size:13px;margin:10px 0 14px}',
      '.mw-post-actions{display:flex;gap:8px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:11px}',
      '.mw-post-actions button,.mw-comment button{border:1px solid var(--line);background:#173653;color:var(--text);border-radius:9px;padding:7px 11px;font-size:11px;cursor:pointer}',
      '.mw-post-actions button:disabled,.mw-comment-form button:disabled{opacity:.55;cursor:wait}',
      '.mw-comments{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}',
      '.mw-comment{padding:9px 0;border-bottom:1px solid rgba(196,215,238,.07)}.mw-comment:last-child{border-bottom:0}',
      '.mw-comment strong{font-size:11px}.mw-comment small{color:var(--muted);font-size:10px;margin-left:7px}',
      '.mw-comment p{font-size:12px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0}',
      '.mw-comment-form{display:flex;gap:8px;margin-top:10px}.mw-comment-form input{min-width:0;flex:1}',
      '.mw-empty{padding:22px;text-align:center;color:var(--muted);font-size:12px;border:1px dashed var(--line);border-radius:13px}',
      '@media(max-width:600px){.mw-compose,.mw-post{padding:13px}.mw-comment-form{flex-direction:column}}'
    ].join('');
    document.head.appendChild(style);
  }
  function avatar(profile) {
    return profile && profile.avatar_url
      ? '<img class="mw-post-avatar" src="' + esc(profile.avatar_url) + '" alt="">'
      : '<span class="mw-post-avatar">♛</span>';
  }
  async function loadProfiles(ids) {
    const missing = [...new Set(ids)].filter(id => id && !profiles[id]);
    if (!missing.length) return;
    const result = await db.from('profiles').select('id,display_name,username,avatar_url').in('id', missing);
    (result.data || []).forEach(p => { profiles[p.id] = p; });
  }
  function composer() {
    return '<div class="mw-compose"><strong>' + (currentUser ? 'Share with Madridistas' : 'Join the conversation') + '</strong>' +
      (currentUser
        ? '<form id="mwPostForm"><textarea name="content" maxlength="2000" required placeholder="Write something about Real Madrid…"></textarea><div class="mw-feed-actions"><small class="empty">Maximum 2,000 characters</small><button class="primary" type="submit">Publish post</button></div></form>'
        : '<p class="empty">Sign in to publish posts, comment and react.</p><button class="primary" type="button" id="mwJoinCommunity">Sign in / Create account</button>') +
      '</div>';
  }
  async function loadFeed() {
    root.innerHTML = '<div class="mw-feed-head"><h3>Madridistas Community Feed</h3><span class="pill">Posts &amp; discussions</span></div>' +
      composer() + '<div class="mw-feed-message" id="mwCommunityMessage" role="status"></div><div id="mwPostsList"><div class="mw-empty">Loading community posts…</div></div>';
    const join = root.querySelector('#mwJoinCommunity');
    if (join) join.onclick = () => document.getElementById('loginBtn')?.click();
    const list = root.querySelector('#mwPostsList');
    try {
      const result = await db.from('community_posts').select('id,user_id,content,created_at').order('created_at',{ascending:false}).limit(40);
      if (result.error) {
        list.innerHTML = '<div class="mw-empty">Could not load posts: ' + esc(result.error.message) + '</div>';
        return;
      }
      const posts = result.data || [];
      const ids = posts.map(p => p.id);
      let comments = [], reactions = [];
      if (ids.length) {
        const pair = await Promise.all([
          db.from('community_comments').select('id,post_id,user_id,content,created_at').in('post_id',ids).order('created_at',{ascending:true}),
          db.from('community_reactions').select('id,post_id,user_id').in('post_id',ids)
        ]);
        if (!pair[0].error) comments = pair[0].data || [];
        if (!pair[1].error) reactions = pair[1].data || [];
      }
      await loadProfiles(posts.map(p => p.user_id).concat(comments.map(c => c.user_id)));
      if (!posts.length) {
        list.innerHTML = '<div class="mw-empty">No posts yet. Be the first to start a conversation!</div>';
      } else {
        list.innerHTML = '';
        posts.forEach(post => {
          const profile = profiles[post.user_id] || {};
          const cs = comments.filter(c => c.post_id === post.id);
          const rs = reactions.filter(r => r.post_id === post.id);
          const liked = rs.some(r => r.user_id === (currentUser && currentUser.id));
          const commentHtml = cs.map(c => {
            const p = profiles[c.user_id] || {};
            return '<div class="mw-comment"><strong>' + esc(p.display_name || 'Madridista') + '</strong><small>' + esc(timeAgo(c.created_at)) + '</small><p>' + esc(c.content) + '</p>' + (currentUser && currentUser.id === c.user_id ? '<div class="mw-comment-actions"><button type="button" data-comment-action="edit" data-comment-id="' + c.id + '" data-post-id="' + post.id + '">Edit</button><button type="button" data-comment-action="delete" data-comment-id="' + c.id + '" data-post-id="' + post.id + '">Delete</button></div>' : '') + '</div>';
          }).join('');
          const card = document.createElement('article');
          card.className = 'mw-post';
          card.innerHTML = '<div class="mw-post-top">' + avatar(profile) + '<div class="mw-post-author"><strong>' +
            esc(profile.display_name || 'Madridista') + '</strong><small>' +
            esc(profile.username ? '@' + profile.username : 'Madridista') + ' · ' + esc(timeAgo(post.created_at)) +
            '</small></div></div><div class="mw-post-content">' + esc(post.content) + '</div>' +
            '<div class="mw-post-actions"><button type="button" data-action="like" data-id="' + post.id + '"' + (!currentUser?' disabled':'') + '>' +
            (liked?'♥':'♡') + ' ' + rs.length + ' Like</button><button type="button" data-action="comments" data-id="' + post.id + '">Comments (' + cs.length + ')</button>' +
            (currentUser && currentUser.id !== post.user_id ? '<button type="button" data-action="report" data-id="' + post.id + '">Report</button>' : '') +
            (currentUser && currentUser.id === post.user_id ? '<button type="button" data-action="edit-post" data-id="' + post.id + '">Edit</button><button type="button" data-action="delete-post" data-id="' + post.id + '">Delete</button>' : '') +
            '</div><div class="mw-comments" id="mwComments' + post.id + '" hidden><div>' +
            (commentHtml || '<p class="empty">No comments yet.</p>') + '</div>' +
            (currentUser ? '<form class="mw-comment-form" data-post="' + post.id + '"><input name="content" maxlength="1000" required placeholder="Write a comment…"><button class="primary" type="submit">Send</button></form>' : '<p class="empty">Sign in to comment.</p>') +
            '</div>';
          list.appendChild(card);
        });
      }
      const form = root.querySelector('#mwPostForm');
      if (form) form.onsubmit = createPost;
      list.addEventListener('click', handleAction);
      list.addEventListener('submit', handleComment);
    } catch (error) {
      list.innerHTML = '<div class="mw-empty">Feed error: ' + esc(error.message || 'Please refresh the page.') + '</div>';
    }
  }
  async function createPost(event) {
    event.preventDefault();
    if (!currentUser) return;
    const form = event.currentTarget;
    const content = String(new FormData(form).get('content') || '').trim();
    if (!content) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const result = await db.from('community_posts').insert({user_id:currentUser.id,content});
    if (result.error) { say('Could not publish your post. ' + result.error.message,true); button.disabled = false; return; }
    await loadFeed();
    say('Your post has been published.');
  }
  async function handleAction(event) {
    const button = event.target.closest('button[data-action],button[data-comment-action]');
    if (!button) return;
    if (button.dataset.commentAction) {
      if (!currentUser) return;
      const commentId = Number(button.dataset.commentId);
      const postId = Number(button.dataset.postId);
      const action = button.dataset.commentAction;
      button.disabled = true;
      let result;
      if (action === 'edit') {
        const existing = await db.from('community_comments').select('content').eq('id',commentId).eq('user_id',currentUser.id).maybeSingle();
        if (existing.error) result = existing;
        else if (!existing.data) { say('Comment not found or you do not have permission to edit it.',true); button.disabled = false; return; }
        else {
          const revised = prompt('Edit your comment (maximum 1,000 characters):',existing.data.content);
          if (revised === null) { button.disabled = false; return; }
          const clean = revised.trim();
          if (!clean || clean.length > 1000) { say('Your comment must contain 1–1,000 characters.',true); button.disabled = false; return; }
          result = await db.from('community_comments').update({content:clean}).eq('id',commentId).eq('user_id',currentUser.id);
        }
      } else {
        if (!confirm('Delete this comment? This cannot be undone.')) { button.disabled = false; return; }
        result = await db.from('community_comments').delete().eq('id',commentId).eq('user_id',currentUser.id);
      }
      if (result && result.error) say(result.error.message || 'Comment action failed.',true);
      else {
        await loadFeed();
        const panel = root.querySelector('#mwComments' + postId);
        if (panel) panel.hidden = false;
        say(action === 'edit' ? 'Comment updated.' : 'Comment deleted.');
      }
      return;
    }
    const id = Number(button.dataset.id), action = button.dataset.action;
    if (action === 'comments') {
      const panel = root.querySelector('#mwComments' + id);
      if (panel) panel.hidden = !panel.hidden;
      return;
    }
    if (!currentUser) { document.getElementById('loginBtn')?.click(); return; }
    button.disabled = true;
    let error = null;
    if (action === 'like') {
      const found = await db.from('community_reactions').select('id').eq('post_id',id).eq('user_id',currentUser.id).maybeSingle();
      error = found.error;
      if (!error && found.data) error = (await db.from('community_reactions').delete().eq('id',found.data.id)).error;
      else if (!error) error = (await db.from('community_reactions').insert({post_id:id,user_id:currentUser.id,reaction:'like'})).error;
    } else if (action === 'edit-post') {
      const existing = await db.from('community_posts').select('content').eq('id',id).eq('user_id',currentUser.id).maybeSingle();
      error = existing.error;
      if (!error && existing.data) {
        const revised = prompt('Edit your post (maximum 2,000 characters):', existing.data.content);
        if (revised === null) { button.disabled = false; return; }
        const clean = revised.trim();
        if (!clean || clean.length > 2000) {
          say('Your post must contain 1–2,000 characters.',true);
          button.disabled = false;
          return;
        }
        error = (await db.from('community_posts').update({content:clean}).eq('id',id).eq('user_id',currentUser.id)).error;
      } else if (!error) {
        error = new Error('Post not found or you do not have permission to edit it.');
      }
    } else if (action === 'delete-post') {
      if (!confirm('Delete this post? This cannot be undone.')) { button.disabled = false; return; }
      error = (await db.from('community_posts').delete().eq('id',id).eq('user_id',currentUser.id)).error;
    } else if (action === 'report') {
      const reason = prompt('Briefly explain why this post should be reviewed (3–500 characters):');
      if (!reason) { button.disabled = false; return; }
      const clean = reason.trim();
      if (clean.length < 3 || clean.length > 500) { say('Report reason must be 3–500 characters.',true); button.disabled = false; return; }
      error = (await db.from('community_reports').insert({post_id:id,reporter_id:currentUser.id,reason:clean})).error;
    }
    if (error) say(error.message || 'Action failed. Please try again.',true);
    else { await loadFeed(); if (action === 'report') say('Thank you. Your report was submitted.'); }
  }
  async function handleComment(event) {
    const form = event.target.closest('.mw-comment-form');
    if (!form) return;
    event.preventDefault();
    if (!currentUser) return;
    const postId = form.dataset.post;
    const content = String(new FormData(form).get('content') || '').trim();
    if (!content) return;
    const button = form.querySelector('button');
    button.disabled = true;
    const result = await db.from('community_comments').insert({post_id:Number(postId),user_id:currentUser.id,content});
    if (result.error) { say('Could not add comment. ' + result.error.message,true); button.disabled = false; return; }
    await loadFeed();
    const panel = root.querySelector('#mwComments' + postId);
    if (panel) panel.hidden = false;
    say('Comment added.');
  }
  async function start() {
    addStyles();
    const session = await db.auth.getSession();
    currentUser = session.data.session ? session.data.session.user : null;
    await loadFeed();
    db.auth.onAuthStateChange((_event, value) => {
      currentUser = value ? value.user : null;
      loadFeed();
    });
  }
  start();
})();