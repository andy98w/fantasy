import { loadLeague } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,12}$/.test(id)) return Response.json({ error: "Invalid matchup ID" }, { status: 400 });
  const { snapshot, stale } = await loadLeague();
  const headers = { "Cache-Control": "no-store" };
  if (!snapshot || stale) return Response.json({ error: "Scores temporarily unavailable" }, { status: 503, headers });
  const matchup = snapshot.matchups.find(m => m.id === Number(id) && m.period === snapshot.league.matchupPeriod);
  if (!matchup) return Response.json({ error: "Matchup unavailable" }, { status: 404, headers });
  return Response.json({
    leagueId: snapshot.league.id, season: snapshot.league.season,
    fetchedAt: snapshot.matchupSyncedAt ?? snapshot.syncedAt, matchup,
  }, { headers });
}
