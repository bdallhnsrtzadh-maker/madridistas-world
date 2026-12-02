(() => {
  const grid = document.getElementById('fullPlayerGrid');
  if (!grid) return;

  const search = document.getElementById('playerSearch');
  const positionFilter = document.getElementById('positionFilter');
  const sortSelect = document.getElementById('sortPlayers');
  const notice = document.querySelector('.squad-notice');
  const empty = document.getElementById('noPlayers');
  const addPreviewButton = document.getElementById('addPlayerBtn');
  if (addPreviewButton) addPreviewButton.hidden = true;

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));

  const positionCode = value => {
    const p = String(value || '').toLowerCase();
    if (p.includes('goal')) return 'GK';
    if (p.includes('def')) return 'DF';
    if (p.includes('mid')) return 'MF';
    if (p.includes('att') || p.includes('forward')) return 'FW';
    return String(value || '—').toUpperCase();
  };

  const supabaseConfig = window.MW_SUPABASE_CONFIG;
  if (!window.supabase || !supabaseConfig?.url || !supabaseConfig?.publishableKey) {
    if (notice) notice.textContent = 'Player database configuration could not be loaded.';
    if (empty) { empty.style.display = 'block'; empty.textContent = 'Unable to connect to the player database.'; }
    return;
  }

  const db = window.supabase.createClient(supabaseConfig.url, supabaseConfig.publishableKey);
  let players = [];
  let seasonStatsAvailable = false;

  // Prefer the full profile name when the squad endpoint only supplies an initial.
  function getDisplayName(player) {
    const first = String(player.firstname || '').trim();
    const last = String(player.lastname || '').trim();
    if (first && last && first.length > 1) return first + ' ' + last;

    const knownNames = {
      'j.bellingham': 'Jude Bellingham',
      'f.valverde': 'Federico Valverde',
      't.courtois': 'Thibaut Courtois',
      'a.guler': 'Arda Güler',
      'e.camavinga': 'Eduardo Camavinga',
      'a.tchouameni': 'Aurélien Tchouaméni',
      'a.carreras': 'Álvaro Carreras',
      'd.huijsen': 'Dean Huijsen',
      'k.mbappe': 'Kylian Mbappé',
      'v.junior': 'Vinícius Júnior',
      'r.asencio': 'Raúl Asencio',
      'b.diaz': 'Brahim Díaz',
      'd.ceballos': 'Dani Ceballos',
      'a.rudiger': 'Antonio Rüdiger',
      'd.alaba': 'David Alaba',
      'l.modric': 'Luka Modrić'
    };
    const nameKey = String(player.name || '').trim().toLowerCase().replace(/\s+/g, '');
    return knownNames[nameKey] || player.name || 'Unknown player';
  }

  function setNotice() {
    if (!notice) return;
    const fa = document.getElementById('language')?.value === 'fa';
    notice.textContent = seasonStatsAvailable
      ? (fa ? 'فهرست رسمی بازیکنان متصل است؛ آمار فصل از SofaScore دریافت شده است.' : 'Official Real Madrid squad connected. Season statistics are available from SofaScore.')
      : (fa ? 'فهرست رسمی ۳۷ بازیکن متصل است؛ آمار فصل هنوز از SofaScore دریافت نشده است.' : 'Official Real Madrid squad connected (37 players). Season statistics are not available from the provider yet.');
  }

  function renderPlayers() {
    const q = (search?.value || '').trim().toLocaleLowerCase();
    const p = positionFilter?.value || 'all';
    const sort = sortSelect?.value || 'name';
    const list = players.filter(player =>
      getDisplayName(player).toLocaleLowerCase().includes(q) &&
      (p === 'all' || player.positionCode === p)
    );

    list.sort((a, b) => {
      if (sort === 'goals') return (b.goals || 0) - (a.goals || 0);
      if (sort === 'assists') return (b.assists || 0) - (a.assists || 0);
      if (sort === 'rating') return (b.rating || 0) - (a.rating || 0);
      return getDisplayName(a).localeCompare(getDisplayName(b));
    });

    grid.innerHTML = '';
    list.forEach(player => {
      const displayName = getDisplayName(player);
      const card = document.createElement('article');
      card.className = 'player';
      const stats = seasonStatsAvailable;
      const photo = player.photo
        ? '<img src="' + escapeHtml(player.photo) + '" alt="' + escapeHtml(displayName) + '" loading="lazy" referrerpolicy="no-referrer">'
        : '<span aria-hidden="true">⚽</span>';
      card.innerHTML =
        '<div class="player-top"><span>#' + escapeHtml(player.shirt_number ?? '—') + '</span><span>' + escapeHtml(player.positionCode) + '</span></div>' +
        '<div class="player-photo">' + photo + '</div>' +
        '<h3>' + escapeHtml(displayName) + '</h3>' +
        '<div class="player-badges"><span>' + escapeHtml(player.nationality || '—') + '</span>' +
        (player.age ? '<span>' + escapeHtml(player.age) + ' yrs</span>' : '') + '</div>' +
        '<div class="player-metrics"><span>Apps<b>' + (stats ? escapeHtml(player.appearances) : '—') + '</b></span>' +
        '<span>Goals<b>' + (stats ? escapeHtml(player.goals) : '—') + '</b></span>' +
        '<span>Assists<b>' + (stats ? escapeHtml(player.assists) : '—') + '</b></span></div>';
      card.addEventListener('click', () => showPlayerProfile(player));
      grid.appendChild(card);
    });

    if (empty) {
      empty.style.display = list.length ? 'none' : 'block';
      if (!list.length) empty.textContent = players.length
        ? 'No players match your search or position filter.'
        : 'No official player profiles were found.';
    }
  }

  function showPlayerProfile(player) {
    const old = document.getElementById('mwPlayerProfileModal');
    if (old) old.remove();

    const displayName = getDisplayName(player);
    const modal = document.createElement('div');
    modal.id = 'mwPlayerProfileModal';
    modal.className = 'modal profile-modal open';
    const photo = player.photo
      ? '<img src="' + escapeHtml(player.photo) + '" alt="' + escapeHtml(displayName) + '" style="width:112px;height:112px;object-fit:cover;border-radius:16px">'
      : '<div style="width:112px;height:112px;display:grid;place-items:center;background:#173554;border-radius:16px;font-size:42px">⚽</div>';
    const statValue = value => seasonStatsAvailable ? escapeHtml(value ?? '—') : '—';
    modal.innerHTML =
      '<div class="modal-box">' +
      '<button type="button" class="auth-x" aria-label="Close">×</button>' +
      '<div style="display:flex;align-items:center;gap:16px;margin-bottom:16px">' + photo +
      '<div><div class="eyebrow">REAL MADRID · FIRST TEAM</div><h2 style="margin:5px 0">' + escapeHtml(displayName) + '</h2>' +
      '<p style="margin:0;color:var(--muted)">' + escapeHtml(player.position || player.positionCode) + '</p></div></div>' +
      '<div class="profile-stats">' +
      '<div class="profile-stat"><small>Shirt number</small><b>' + escapeHtml(player.shirt_number ?? '—') + '</b></div>' +
      '<div class="profile-stat"><small>Nationality</small><b style="font-size:14px">' + escapeHtml(player.nationality || '—') + '</b></div>' +
      '<div class="profile-stat"><small>Age</small><b>' + escapeHtml(player.age ?? '—') + '</b></div>' +
      '<div class="profile-stat"><small>Appearances</small><b>' + statValue(player.appearances) + '</b></div>' +
      '<div class="profile-stat"><small>Goals</small><b>' + statValue(player.goals) + '</b></div>' +
      '<div class="profile-stat"><small>Assists</small><b>' + statValue(player.assists) + '</b></div>' +
      '<div class="profile-stat"><small>Minutes played</small><b>' + statValue(player.minutes_played) + '</b></div>' +
      '<div class="profile-stat"><small>Average rating</small><b>' + statValue(player.rating) + '</b></div>' +
      '<div class="profile-stat"><small>Total shots</small><b>' + statValue(player.total_shots) + '</b></div>' +
      '<div class="profile-stat"><small>Tackles</small><b>' + statValue(player.tackles) + '</b></div>' +
      '<div class="profile-stat"><small>Height</small><b style="font-size:14px">' + escapeHtml(player.height || '—') + '</b></div>' +
      '<div class="profile-stat"><small>Weight</small><b style="font-size:14px">' + escapeHtml(player.weight || '—') + '</b></div>' +
      '</div><p class="empty">' + (seasonStatsAvailable ? 'Season statistics supplied by SofaScore via Crawlora.' : 'Season statistics are not currently available from SofaScore.') + '</p></div>';

    modal.querySelector('.auth-x').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', event => { if (event.target === modal) modal.remove(); });
    document.body.appendChild(modal);
  }

  async function loadPlayers() {
    if (notice) notice.textContent = 'Loading official Real Madrid squad…';
    const { data, error } = await db
      .from('mw_players')
      .select('api_player_id,name,firstname,lastname,age,nationality,height,weight,shirt_number,position,photo,appearances,goals,assists,rating,minutes_played,expected_goals,total_shots,accurate_passes_percentage,tackles,big_chances_created,is_current')
      .eq('is_current', true)
      .order('name', { ascending: true });

    if (error) {
      if (notice) notice.textContent = 'Could not load player data. Please check the database connection.';
      if (empty) { empty.style.display = 'block'; empty.textContent = error.message; }
      return;
    }

    players = (data || []).map(row => ({
      ...row,
      positionCode: positionCode(row.position),
      appearances: Number(row.appearances || 0),
      goals: Number(row.goals || 0),
      assists: Number(row.assists || 0),
      rating: row.rating == null ? null : Number(row.rating)
    }));
    seasonStatsAvailable = players.some(player =>
      player.appearances > 0 || player.goals > 0 || player.assists > 0 || player.rating != null
    );
    setNotice();
    renderPlayers();
  }

  [search, positionFilter, sortSelect].filter(Boolean).forEach(element => {
    element.addEventListener('input', renderPlayers);
    element.addEventListener('change', renderPlayers);
  });

  loadPlayers();
})();