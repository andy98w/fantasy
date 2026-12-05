import "server-only";
import { after } from "next/server";
import { createNbaLoader } from "./nba-loader";
import { createScoreboardLoader } from "./mcp/scoreboard-loader";
import { createGameBoxscoreLoader } from "./game-boxscore-loader";
import { createApiNbaRequest, apiNbaAccount, PostgresNbaBudget, readCachedNbaGames } from "./api-nba-store";
import { createNbaProvider } from "./nba-provider";
import { loadLeague } from "./data";
import { createOfficialNba } from "./nba-official";
import { createNbaFallback, type NbaSource } from "./nba-fallback";
import { PublicNbaStore } from "./public-nba-store";
import { createHistoryFallback } from "./nba-history-loader";
function createLoaders() {
  const espnToday = createNbaLoader(), espnDay = createScoreboardLoader(), espnBox = createGameBoxscoreLoader();
  const key = process.env.API_SPORTS_KEY?.trim(), url = process.env.DATABASE_URL;
  const players = async () => (await loadLeague()).snapshot?.players ?? [];
  const official = createOfficialNba(players), registry = url ? new PublicNbaStore(url) : undefined;
  const store = key && url ? new PostgresNbaBudget(url, apiNbaAccount(key)) : undefined;
  const api = key && store ? createApiNbaRequest(key, store) : undefined;
  const sources:NbaSource[]=[{name:"espn",scoreboard:espnDay,boxscore:espnBox},{name:"nba",scoreboard:official.scoreboard,boxscore:official.boxscore}];
  if(api && store) {
    const provider=createNbaProvider({api,cachedGames:paths=>readCachedNbaGames(store,paths),players,espnToday,espnDay,espnBox});
    sources.push({name:"api-nba",scoreboard:provider.scoreboard,boxscore:provider.boxscore});
  }
  const fallback=createNbaFallback(sources,registry),history=createHistoryFallback(official,registry,api);
  return {...fallback,history,today:async()=>{
    const result=await fallback.today();
    const snapshot=(await loadLeague()).snapshot;
    if(snapshot?.mode==="live"&&(!snapshot.dailyCalibration||result.games.some(g=>g.id.startsWith("apinba-")||g.id.startsWith("nba-")))) {
      after(async()=>{try {await history(snapshot);}catch{/* Optional history must not discard scores. */}});
    }
    return result;
  }};
}
const shared = globalThis as typeof globalThis & { nbaProviders?: ReturnType<typeof createLoaders> };
export const nbaProviders = shared.nbaProviders ??= createLoaders();
