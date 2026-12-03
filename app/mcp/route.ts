import { handleMcpRequest } from "@/lib/mcp/http";
import { loadLeague, loadPowerHistory } from "@/lib/data";
import { loadToday } from "@/lib/nba-data";
import { nbaProviders } from "@/lib/nba-provider-data";
import { createPlayerGamesLoader } from "@/lib/player-games";
import { auctionStore } from "@/lib/auction-store";
import { battleStore } from "@/lib/battle-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const shared = globalThis as typeof globalThis & { playerGamesLoader?: ReturnType<typeof createPlayerGamesLoader> };
const loadBoxscore = nbaProviders.boxscore;
const loadPlayerGames = shared.playerGamesLoader ??= createPlayerGamesLoader();
const loadScoreboard = nbaProviders.scoreboard;
function handle(request: Request) {
  return handleMcpRequest(request, { loadLeague, loadToday, loadBoxscore, loadPlayerGames, loadPowerHistory, loadScoreboard,
    ratings: async scope => battleStore().ratings(scope, "best"), listings: async scope => auctionStore().list(scope) });
}
export { handle as POST, handle as GET, handle as DELETE, handle as OPTIONS };
