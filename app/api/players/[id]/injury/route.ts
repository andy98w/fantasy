import { validPlayerGamesRequest } from "@/lib/player-games";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const season = new URL(request.url).searchParams.get("season") ?? "";
  if (!validPlayerGamesRequest(id, season)) return Response.json({ error: "Invalid player or season" }, { status: 400 });
  try {
    const { loadPlayerInjury: load } = await import("@/lib/player-fallback-data");
    return Response.json(await load(id, season), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Injury report unavailable" }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "20" } });
  }
}
