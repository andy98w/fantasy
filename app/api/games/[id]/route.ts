import { streamSnapshot } from "@/lib/matchup-stream";
import { boxLines } from "@/lib/nba-fallback";
import { validGameId } from "@/lib/game-boxscore";
import { loadGameBoxscore } from "@/lib/game-boxscore-data";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validGameId(id)) return Response.json({ error: "Invalid game ID" }, { status: 400 });
  try {
    const box = await loadGameBoxscore(id);
    if (new URL(request.url).searchParams.get("view") === "stream") {
      const snapshot = streamSnapshot(box, []);
      if (!snapshot.plays) snapshot.totals = boxLines(box).map(({ playerId, stats }) => ({playerId, stats}));
      return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(box, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Box score unavailable" }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "20" } });
  }
}
