// Madridistas World match centre: official lineups, live score and event timeline.
// API-Football credentials remain server-side. Results are cached on mw_matches.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function apiGet(path: string, key: string) {
  const response = await fetch("https://v3.football.api-sports.io/" + path, {
    headers: { "x-apisports-key": key },
  });
  const payload = await response.json();
  if (!response.ok || (payload?.errors && Object.keys(payload.errors).length)) {
    throw new Error("API-Football request failed (" + response.status + "): " + JSON.stringify(payload?.errors || payload).slice(0, 350));
  }
  return Array.isArray(payload?.response) ? payload.response : [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  const apiKey = Deno.env.get("API_FOOTBALL_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!apiKey || !supabaseUrl || !serviceKey) return json({ error: "Missing server configuration" }, 500);

  try {
    const body = await req.json();
    const matchId = Number(body?.match_id);
    if (!Number.isInteger(matchId) || matchId <= 0) return json({ error: "A valid match_id is required" }, 400);

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: match, error: readError } = await db.from("mw_matches")
      .select("id,opponent,competition,kickoff_at,api_football_fixture_id,official_lineups,lineups_checked_at,lineups_status,live_fixture,live_events,live_checked_at")
      .eq("id", matchId).single();
    if (readError || !match) return json({ error: "Match not found" }, 404);

    const now = Date.now();
    const kickoff = new Date(match.kickoff_at).getTime();
    const cachedFixture = match.live_fixture || null;
    const cachedStatus = cachedFixture?.fixture?.status?.short || "";
    const isLiveCached = ["1H","HT","2H","ET","BT","P","LIVE"].includes(cachedStatus);
    const liveAge = match.live_checked_at ? now - new Date(match.live_checked_at).getTime() : Infinity;
    const lineupAge = match.lineups_checked_at ? now - new Date(match.lineups_checked_at).getTime() : Infinity;

    const cacheWindow = isLiveCached || now >= kickoff ? 25000 : 3 * 60 * 1000;
    const canHaveLineup = now >= kickoff - 3 * 60 * 60 * 1000;
    const lineupNeedsRefresh = canHaveLineup && lineupAge >= 15 * 60 * 1000;
    // Reuse fresh live data even if official lineups have not been published yet.
    // Once the lineup cache is 15 minutes old, continue through to re-check it.
    if (liveAge < cacheWindow && !lineupNeedsRefresh) {
      return json({
        ok: true, cached: true, status: match.lineups_status || "pending",
        lineups: match.official_lineups || [], fixture: match.live_fixture,
        events: match.live_events || [], checked_at: match.live_checked_at,
      });
    }

    const date = new Date(match.kickoff_at);
    const from = new Date(date.getTime() - 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const to = new Date(date.getTime() + 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const competition = String(match.competition || "").toLowerCase();
    const leagues = competition.includes("champions") ? [2] : competition.includes("la liga") || competition.includes("primera") ? [140] : [140, 2];

    let fixture: any = null;
    if (match.api_football_fixture_id) {
      const byId = await apiGet("fixtures?id=" + match.api_football_fixture_id, apiKey);
      fixture = byId[0] || null;
    }
    if (!fixture) {
      for (const league of leagues) {
        const params = new URLSearchParams({ team: "541", league: String(league), season: "2026", from, to, timezone: "Europe/London" });
        const candidates = await apiGet("fixtures?" + params.toString(), apiKey);
        fixture = candidates
          .filter((item: any) => Number(item?.teams?.home?.id) === 541 || Number(item?.teams?.away?.id) === 541)
          .map((item: any) => ({ item, delta: Math.abs(new Date(item.fixture.date).getTime() - kickoff) }))
          .filter((x: any) => x.delta <= 36 * 60 * 60 * 1000)
          .sort((a: any, b: any) => a.delta - b.delta)[0]?.item || null;
        if (fixture) break;
      }
    }

    if (!fixture?.fixture?.id) {
      const checkedAt = new Date().toISOString();
      await db.from("mw_matches").update({ lineups_checked_at: checkedAt, lineups_status: "fixture_not_found", live_checked_at: checkedAt }).eq("id", matchId);
      return json({ ok: true, status: "fixture_not_found", lineups: [], events: [], message: "This fixture is not available from the provider yet." });
    }

    const fixtureId = Number(fixture.fixture.id);
    const shortStatus = String(fixture.fixture.status?.short || "");
    const liveStatuses = ["1H","HT","2H","ET","BT","P","LIVE"];
    const isLive = liveStatuses.includes(shortStatus);
    const finished = ["FT","AET","PEN"].includes(shortStatus);

    // Events and score are refreshed frequently while the match is live; less often otherwise.
    let events: any[] = Array.isArray(match.live_events) ? match.live_events : [];
    if (liveAge >= (isLive ? 25000 : 3 * 60 * 1000) || !Array.isArray(match.live_events)) {
      events = await apiGet("fixtures/events?fixture=" + fixtureId, apiKey);
    }

    // Lineups are checked less frequently because the provider updates them about every 15 minutes.
    let lineups: any[] = Array.isArray(match.official_lineups) ? match.official_lineups : [];
    let checkedAt = match.lineups_checked_at;
    let lineupStatus = match.lineups_status || "pending";
    const canHaveLineup = now >= kickoff - 3 * 60 * 60 * 1000;
    if (lineupAge >= 15 * 60 * 1000 && canHaveLineup) {
      lineups = await apiGet("fixtures/lineups?fixture=" + fixtureId, apiKey);
      checkedAt = new Date().toISOString();
      lineupStatus = lineups.length >= 2 ? "available" : "pending";
    }

    const syncedAt = new Date().toISOString();
    const madridHome = Number(fixture.teams?.home?.id) === 541;
    const fixtureGoals = fixture.goals || {};
    const scoreHome = Number.isInteger(fixtureGoals.home) ? fixtureGoals.home : null;
    const scoreAway = Number.isInteger(fixtureGoals.away) ? fixtureGoals.away : null;
    const matchState = ["FT","AET","PEN"].includes(shortStatus) ? "finished"
      : liveStatuses.includes(shortStatus) ? "live"
      : ["PST","CANC","SUSP","ABD"].includes(shortStatus) ? "postponed" : "scheduled";
    const update: Record<string, unknown> = {
      api_football_fixture_id: fixtureId,
      live_fixture: fixture,
      live_events: events,
      live_checked_at: syncedAt,
      status: matchState,
      real_goals: scoreHome === null || scoreAway === null ? null : (madridHome ? scoreHome : scoreAway),
      opponent_goals: scoreHome === null || scoreAway === null ? null : (madridHome ? scoreAway : scoreHome),
    };
    if (lineupAge >= 15 * 60 * 1000 && canHaveLineup) {
      update.official_lineups = lineups;
      update.lineups_checked_at = checkedAt;
      update.lineups_status = lineupStatus;
    }
    const { error: saveError } = await db.from("mw_matches").update(update).eq("id", matchId);
    if (saveError) return json({ error: "Could not cache match centre data", details: saveError.message }, 500);

    return json({
      ok: true, status: lineupStatus, lineups, fixture, events,
      checked_at: syncedAt, is_live: isLive, is_finished: finished,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
