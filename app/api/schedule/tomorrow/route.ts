import { nbaProviders } from "@/lib/nba-provider-data";
import { nbaDate, nextDate } from "@/lib/nba";
export const dynamic = "force-dynamic";
const load = nbaProviders.scoreboard;
export async function GET() {
  const day = await load(nextDate(nbaDate(new Date())));
  return Response.json(day, { headers: { "Cache-Control": "no-store" } });
}
