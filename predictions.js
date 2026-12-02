(function(){
'use strict';
const cfg=window.MW_SUPABASE_CONFIG;
if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const root=document.getElementById('mwPredictions');
if(!root)return;
let user=null, matches=[], myPredictions={};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>new Date(v).toLocaleString('en-GB',{calendar:'gregory',numberingSystem:'latn',dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'});
const left=v=>{let n=Math.max(0,new Date(v).getTime()-Date.now());let d=Math.floor(n/86400000);n%=86400000;let h=Math.floor(n/3600000);n%=3600000;let m=Math.floor(n/60000);let s=Math.floor(n%60000/1000);return d+'d '+h+'h '+m+'m '+s+'s';};
function styles(){if(document.getElementById('mwPredStyles'))return;let s=document.createElement('style');s.id='mwPredStyles';s.textContent=`
#mwPredictions{margin:28px 0}.mw-pred-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:15px}.mw-pred-card{padding:20px;border:1px solid var(--line);border-radius:17px;background:linear-gradient(145deg,#122d49,#0b1d32);margin-bottom:13px}.mw-count{font-size:clamp(23px,4vw,36px);font-weight:900;color:var(--gold2);letter-spacing:1px;margin:12px 0}.mw-fixture{display:flex;align-items:center;justify-content:space-around;text-align:center;gap:10px;margin:12px 0}.mw-team{font-weight:800;max-width:38%;display:flex;flex-direction:column;align-items:center;gap:8px}.mw-team-crest{width:54px;height:54px;object-fit:contain;display:block}.mw-team-name{line-height:1.35}.mw-scoreboard{font-size:32px;font-weight:900;letter-spacing:3px}.mw-pred-form{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;margin-top:13px}.mw-pred-form label{font-size:11px;color:var(--muted)}.mw-pred-form input{display:block;width:100%;margin-top:5px;padding:11px;border-radius:9px;border:1px solid var(--line);background:#07182b;color:var(--text)}.mw-pred-form button{height:40px}.mw-pred-note{font-size:11px;color:var(--muted);margin-top:10px}.mw-pred-table{width:100%;border-collapse:collapse;font-size:12px}.mw-pred-table th,.mw-pred-table td{text-align:left;padding:10px 7px;border-bottom:1px solid var(--line)}.mw-pred-table th{color:var(--muted)}.mw-pred-status{font-size:11px;color:var(--green)}.mw-pred-message{font-size:12px;min-height:18px;color:var(--gold2);margin:8px 0}.mw-pred-message.error{color:#ff9b9b}
.mw-lineup-toggle{margin-top:12px;padding:9px 13px;border-radius:10px;border:1px solid rgba(217,182,109,.35);background:#183653;color:var(--gold2);font-weight:750}
.mw-lineups{margin-top:12px;padding:14px;border:1px solid var(--line);border-radius:13px;background:#081a2d}
.mw-lineup-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.mw-lineup-team{padding:12px;border-radius:11px;background:#102943}
.mw-lineup-team h4{margin:0 0 5px;font-size:14px}
.mw-lineup-meta{color:var(--gold2);font-size:11px;margin-bottom:9px}
.mw-lineup-list{margin:0;padding-left:20px;font-size:12px}
.mw-lineup-list li{padding:3px 0;color:#dce6f0}
.mw-lineup-list small{color:var(--muted)}
.mw-lineup-sub{margin-top:10px;padding-top:9px;border-top:1px solid var(--line)}
@media(max-width:560px){.mw-lineup-grid{grid-template-columns:1fr}}
@media(max-width:700px){.mw-pred-grid{grid-template-columns:1fr}.mw-pred-form{grid-template-columns:1fr 1fr}.mw-pred-form button{grid-column:1/-1}.mw-team-crest{width:46px;height:46px}}`;document.head.appendChild(s);}
function message(t,err){let n=root.querySelector('#mwPredMessage');if(n){n.textContent=t||'';n.classList.toggle('error',!!err);}}
function teamMarkup(name,crest,fallback){const logo=crest?'<img class="mw-team-crest" src="'+esc(crest)+'" alt="'+esc(name)+' crest" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">':'<span class="mw-team-fallback">'+fallback+'</span>';return '<div class="mw-team">'+logo+'<span class="mw-team-name">'+esc(name)+'</span></div>';}
function renderHomeWidgets(allMatches){
 const now=Date.now();
 const latest=[...allMatches].filter(m=>m.status==="finished"||(new Date(m.kickoff_at).getTime()<now&&m.real_goals!==null&&m.real_goals!==undefined)).sort((a,b)=>new Date(b.kickoff_at)-new Date(a.kickoff_at))[0];
 const next=[...allMatches].filter(m=>new Date(m.kickoff_at).getTime()>now&&!["postponed","cancelled"].includes(String(m.status||"").toLowerCase())).sort((a,b)=>new Date(a.kickoff_at)-new Date(b.kickoff_at))[0];
 const team=(name,crest,fallback)=>'<div class="mw-home-team">'+(crest?'<img class="mw-home-crest" src="'+esc(crest)+'" alt="" onerror="this.style.display=\'none\'">':'<div class="teammark">'+fallback+'</div>')+'<span>'+esc(name)+'</span></div>';
 const lastBox=document.getElementById("mwLatestMatch"),lastMeta=document.getElementById("mwLatestMeta");
 if(lastBox){lastBox.innerHTML=latest?team("Real Madrid",latest.real_team_crest,"♛")+'<div><div class="score">'+latest.real_goals+' — '+latest.opponent_goals+'</div><div class="match-note">'+esc(date(latest.kickoff_at))+'</div></div>'+team(latest.opponent,latest.opponent_crest,"⚽"):'<div class="match-note">No completed match is available yet.</div>';}
 if(lastMeta)lastMeta.innerHTML=latest?'<span>Latest result</span><span>'+esc(latest.status==="finished"?"Full time":"Result")+'</span>':'<span>Latest result</span><span>—</span>';
 const nextBox=document.getElementById("mwNextFixture"),nextMeta=document.getElementById("mwNextMeta");
 if(nextBox){nextBox.innerHTML=next?team("Real Madrid",next.real_team_crest,"♛")+'<div><div class="score">VS</div><div class="match-note">'+esc(date(next.kickoff_at))+'</div></div>'+team(next.opponent,next.opponent_crest,"⚽"):'<div class="match-note">No upcoming fixture is available yet.</div>';}
 if(nextMeta)nextMeta.textContent=next?(next.competition||"Match"):"Fixture data will appear after the next provider sync.";
}
async function renderStandings(){
 const body=document.getElementById("mwStandingsBody");if(!body)return;
 const q=await db.from("mw_standings").select("position,team_name,team_crest,played,points").eq("competition_code","PD").order("position",{ascending:true}).limit(20);
 const apiBadge=document.querySelector('[data-i="apiRequired"]');
 if(apiBadge)apiBadge.textContent=q.error?"Data error":(document.documentElement.lang==="fa"?"اتصال برقرار است":"Live data connected");
 if(q.error){body.innerHTML='<tr><td colspan="4" class="empty">Standings unavailable: '+esc(q.error.message)+'</td></tr>';return;}
 const rows=q.data||[];
 if(!rows.length){body.innerHTML='<tr><td colspan="4" class="empty">The La Liga table will appear after the next successful data sync.</td></tr>';return;}
 body.innerHTML=rows.map(x=>'<tr><td class="rank">'+x.position+'</td><td><div class="mw-standings-team">'+(x.team_crest?'<img src="'+esc(x.team_crest)+'" alt="" onerror="this.style.display=\'none\'">':'')+'<span>'+esc(x.team_name)+'</span></div></td><td>'+x.played+'</td><td><b>'+x.points+'</b></td></tr>').join("");
 const madrid=rows.find(x=>/real madrid/i.test(x.team_name));
 const stat=document.querySelector(".stats-row .stat:last-child .stat-value");
 if(madrid&&stat)stat.textContent=madrid.position;
 const foot=document.querySelector(".stats-row .stat:last-child .stat-foot");
 if(madrid&&foot)foot.textContent="La Liga position";
}
function matchCard(m){
 const started=Date.now()>=new Date(m.kickoff_at).getTime()||m.status!=='scheduled';
 const p=myPredictions[m.id];
 let score=m.real_goals===null||m.real_goals===undefined?'—':m.real_goals+' — '+m.opponent_goals;
 let state=m.status==='finished'?'Full time':m.status==='live'?'LIVE':m.status==='postponed'?'Postponed':started?'Kick-off reached':'Scheduled';
 return '<article class="mw-pred-card"><div class="feature-head"><span class="pill">'+esc(m.competition||'Match')+'</span><span class="mw-pred-status">'+state+'</span></div><div class="mw-fixture">'+teamMarkup('Real Madrid',m.real_team_crest,'♛')+'<div><div class="mw-scoreboard">'+(m.status==='scheduled'?'VS':score)+'</div><small class="mw-pred-note">'+(m.status==='scheduled'?'Kick-off: '+esc(date(m.kickoff_at)):esc(state))+'</small></div>'+teamMarkup(m.opponent,m.opponent_crest,'⚽')+'</div>'+
 (m.status==='scheduled'&&!started?'<div class="mw-pred-note">Time until kick-off</div><div class="mw-count" data-countdown="'+esc(m.kickoff_at)+'">'+left(m.kickoff_at)+'</div>':'')+
 (m.status==='live'?'<div class="mw-pred-note">Live scoreboard — updated by match data administrator.</div>':'')+
 (m.status==='scheduled'&&!started?'<form class="mw-pred-form" data-match="'+m.id+'"><label>Real Madrid<input type="number" name="real" min="0" max="20" required value="'+(p?p.real_goals:'')+'"></label><label>'+esc(m.opponent)+'<input type="number" name="opponent" min="0" max="20" required value="'+(p?p.opponent_goals:'')+'"></label><button class="primary" type="submit">'+(p?'Update prediction':'Predict')+'</button></form><div class="mw-pred-note">'+(p?'Your prediction is saved. You can change it until kick-off.':'Sign in to save your prediction.')+'</div>':p?'<div class="mw-pred-note">Your prediction: '+p.real_goals+' — '+p.opponent_goals+'</div>':'<div class="mw-pred-note">Predictions are closed.</div>')+
 '<button type="button" class="mw-lineup-toggle" data-lineup-match="'+m.id+'">Check official line-up</button><div class="mw-lineups" id="mwLineups-'+m.id+'" hidden></div></article>';
}
async function load(){
 root.innerHTML='<div class="section-head"><div><div class="eyebrow">MADRIDISTAS PREDICTIONS</div><h2>Predict the next match</h2><p>Make your prediction before kick-off and climb the leaderboard.</p></div><span class="pill">Fan points · No betting</span></div><div class="mw-pred-message" id="mwPredMessage"></div><div class="mw-pred-grid"><div><div id="mwUpcoming"><div class="mw-pred-card">Loading fixtures…</div></div><div class="mw-pred-card"><h3>Scoring rules</h3><p class="mw-pred-note">Exact score: 30 pts · Correct Madrid win: 20 pts · Correct draw: 15 pts · Correct goal difference with correct outcome: 15 pts · Incorrect prediction or Madrid loss: 5 pts.</p></div></div><div class="mw-pred-card"><h3>Supporter leaderboard</h3><div id="mwLeaderboard">Loading rankings…</div></div></div>';
 const r=await db.from('mw_matches').select('*').order('kickoff_at',{ascending:true}).limit(100);
 if(r.error){
  const badge=document.querySelector('[data-i="apiRequired"]');if(badge)badge.textContent="Connection error";
  const err='<div class="mw-pred-card">Could not load match data: '+esc(r.error.message)+'</div>';
  root.querySelector('#mwUpcoming').innerHTML=err;
  const last=document.getElementById("mwLatestMatch"),next=document.getElementById("mwNextFixture");
  if(last)last.innerHTML='<div class="match-note">Match data could not be loaded.</div>';
  if(next)next.innerHTML='<div class="match-note">Match data could not be loaded.</div>';
  const table=document.getElementById("mwStandingsBody");if(table)table.innerHTML='<tr><td colspan="4" class="empty">Could not load standings. Check the browser console for details.</td></tr>';
  return;
 }
 matches=r.data||[];
 const apiBadge=document.querySelector('[data-i="apiRequired"]');
 if(apiBadge)apiBadge.textContent=document.documentElement.lang==="fa"?"داده‌ها به‌روز هستند":"Live data connected";
 renderHomeWidgets(matches);
 await renderStandings();
 if(user&&matches.length){const p=await db.from('mw_predictions').select('match_id,real_goals,opponent_goals,points').eq('user_id',user.id);if(!p.error)(p.data||[]).forEach(x=>myPredictions[x.match_id]=x);}
 const upcoming=matches.filter(m=>m.status!=='finished'&&m.status!=='postponed');
 const finished=matches.filter(m=>m.status==='finished').slice(0,5);
 root.querySelector('#mwUpcoming').innerHTML=upcoming.length?upcoming.map(matchCard).join('')+(finished.length?'<h3>Recent results</h3>'+finished.map(matchCard).join(''):''):'<div class="mw-pred-card"><h3>No fixtures published yet</h3><p class="mw-pred-note">Fixtures and results are synced automatically from the connected football data provider. New official kick-off times appear after the provider publishes them.</p></div>';
 root.querySelectorAll('.mw-pred-form').forEach(f=>f.addEventListener('submit',savePrediction));
 root.querySelectorAll('[data-lineup-match]').forEach(b=>b.addEventListener('click',loadOfficialLineup));
 const lb=await db.rpc('get_mw_prediction_leaderboard');
 if(lb.error){root.querySelector('#mwLeaderboard').textContent='Leaderboard will appear after database setup.';}
 else {const rows=lb.data||[];root.querySelector('#mwLeaderboard').innerHTML=rows.length?'<table class="mw-pred-table"><thead><tr><th>#</th><th>Madridista</th><th>Pts</th></tr></thead><tbody>'+rows.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x.display_name||x.username||'Madridista')+'</td><td><b>'+x.total_points+'</b></td></tr>').join('')+'</tbody></table>':'<p class="mw-pred-note">The leaderboard will populate after completed matches are scored.</p>';}
}
function renderLineupTeam(item){
 const team=item.team||{}, starters=Array.isArray(item.startXI)?item.startXI:[], subs=Array.isArray(item.substitutes)?item.substitutes:[];
 const list=players=>players.map(p=>{const x=p.player||{};return '<li><b>'+(x.number??'—')+'</b> '+esc(x.name||'Unknown')+' <small>'+(x.pos?('· '+esc(x.pos)):'')+'</small></li>';}).join('');
 return '<section class="mw-lineup-team"><h4>'+esc(team.name||'Team')+'</h4><div class="mw-lineup-meta">'+esc(item.formation||'Formation unavailable')+(item.coach?.name?' · '+esc(item.coach.name):'')+'</div><b style="font-size:11px">Starting XI</b><ol class="mw-lineup-list">'+(starters.length?list(starters):'<li>Not available</li>')+'</ol><div class="mw-lineup-sub"><b style="font-size:11px">Substitutes</b><ol class="mw-lineup-list">'+(subs.length?list(subs):'<li>Not available</li>')+'</ol></div></section>';
}
async function loadOfficialLineup(e){
 const button=e.currentTarget, id=Number(button.dataset.lineupMatch), box=root.querySelector('#mwLineups-'+id);
 if(!box||button.disabled)return;
 button.disabled=true;button.textContent='Checking official line-up…';box.hidden=false;box.textContent='Connecting to the official match-data provider…';
 try{
  const {data,error}=await db.functions.invoke('get-match-lineups',{body:{match_id:id}});
  if(error)throw error;
  if(!data?.ok)throw new Error(data?.error||'Line-up request failed');
  const rows=Array.isArray(data.lineups)?data.lineups:[];
  if(rows.length>=2){
   box.innerHTML='<div class="mw-lineup-grid">'+rows.map(renderLineupTeam).join('')+'</div><p class="mw-pred-note">Official team sheets · Last checked '+esc(data.checked_at?date(data.checked_at):'just now')+'</p>';
   button.textContent='Refresh official line-up';
  }else{
   box.textContent=data.status==='fixture_not_found'?'This fixture is not available in the line-up provider yet. Please check again later.':'The official line-up has not been published yet. It is usually released shortly before kick-off.';
   button.textContent='Check again later';
  }
 }catch(err){
  box.textContent='Could not load the official line-up: '+(err?.message||'Unknown error');
  button.textContent='Try again';
 }finally{button.disabled=false;}
}
async function savePrediction(e){e.preventDefault();if(!user){message('Please sign in before submitting a prediction.',true);document.getElementById('loginBtn')?.click();return;}const f=e.currentTarget,id=Number(f.dataset.match),fd=new FormData(f),a=Number(fd.get('real')),b=Number(fd.get('opponent'));if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>20||b>20){message('Enter a score from 0 to 20 for both teams.',true);return;}const old=myPredictions[id];const payload={match_id:id,user_id:user.id,real_goals:a,opponent_goals:b};const q=old?db.from('mw_predictions').update({real_goals:a,opponent_goals:b}).eq('match_id',id).eq('user_id',user.id):db.from('mw_predictions').insert(payload);const r=await q;if(r.error){message(r.error.message.includes('started')?'Kick-off has passed. Predictions are closed.':r.error.message,true);return;}message('Prediction saved successfully.');await load();}
function tick(){root.querySelectorAll('[data-countdown]').forEach(n=>{const t=new Date(n.dataset.countdown).getTime();n.textContent=left(n.dataset.countdown);if(Date.now()>=t){n.textContent='Kick-off reached';load();}});}
async function start(){styles();const s=await db.auth.getSession();user=s.data.session?.user||null;await load();db.auth.onAuthStateChange((_e,v)=>{user=v?.user||null;myPredictions={};load();});setInterval(tick,1000);setInterval(load,10*60*1000);}
start();
})();