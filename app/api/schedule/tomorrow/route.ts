import { createScoreboardLoader } from "@/lib/mcp/scoreboard-loader";
import { nbaDate, nextDate } from "@/lib/nba";
export const dynamic = "force-dynamic";
const shared = globalThis as typeof globalThis & { scoreboardLoader?: ReturnType<typeof createScoreboardLoader> };
const load = shared.scoreboardLoader ??= createScoreboardLoader();
export async function GET() {
  const day = await load(nextDate(nbaDate(new Date())));
  return Response.json(day, { headers: { "Cache-Control": "no-store" } });
}
