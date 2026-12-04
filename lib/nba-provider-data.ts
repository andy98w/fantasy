import "server-only";
import { createNbaLoader } from "./nba-loader";
import { createScoreboardLoader } from "./mcp/scoreboard-loader";
import { createGameBoxscoreLoader } from "./game-boxscore-loader";
import { createApiNbaRequest, apiNbaAccount, PostgresNbaBudget, readCachedNbaGames } from "./api-nba-store";
import { createNbaProvider } from "./nba-provider";
import { loadLeague } from "./data";
function createLoaders() {
  const espnToday = createNbaLoader(), espnDay = createScoreboardLoader(), espnBox = createGameBoxscoreLoader();
  const key = process.env.API_SPORTS_KEY?.trim(), url = process.env.DATABASE_URL;
  if (!key || !url || process.env.NBA_PROVIDER !== "api-nba") return { today: espnToday, scoreboard: espnDay, boxscore: espnBox };
  const store = new PostgresNbaBudget(url, apiNbaAccount(key));
  return createNbaProvider({ api: createApiNbaRequest(key, store), cachedGames: paths => readCachedNbaGames(store, paths),
    players: async () => (await loadLeague()).snapshot?.players ?? [], espnToday, espnDay, espnBox });
}
const shared = globalThis as typeof globalThis & { nbaProviders?: ReturnType<typeof createLoaders> };
export const nbaProviders = shared.nbaProviders ??= createLoaders();
