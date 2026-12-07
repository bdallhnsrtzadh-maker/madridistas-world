// Madridistas World match centre powered by SofaScore via Crawlora.
// Uses the existing CRAWLORA_API_KEY secret; no API-Football season restriction.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BASE = "https://api.crawlora.net/api/v1";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function crawlora(path: string, key: string, allow404 = false) {
  const response = await fetch(BASE + path, { headers: { "x-api-key": key } });
  const body = await response.json().catch(() => ({}));
  if (response.status === 404 && allow404) return null;
  if (!response.ok || (body?.code && body.code >= 400)) {
    throw new Error("Crawlora " + path + " failed (" + response.status + "): " + JSON.stringify(body).slice(0, 400));
  }
  return body?.data ?? body;
}

function norm(value: unknown): string {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}
function opponentMatches(a: unknown, b: unknown): boolean {
  const x = norm(a), y = norm(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
function statusCode(status: any): string {
  const type = String(status?.type || "").toLowerCase();
  const desc = String(status?.description || "").toLowerCase();
  if (type === "finished") return "FT";
  if (type === "notstarted") return "NS";
  if (desc.includes("half-time") || desc.includes("halftime")) return "HT";
  if (desc.includes("second half")) return "2H";
  if (desc.includes("first half")) return "1H";
  if (desc.includes("extra time")) return "ET";
  if (type === "inprogress") return "LIVE";
  if (desc.includes("postpon")) return "PST";
  if (desc.includes("cancel")) return "CANC";
  return "NS";
}
function mapLineupSide(side: any, team: any) {
  const players = Array.isArray(side?.players) ? side.players : [];
  const toPlayer = (entry: any) => ({
    player: {
      id: entry?.player?.id ?? null,
      name: entry?.player?.name || entry?.player?.short_name || "Unknown",
      number: entry?.player?.jersey_number ?? entry?.jersey_number ?? null,
      pos: entry?.player?.position ?? entry?.position ?? null,
    },
  });
  return {
    team: { id: team?.id ?? null, name: team?.name || "Team" },
    formation: side?.formation || "",
    startXI: players.filter((p: any) => !p.substitute).map(toPlayer),
    substitutes: players.filter((p: any) => !!p.substitute).map(toPlayer),
    coach: { name: side?.manager?.name || "" },
  };
}
function mapIncidents(items: any[]) {
  return items.map((item: any) => {
    const rawType = String(item?.type || "").toLowerCase();
    const type = rawType === "substitution" ? "subst"
      : rawType === "goal" ? "goal"
      : rawType === "card" ? "card"
      : rawType.includes("var") ? "var" : rawType;
    const playerName = typeof item?.player === "string"
      ? item.player
      : item?.player?.name || item?.player_in || item?.player_out || "";
    const assistName = typeof item?.assist === "string"
      ? item.assist : item?.assist?.name || "";
    return {
      type,
      detail: item?.card_color ? String(item.card_color) + " card" : rawType,
      time: { elapsed: item?.time ?? item?.minute ?? null, extra: item?.added_time ?? null },
      player: { name: playerName },
      assist: { name: assistName },
      comments: item?.text || (rawType === "substitution"
        ? [item?.player_out, item?.player_in].filter(Boolean).join(" → ")
        : ""),
    };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  const crawloraKey = Deno.env.get("CRAWLORA_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!crawloraKey || !supabaseUrl || !serviceKey) {
    return json({ error: "Missing server configuration. Check CRAWLORA_API_KEY and Supabase service credentials." }, 500);
  }

  try {
    const body = await req.json();
    const matchId = Number(body?.match_id);
    if (!Number.isInteger(matchId) || matchId <= 0) return json({ error: "A valid match_id is required" }, 400);

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: match, error: readError } = await db.from("mw_matches")
      .select("id,opponent,competition,kickoff_at,official_lineups,lineups_checked_at,lineups_status,live_fixture,live_events,live_checked_at")
      .eq("id", matchId).single();
    if (readError || !match) return json({ error: "Match not found", details: readError?.message }, 404);

    const now = Date.now();
    const kickoff = new Date(match.kickoff_at).getTime();
    const cachedEventId = Number(match.live_fixture?.fixture?.id) || 0;
    const cachedStatus = String(match.live_fixture?.fixture?.status?.short || "");
    const isLiveCached = ["1H", "HT", "2H", "ET", "BT", "P", "LIVE"].includes(cachedStatus);
    const liveAge = match.live_checked_at ? now - new Date(match.live_checked_at).getTime() : Infinity;
    const lineupAge = match.lineups_checked_at ? now - new Date(match.lineups_checked_at).getTime() : Infinity;
    const canHaveLineup = now >= kickoff - 3 * 60 * 60 * 1000;
    const lineupNeedsRefresh = canHaveLineup && lineupAge >= 15 * 60 * 1000;
    const cacheWindow = isLiveCached || now >= kickoff ? 25000 : 3 * 60 * 1000;

    if (cachedEventId && liveAge < cacheWindow && !lineupNeedsRefresh) {
      return json({
        ok: true, cached: true, status: match.lineups_status || "pending",
        lineups: match.official_lineups || [], fixture: match.live_fixture,
        events: match.live_events || [], checked_at: match.live_checked_at,
      });
    }

    // Discover the matching SofaScore event once, then retain its id in live_fixture.
    let eventId = cachedEventId;
    let eventSummary: any = null;
    if (!eventId) {
      const [nextData, lastData] = await Promise.all([
        crawlora("/sofascore/team-events?id=2829&direction=next&page=0", crawloraKey),
        crawlora("/sofascore/team-events?id=2829&direction=last&page=0", crawloraKey),
      ]);
      const candidates = [
        ...(Array.isArray(nextData?.events) ? nextData.events : []),
        ...(Array.isArray(lastData?.events) ? lastData.events : []),
      ];
      const matching = candidates
        .filter((e: any) => Number(e?.home_team?.id) === 2829 || Number(e?.away_team?.id) === 2829)
        .filter((e: any) => opponentMatches(
          Number(e?.home_team?.id) === 2829 ? e?.away_team?.name : e?.home_team?.name,
          match.opponent,
        ))
        .map((e: any) => ({
          event: e,
          delta: Math.abs(new Date(e.start_time || (Number(e.start_timestamp) * 1000)).getTime() - kickoff),
        }))
        .filter((x: any) => x.delta <= 36 * 60 * 60 * 1000)
        .sort((a: any, b: any) => a.delta - b.delta);
      eventSummary = matching[0]?.event || null;
      eventId = Number(eventSummary?.id) || 0;
    }

    if (!eventId) {
      const checkedAt = new Date().toISOString();
      await db.from("mw_matches").update({
        lineups_checked_at: checkedAt,
        lineups_status: "fixture_not_found",
        live_checked_at: checkedAt,
      }).eq("id", matchId);
      return json({
        ok: true, status: "fixture_not_found", lineups: [], events: [],
        message: "Matching Real Madrid fixture was not found in SofaScore team events.",
      });
    }

    const shouldRefreshLive = liveAge >= (isLiveCached ? 25000 : 3 * 60 * 1000) || !match.live_fixture;
    let event = eventSummary;
    if (shouldRefreshLive || !event) {
      const eventData = await crawlora("/sofascore/event?id=" + eventId, crawloraKey);
      event = eventData?.event || eventData;
    }

    const home = event?.home_team || eventSummary?.home_team || {};
    const away = event?.away_team || eventSummary?.away_team || {};
    const homeScore = event?.home_score?.current ?? eventSummary?.home_score?.current ?? null;
    const awayScore = event?.away_score?.current ?? eventSummary?.away_score?.current ?? null;
    const short = statusCode(event?.status || eventSummary?.status);
    const isLive = ["1H", "HT", "2H", "ET", "BT", "P", "LIVE"].includes(short);
    const finished = short === "FT";

    let lineups: any[] = Array.isArray(match.official_lineups) ? match.official_lineups : [];
    let checkedAt = match.lineups_checked_at;
    let lineupStatus = match.lineups_status || "pending";
    if (lineupAge >= 15 * 60 * 1000 && canHaveLineup) {
      const lineupData = await crawlora("/sofascore/event-lineups?id=" + eventId, crawloraKey, true);
      const confirmed = lineupData?.confirmed;
      if (lineupData && lineupData.home && lineupData.away &&
          (confirmed === true || confirmed === undefined)) {
        lineups = [
          mapLineupSide(lineupData.home, home),
          mapLineupSide(lineupData.away, away),
        ];
        lineupStatus = lineups.every((x: any) => x.startXI.length > 0) ? "available" : "pending";
      } else {
        lineups = [];
        lineupStatus = "pending";
      }
      checkedAt = new Date().toISOString();
    }

    let incidents: any[] = Array.isArray(match.live_events) ? match.live_events : [];
    if (shouldRefreshLive || !Array.isArray(match.live_events)) {
      const incidentData = await crawlora("/sofascore/event-incidents?id=" + eventId, crawloraKey, true);
      incidents = Array.isArray(incidentData?.incidents) ? mapIncidents(incidentData.incidents) : [];
    }

    const normalizedFixture = {
      fixture: {
        id: eventId,
        date: event?.start_time || eventSummary?.start_time || match.kickoff_at,
        status: { short, long: event?.status?.description || eventSummary?.status?.description || "Status unavailable", elapsed: null, extra: null },
      },
      teams: { home: { id: home.id, name: home.name }, away: { id: away.id, name: away.name } },
      goals: { home: homeScore, away: awayScore },
    };

    const matchState = finished ? "finished" : isLive ? "live"
      : ["PST", "CANC", "SUSP", "ABD"].includes(short) ? "postponed" : "scheduled";
    const madridHome = Number(home.id) === 2829;
    const syncedAt = new Date().toISOString();
    const update: Record<string, unknown> = {
      live_fixture: normalizedFixture,
      live_events: incidents,
      live_checked_at: syncedAt,
      status: matchState,
      real_goals: homeScore === null || awayScore === null ? null : (madridHome ? homeScore : awayScore),
      opponent_goals: homeScore === null || awayScore === null ? null : (madridHome ? awayScore : homeScore),
    };
    if (lineupAge >= 15 * 60 * 1000 && canHaveLineup) {
      update.official_lineups = lineups;
      update.lineups_checked_at = checkedAt;
      update.lineups_status = lineupStatus;
    }

    const { error: saveError } = await db.from("mw_matches").update(update).eq("id", matchId);
    if (saveError) return json({ error: "Could not cache match centre data", details: saveError.message }, 500);

    return json({
      ok: true, status: lineupStatus, lineups, fixture: normalizedFixture,
      events: incidents, checked_at: syncedAt, is_live: isLive, is_finished: finished,
      provider: "SofaScore via Crawlora",
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 502);
  }
});
