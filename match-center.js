(function(){
'use strict';
const root=document.getElementById('matchCentre'),cfg=window.MW_SUPABASE_CONFIG;
if(!cfg||!window.supabase){root.innerHTML='<p class="error">Database configuration is unavailable.</p>';return;}
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const id=Number(new URLSearchParams(location.search).get('match_id'));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>new Date(v).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'});
const status=f=>{const s=f?.fixture?.status||{},map={'1H':'First half','HT':'Half-time','2H':'Second half','ET':'Extra time','BT':'Extra-time break','P':'Penalty shootout','FT':'Full time','AET':'Full time (after extra time)','PEN':'Finished on penalties','NS':'Not started','TBD':'Kick-off time to be confirmed','PST':'Postponed','CANC':'Cancelled','SUSP':'Suspended','INT':'Interrupted','LIVE':'Live'};return {code:s.short||'',label:map[s.short]||s.long||'Status unavailable',minute:s.elapsed===null||s.elapsed===undefined?'':s.elapsed+(s.extra?'+'+s.extra:'')+"'"};};
function teamCard(x){const t=x.team||{},arr=a=>a.map(p=>{const q=p.player||{};return '<li><b>'+(q.number??'—')+'</b> '+esc(q.name||'Unknown')+' <small>'+(q.pos?'· '+esc(q.pos):'')+'</small></li>';}).join('');return '<section class="teamcard"><h3>'+esc(t.name||'Team')+'</h3><div class="meta">'+esc(x.formation||'Formation unavailable')+(x.coach?.name?' · '+esc(x.coach.name):'')+'</div><b>Starting XI</b><ol class="players">'+(x.startXI?.length?arr(x.startXI):'<li>Not available</li>')+'</ol><div class="sub"><b>Substitutes</b><ol class="players">'+(x.substitutes?.length?arr(x.substitutes):'<li>Not available</li>')+'</ol></div></section>';}
function timeline(events){if(!events?.length)return '<p class="muted">No match events have been recorded yet.</p>';return '<ol class="events">'+events.map(e=>{const d=String(e.detail||'').toLowerCase(),t=String(e.type||'').toLowerCase(),icon=t==='goal'?'⚽':t==='card'?(d.includes('red')?'🟥':'🟨'):t==='subst'?'🔄':t==='var'?'📺':'•',minute=(e.time?.elapsed??'')+(e.time?.extra?'+'+e.time.extra:'')+"'";return '<li><b class="minute">'+esc(minute)+'</b><span>'+icon+'</span><span><b>'+esc(e.player?.name||e.assist?.name||e.type||'Event')+'</b><small>'+esc(e.detail||e.type||'')+(e.assist?.name?' · Assist: '+esc(e.assist.name):'')+(e.comments?' · '+esc(e.comments):'')+'</small></span></li>';}).join('')+'</ol>';}
async function load(){
 if(!Number.isInteger(id)||id<=0){root.innerHTML='<p class="error">Invalid match reference.</p>';return;}
 const {data:match,error}=await db.from('mw_matches').select('*').eq('id',id).single();
 if(error||!match){root.innerHTML='<p class="error">Match not found.</p>';return;}
 const {data,error:fnError}=await db.functions.invoke('get-match-lineups',{body:{match_id:id}});
 if(fnError||!data?.ok){root.innerHTML='<p class="error">Could not load match data: '+esc(fnError?.message||data?.error||'Unknown error')+'</p>';return;}
 if(!Array.isArray(data.lineups)||data.lineups.length<2){root.innerHTML='<p class="muted">Official line-ups are not available for this match yet.</p>';return;}
 const f=data.fixture||{},st=status(f),g=f.goals||{},home=f.teams?.home||{},away=f.teams?.away||{};
 root.innerHTML='<div class="headrow"><span class="muted">'+esc(match.competition||'Football')+' · '+esc(date(match.kickoff_at))+'</span><button class="refresh" id="refresh">Refresh</button></div><div class="score"><div class="team">'+esc(home.name||'Home')+'</div><strong>'+esc((g.home??'—')+' — '+(g.away??'—'))+'</strong><div class="team">'+esc(away.name||'Away')+'</div></div><div class="status">'+(['1H','2H','ET','LIVE'].includes(st.code)?'🔴 ':'')+esc(st.label)+(st.minute?' · '+esc(st.minute):'')+'</div><h2>Official line-ups</h2><div class="grid">'+data.lineups.map(teamCard).join('')+'</div><section class="card"><h2>Match timeline</h2>'+timeline(data.events)+'</section><p class="muted">Last updated: '+esc(data.checked_at?date(data.checked_at):'just now')+' · Refreshes automatically during live play.</p>';
 document.getElementById('refresh')?.addEventListener('click',load);
 if(['1H','HT','2H','ET','BT','P','LIVE'].includes(st.code)){if(window.matchTimer)clearTimeout(window.matchTimer);window.matchTimer=setTimeout(load,30000);}else if(window.matchTimer)clearTimeout(window.matchTimer);
}
load();
})();