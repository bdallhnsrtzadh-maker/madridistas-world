// Fetch official lineups for one Real Madrid fixture using API-Football.
// The API key stays server-side; results are cached on the mw_matches row.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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
    const { data: match, error: readError } = await db
      .from("mw_matches")
      .select("id,opponent,competition,kickoff_at,api_football_fixture_id,official_lineups,lineups_checked_at,lineups_status")
      .eq("id", matchId)
      .single();
    if (readError || !match) return json({ error: "Match not found" }, 404);

    const now = Date.now();
    const kickoff = new Date(match.kickoff_at).getTime();
    const age = match.lineups_checked_at ? now - new Date(match.lineups_checked_at).getTime() : Infinity;
    const cacheMinutes = kickoff - now < 3 * 60 * 60 * 1000 ? 10 : 60;
    if (age < cacheMinutes * 60 * 1000) {
      return json({
        ok: true,
        cached: true,
        status: match.lineups_status || (Array.isArray(match.official_lineups) && match.official_lineups.length ? "available" : "pending"),
        lineups: match.official_lineups || [],
        checked_at: match.lineups_checked_at,
      });
    }

    const date = new Date(match.kickoff_at);
    const from = new Date(date.getTime() - 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const to = new Date(date.getTime() + 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const competition = String(match.competition || "").toLowerCase();
    const leagues = competition.includes("champions") ? [2] : competition.includes("la liga") || competition.includes("primera") ? [140] : [140, 2];

    let fixture: any = null;
    let fixtureLookupError: string | null = null;
    if (match.api_football_fixture_id) {
      const byId = await fetch("https://v3.football.api-sports.io/fixtures?id=" + match.api_football_fixture_id, {
        headers: { "x-apisports-key": apiKey },
      });
      const byIdBody = await byId.json();
      fixture = byIdBody?.response?.[0] || null;
    }

    if (!fixture) {
      for (const league of leagues) {
        const url = new URL("https://v3.football.api-sports.io/fixtures");
        url.search = new URLSearchParams({ team: "541", league: String(league), season: "2026", from, to, timezone: "Europe/London" }).toString();
        const response = await fetch(url, { headers: { "x-apisports-key": apiKey } });
        const payload = await response.json();
        if (!response.ok || (payload?.errors && Object.keys(payload.errors).length)) {
          fixtureLookupError = JSON.stringify(payload?.errors || payload).slice(0, 500);
          continue;
        }
        const candidates = Array.isArray(payload?.response) ? payload.response : [];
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
      await db.from("mw_matches").update({ lineups_checked_at: checkedAt, lineups_status: "fixture_not_found" }).eq("id", matchId);
      return json({ ok: true, status: "fixture_not_found", lineups: [], message: fixtureLookupError || "Could not match this fixture in API-Football yet." });
    }

    const fixtureId = Number(fixture.fixture.id);
    const lineupResponse = await fetch("https://v3.football.api-sports.io/fixtures/lineups?fixture=" + fixtureId, {
      headers: { "x-apisports-key": apiKey },
    });
    const lineupBody = await lineupResponse.json();
    if (!lineupResponse.ok || (lineupBody?.errors && Object.keys(lineupBody.errors).length)) {
      return json({ error: "Lineup provider request failed", details: lineupBody?.errors || lineupBody }, 502);
    }

    const lineups = Array.isArray(lineupBody?.response) ? lineupBody.response : [];
    const checkedAt = new Date().toISOString();
    const status = lineups.length >= 2 ? "available" : "pending";
    const { error: saveError } = await db.from("mw_matches").update({
      api_football_fixture_id: fixtureId,
      official_lineups: lineups,
      lineups_checked_at: checkedAt,
      lineups_status: status,
    }).eq("id", matchId);
    if (saveError) return json({ error: "Could not cache lineups", details: saveError.message }, 500);

    return json({ ok: true, status, fixture_id: fixtureId, lineups, checked_at: checkedAt });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
