// Madridistas World — API-Football squad and season statistics sync.
// Keeps the existing football-data.org match/standings integration untouched.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
};

const API_BASE = "https://v3.football.api-sports.io";
const REAL_MADRID_ID = 541;
const LA_LIGA_ID = 140;
const SEASON = 2026;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function apiGet(path: string, apiKey: string) {
  // Free plans have per-minute limits. Retry rate-limit responses with a pause.
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(API_BASE + path, {
      headers: { "x-apisports-key": apiKey },
    });
    const body = await response.json();
    const errors = JSON.stringify(body.errors || body);
    const rateLimited = response.status === 429 || /request limit|too many requests|rate limit/i.test(errors);
    if (rateLimited && attempt < 2) {
      await sleep(6500 * (attempt + 1));
      continue;
    }
    const hasApiErrors = Array.isArray(body.errors)
      ? body.errors.length > 0
      : !!body.errors && typeof body.errors === "object"
        ? Object.keys(body.errors).length > 0
        : !!body.errors;
    if (!response.ok || hasApiErrors) {
      throw new Error("API-Football " + path + " failed: " + errors);
    }
    return body;
  }
  throw new Error("API-Football rate limit: retry attempts exhausted for " + path);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "POST required" }, { status: 405, headers: corsHeaders });

  const expectedToken = Deno.env.get("MW_SYNC_TOKEN");
  const suppliedToken = req.headers.get("x-sync-token");
  if (!expectedToken || !suppliedToken || suppliedToken !== expectedToken) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  const apiKey = Deno.env.get("API_FOOTBALL_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!apiKey || !supabaseUrl || !serviceKey) {
    return Response.json({ error: "Missing server environment configuration" }, { status: 500, headers: corsHeaders });
  }

  try {
    // Current squad: one request, refreshed only when this function is invoked.
    const squadBody = await apiGet("/players/squads?team=" + REAL_MADRID_ID, apiKey);
    const squad = squadBody.response?.[0];
    const squadPlayers = Array.isArray(squad?.players) ? squad.players : [];
    if (!squadPlayers.length) {
      return Response.json({
        error: "API-Football returned no squad players. Check plan access and team ID.",
        team_response_count: Array.isArray(squadBody.response) ? squadBody.response.length : 0,
        api_errors: squadBody.errors || null,
      }, { status: 502, headers: corsHeaders });
    }

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    // The squad endpoint omits several profile fields. Fetch missing player profiles
    // individually, but only once: already populated profiles are reused on later syncs.
    const { data: existingRows, error: existingError } = await db
      .from("mw_players")
      .select("api_player_id,nationality,height,weight,profile_checked_at");
    if (existingError) throw existingError;
    const existingById = new Map<number, any>(
      (existingRows || []).map((row: any) => [Number(row.api_player_id), row]),
    );
    // Process only eight unattempted/incomplete profiles per run.
    // The marker prevents repeated requests for the same players on subsequent runs.
    const profileIds = squadPlayers
      .map((p: any) => Number(p.id))
      .filter((id: number) => {
        const old = existingById.get(id);
        return !old || ((!old.nationality || !old.height || !old.weight) && !old.profile_checked_at);
      })
      .slice(0, 8);

    const fetchedProfiles = new Map<number, any>();
    let profileRequests = 0;
    let profileErrors = 0;
    for (const id of profileIds) {
      try {
        const body = await apiGet("/players/profiles?player=" + id, apiKey);
        const raw = Array.isArray(body.response) ? body.response[0] : null;
        const profile = raw?.player || raw;
        if (profile && Number(profile.id) === id) fetchedProfiles.set(id, profile);
        profileRequests++;
      } catch (_error) {
        profileErrors++;
      }
      // Mark attempted even when the provider has no profile for this player.
      await db.from("mw_players").update({ profile_checked_at: new Date().toISOString() }).eq("api_player_id", id);
      await sleep(6500);
    }

    // Season statistics: request all pages reported by the provider, capped to protect the daily quota.
    const statRows: any[] = [];
    let page = 1;
    let totalPages = 1;
    let statsApiResults: number | null = null;
    let statsApiErrors: any = null;
    let statsPaging: any = null;
    do {
      const statsBody = await apiGet(
        "/players?team=" + REAL_MADRID_ID + "&league=" + LA_LIGA_ID + "&season=" + SEASON + "&page=" + page,
        apiKey,
      );
      statRows.push(...(Array.isArray(statsBody.response) ? statsBody.response : []));
      if (page === 1) {
        statsApiResults = Number.isFinite(Number(statsBody.results)) ? Number(statsBody.results) : null;
        statsApiErrors = statsBody.errors ?? null;
        statsPaging = statsBody.paging ?? null;
      }
      totalPages = Number(statsBody.paging?.total || 1);
      page++;
    } while (page <= totalPages && page <= 4);

    const statsById = new Map<number, any>();
    const profilesById = new Map<number, any>();
    for (const item of statRows) {
      const playerId = Number(item.player?.id);
      if (playerId) {
        profilesById.set(playerId, item.player || {});
        if (Array.isArray(item.statistics) && item.statistics.length) {
          statsById.set(playerId, item.statistics[0]);
        }
      }
    }

    const now = new Date().toISOString();
    const rows = squadPlayers.map((p: any) => {
      const id = Number(p.id);
      const profile = { ...(profilesById.get(id) || {}), ...(fetchedProfiles.get(id) || {}) };
      const existing = existingById.get(id) || {};
      const stats = statsById.get(id) || {};
      const games = stats.games || {};
      const goals = stats.goals || {};
      const ratingValue = games.rating ? Number(games.rating) : null;
      return {
        api_player_id: id,
        name: p.name || "Unknown player",
        firstname: profile.firstname || null,
        lastname: profile.lastname || null,
        age: profile.age ?? p.age ?? null,
        nationality: profile.nationality || existing.nationality || null,
        height: profile.height || existing.height || null,
        weight: profile.weight || existing.weight || null,
        shirt_number: p.number ?? null,
        position: p.position || null,
        photo: profile.photo || p.photo || (id ? "https://media.api-sports.io/football/players/" + id + ".png" : null),
        appearances: Number(games.appearances || 0),
        goals: Number(goals.total || 0),
        assists: Number(goals.assists || 0),
        rating: Number.isFinite(ratingValue) ? ratingValue : null,
        is_current: true,
        updated_at: now,
      };
    }).filter((p: any) => p.api_player_id > 0);

    const { error } = await db.from("mw_players").upsert(rows, { onConflict: "api_player_id" });
    if (error) throw error;

    return Response.json({
      ok: true,
      provider: "API-Football",
      team: squad.team?.name || "Real Madrid",
      team_id: REAL_MADRID_ID,
      league_id: LA_LIGA_ID,
      season: SEASON + "/" + (SEASON + 1),
      squad_players: squadPlayers.length,
      statistics_records: statRows.length,
      stats_api_results: statsApiResults,
      stats_api_errors: statsApiErrors,
      stats_paging: statsPaging,
      stats_endpoint: "/players?team=" + REAL_MADRID_ID + "&league=" + LA_LIGA_ID + "&season=" + SEASON,
      players_synced: rows.length,
      stats_pages_requested: Math.min(totalPages, 4),
      profile_requests: profileRequests,
      profile_errors: profileErrors,
      profiles_remaining: Math.max(0, squadPlayers.filter((p: any) => {
        const old = existingById.get(Number(p.id));
        return old && (!old.nationality || !old.height || !old.weight) && !old.profile_checked_at;
      }).length - profileIds.length),
      synced_at: now,
    }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }, { status: 502, headers: corsHeaders });
  }
});
