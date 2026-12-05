import { handleMcpRequest } from "@/lib/mcp/http";
import { loadLeague, loadPowerHistory } from "@/lib/data";
import { loadToday } from "@/lib/nba-data";
import { nbaProviders } from "@/lib/nba-provider-data";
import { loadPlayerGames } from "@/lib/player-fallback-data";
import { auctionStore } from "@/lib/auction-store";
import { battleStore } from "@/lib/battle-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const loadBoxscore = nbaProviders.boxscore;
const loadScoreboard = nbaProviders.scoreboard;
function handle(request: Request) {
  return handleMcpRequest(request, { loadLeague, loadToday, loadBoxscore, loadPlayerGames, loadPowerHistory, loadScoreboard,
    ratings: async scope => battleStore().ratings(scope, "best"), listings: async scope => auctionStore().list(scope) });
}
export { handle as POST, handle as GET, handle as DELETE, handle as OPTIONS };
