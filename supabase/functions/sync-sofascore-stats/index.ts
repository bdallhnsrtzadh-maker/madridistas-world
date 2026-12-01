// Madridistas World — sync Real Madrid player season statistics from SofaScore via Crawlora.
// API keys stay server-side in Supabase Edge Function secrets.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
};

const BASE = "https://api.crawlora.net/api/v1";

async function crawlora(path: string, key: string) {
  const response = await fetch(BASE + path, {
    headers: { "x-api-key": key },
  });
  const body = await response.json();
  if (!response.ok || (body.code && body.code >= 400)) {
    throw new Error("Crawlora " + path + " failed (" + response.status + "): " + JSON.stringify(body));
  }
  return body?.data ?? body;
}

function normalizeName(value: unknown): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "POST required" }, { status: 405, headers: corsHeaders });

  const expectedToken = Deno.env.get("MW_SYNC_TOKEN");
  if (!expectedToken || req.headers.get("x-sync-token") !== expectedToken) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  const crawloraKey = Deno.env.get("CRAWLORA_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!crawloraKey || !supabaseUrl || !serviceKey) {
    return Response.json({ error: "Missing server configuration. Check CRAWLORA_API_KEY and Supabase service credentials." }, { status: 500, headers: corsHeaders });
  }

  try {
    // Resolve the Real Madrid SofaScore team id instead of relying on a hard-coded id.
    const search = await crawlora("/sofascore/search?q=Real%20Madrid", crawloraKey);
    const candidates = Array.isArray(search.results) ? search.results : [];
    const team = candidates.find((item: any) =>
      item.type === "team" &&
      normalizeName(item.name) === "realmadrid" &&
      String(item.sport || "").toLowerCase() === "football"
    );
    if (!team?.id) {
      return Response.json({
        ok: false,
        step: "team_search",
        error: "Could not identify the exact Real Madrid football team in SofaScore search results.",
        candidates: candidates.filter((item: any) => item.type === "team").slice(0, 8).map((item: any) => ({
          id: item.id, name: item.name, sport: item.sport, country: item.country
        }))
      }, { status: 502, headers: corsHeaders });
    }

    // Discover the competition and current 2026/27 season ids supported for player stats.
    const seasonsData = await crawlora(
      "/sofascore/team-player-statistics-seasons?id=" + encodeURIComponent(String(team.id)),
      crawloraKey
    );
    const tournaments = Array.isArray(seasonsData.tournaments) ? seasonsData.tournaments : [];
    const laLiga = tournaments.find((t: any) =>
      /laliga|la liga|primera division/i.test(String(t.name || "")) &&
      /spain/i.test(String(t.category || ""))
    ) || tournaments.find((t: any) => /laliga|la liga|primera division/i.test(String(t.name || "")));

    if (!laLiga?.unique_tournament_id || !Array.isArray(laLiga.seasons)) {
      return Response.json({
        ok: false,
        step: "season_discovery",
        error: "SofaScore did not list a La Liga player-statistics season for this team.",
        team: { id: team.id, name: team.name },
        available_tournaments: tournaments.map((t: any) => ({
          name: t.name, category: t.category, unique_tournament_id: t.unique_tournament_id,
          seasons: t.seasons
        }))
      }, { status: 404, headers: corsHeaders });
    }

    const season = laLiga.seasons.find((s: any) =>
      /26\/27|2026\/2027|2026-2027/i.test(String(s.year || "") + " " + String(s.name || ""))
    );
    if (!season?.id) {
      return Response.json({
        ok: false,
        step: "season_discovery",
        error: "La Liga was found, but SofaScore has not listed the 2026/27 player-statistics season yet.",
        team: { id: team.id, name: team.name },
        tournament: laLiga.name,
        available_seasons: laLiga.seasons
      }, { status: 404, headers: corsHeaders });
    }

    const statsData = await crawlora(
      "/sofascore/team-player-statistics?id=" + encodeURIComponent(String(team.id)) +
      "&tournament_id=" + encodeURIComponent(String(laLiga.unique_tournament_id)) +
      "&season=" + encodeURIComponent(String(season.id)) + "&type=overall",
      crawloraKey
    );
    const statsPlayers = Array.isArray(statsData.players) ? statsData.players : [];
    if (!statsPlayers.length) {
      return Response.json({ ok: false, step: "statistics", error: "The statistics endpoint returned no player records.", team_id: team.id, season: season.name }, { status: 502, headers: corsHeaders });
    }

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: currentPlayers, error: dbError } = await db
      .from("mw_players")
      .select("api_player_id,name,is_current")
      .eq("is_current", true);
    if (dbError) throw dbError;

    const byName = new Map<string, any>();
    for (const player of currentPlayers || []) {
      const key = normalizeName(player.name);
      if (key) byName.set(key, player);
    }

    // SofaScore often uses full names while API-Football squad names can be
    // abbreviated (for example "T. Alexander-Arnold"). If exact matching fails,
    // use a unique surname match only; never guess when more than one player fits.
    function findSquadPlayer(sourceName: unknown) {
      const sourceKey = normalizeName(sourceName);
      const exact = byName.get(sourceKey);
      if (exact) return exact;

      const sourceParts = String(sourceName || "")
        .normalize("NFD")
        .replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
      const surname = sourceParts[sourceParts.length - 1] || "";
      if (surname.length < 4) return null;

      const matches = (currentPlayers || []).filter((player: any) =>
        normalizeName(player.name).endsWith(surname)
      );
      return matches.length === 1 ? matches[0] : null;
    }

    const metricMap: Record<string, string> = {
      appearances: "appearances",
      minutes_played: "minutes_played",
      goals: "goals",
      assists: "assists",
      rating: "rating",
      expected_goals: "expected_goals",
      total_shots: "total_shots",
      accurate_passes_percentage: "accurate_passes_percentage",
      tackles: "tackles",
      big_chances_created: "big_chances_created",
    };

    let updated = 0;
    const unmatched: string[] = [];
    const errors: string[] = [];
    const now = new Date().toISOString();

    for (const item of statsPlayers) {
      const sourcePlayer = item?.player || {};
      const target = findSquadPlayer(sourcePlayer.name);
      if (!target) {
        unmatched.push(String(sourcePlayer.name || "Unknown"));
        continue;
      }

      const sourceStats = item?.statistics || {};
      const patch: Record<string, any> = {
        season_stats_source: "SofaScore via Crawlora",
        season_stats_updated_at: now,
        updated_at: now,
      };
      for (const [sourceKey, dbKey] of Object.entries(metricMap)) {
        if (sourceStats[sourceKey] !== undefined && sourceStats[sourceKey] !== null) {
          patch[dbKey] = sourceStats[sourceKey];
        }
      }

      const { error } = await db.from("mw_players").update(patch).eq("api_player_id", target.api_player_id);
      if (error) errors.push(String(sourcePlayer.name) + ": " + error.message);
      else updated++;
    }

    return Response.json({
      ok: errors.length === 0,
      provider: "SofaScore via Crawlora",
      team: team.name,
      team_id: team.id,
      competition: laLiga.name,
      tournament_id: laLiga.unique_tournament_id,
      season: season.name,
      season_id: season.id,
      records_received: statsPlayers.length,
      real_madrid_players_updated: updated,
      unmatched_names: unmatched,
      update_errors: errors,
      synced_at: now,
    }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }, { status: 502, headers: corsHeaders });
  }
});
