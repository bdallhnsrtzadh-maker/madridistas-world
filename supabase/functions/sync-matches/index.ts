// Madridistas World automatic fixture and score sync.
// Data source: football-data.org (La Liga + UEFA Champions League).
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "POST required" }, { status: 405, headers: corsHeaders });

  const expectedToken = Deno.env.get("MW_SYNC_TOKEN");
  const suppliedToken = req.headers.get("x-sync-token");
  if (!expectedToken || !suppliedToken || suppliedToken !== expectedToken) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  const footballToken = Deno.env.get("FOOTBALL_DATA_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!footballToken || !supabaseUrl || !serviceKey) {
    return Response.json({ error: "Missing server environment configuration" }, { status: 500, headers: corsHeaders });
  }

  try {
    const apiResponse = await fetch(
      "https://api.football-data.org/v4/teams/86/matches?season=2026&competitions=PD,CL",
      { headers: { "X-Auth-Token": footballToken } },
    );
    const apiBody = await apiResponse.json();
    if (!apiResponse.ok) {
      return Response.json({ error: "Football data provider error", status: apiResponse.status, details: apiBody }, { status: 502, headers: corsHeaders });
    }

    const matches = Array.isArray(apiBody.matches) ? apiBody.matches : [];
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const syncedAt = new Date().toISOString();
    const rows = matches.filter((m: any) => m.utcDate && m.homeTeam && m.awayTeam).map((m: any) => {
      const madridHome = Number(m.homeTeam.id) === 86;
      const opponent = madridHome ? m.awayTeam.name : m.homeTeam.name;
      const full = m.score?.fullTime || {};
      const homeScore = Number.isInteger(full.home) ? full.home : null;
      const awayScore = Number.isInteger(full.away) ? full.away : null;
      const finished = m.status === "FINISHED" && homeScore !== null && awayScore !== null;
      const live = ["IN_PLAY", "PAUSED", "LIVE"].includes(m.status);
      const postponed = ["POSTPONED", "SUSPENDED", "CANCELLED"].includes(m.status);
      return {
        external_id: String(m.id),
        provider: "football-data.org",
        last_synced_at: syncedAt,
        opponent,
        competition: m.competition?.name || "Football",
        kickoff_at: m.utcDate,
        home_team: m.homeTeam.name,
        is_home: madridHome,
        real_team_crest: madridHome ? (m.homeTeam.crest || null) : (m.awayTeam.crest || null),
        opponent_crest: madridHome ? (m.awayTeam.crest || null) : (m.homeTeam.crest || null),
        status: finished ? "finished" : live ? "live" : postponed ? "postponed" : "scheduled",
        real_goals: madridHome ? homeScore : awayScore,
        opponent_goals: madridHome ? awayScore : homeScore,
      };
    });

    if (rows.length) {
      const { error } = await db.from("mw_matches").upsert(rows, { onConflict: "external_id" });
      if (error) throw error;
    }

    // Fetch and store the official La Liga table without exposing the provider token to browsers.
    let standingsSynced = 0;
    let standingsError: string | null = null;
    try {
      const standingsResponse = await fetch(
        "https://api.football-data.org/v4/competitions/PD/standings?season=2026",
        { headers: { "X-Auth-Token": footballToken } },
      );
      const standingsBody = await standingsResponse.json();
      if (!standingsResponse.ok) {
        standingsError = "Standings provider returned HTTP " + standingsResponse.status;
      } else {
        const total = (standingsBody.standings || []).find((item: any) => item.type === "TOTAL");
        const table = Array.isArray(total?.table) ? total.table : [];
        const standingRows = table.map((item: any) => ({
          competition_code: "PD",
          team_name: item.team?.name || "Unknown",
          team_crest: item.team?.crest || null,
          position: item.position,
          played: item.playedGames || 0,
          won: item.won || 0,
          draw: item.draw || 0,
          lost: item.lost || 0,
          points: item.points || 0,
          goals_for: item.goalsFor || 0,
          goals_against: item.goalsAgainst || 0,
          goal_difference: item.goalDifference || 0,
          updated_at: syncedAt,
        }));
        if (standingRows.length) {
          const { error } = await db.from("mw_standings").upsert(standingRows, { onConflict: "competition_code,team_name" });
          if (error) throw error;
          standingsSynced = standingRows.length;
        }
      }
    } catch (e) {
      standingsError = e instanceof Error ? e.message : String(e);
    }

    return Response.json({
      ok: true,
      provider: "football-data.org",
      competitions: ["La Liga", "UEFA Champions League"],
      season: "2026/27",
      received: matches.length,
      synced: rows.length,
      standings_synced: standingsSynced,
      standings_error: standingsError,
      synced_at: syncedAt,
    }, { headers: corsHeaders });
  } catch (error) {
    const details = error && typeof error === "object"
      ? {
          message: "message" in error ? String((error as any).message) : "Unknown error",
          code: "code" in error ? String((error as any).code) : undefined,
          details: "details" in error ? String((error as any).details) : undefined,
          hint: "hint" in error ? String((error as any).hint) : undefined,
        }
      : { message: String(error) };
    return Response.json({ error: details }, { status: 500, headers: corsHeaders });
  }
});
