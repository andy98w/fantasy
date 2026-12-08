import "server-only";
import { createCbsInjuryLoader } from "./cbs-injuries";
import { createPlayerGamesLoader, validPlayerGamesRequest, type PlayerGames } from "./player-games";
import { createInjuryLoader, type PlayerInjury } from "./player-injury";
import { nbaProviders } from "./nba-provider-data";
import { historyPlayer } from "./nba-history";
import { loadLeague } from "./data";
const shared=globalThis as typeof globalThis & {cbsInjury?:ReturnType<typeof createCbsInjuryLoader>;primaryPlayerGames?:ReturnType<typeof createPlayerGamesLoader>;primaryPlayerInjury?:ReturnType<typeof createInjuryLoader>};
const primaryGames=shared.primaryPlayerGames??=createPlayerGamesLoader(),primaryInjury=shared.primaryPlayerInjury??=createInjuryLoader();
export async function loadPlayerGames(id:string,season:string):Promise<PlayerGames> {
  if(!validPlayerGamesRequest(id,season))throw new Error("Invalid player or season");
  const snapshot=(await loadLeague()).snapshot,player=snapshot?.players.find(p=>p.id===Number(id));
  let saved:PlayerGames|undefined;
  try {
    saved=await primaryGames(id,season);
    await nbaProviders.remember(saved.games.map(g=>g.game));
    if(!saved.stale && (saved.games.length>0 || player?.gamesPlayed===0))return saved;
    if(!saved.games.length && player?.gamesPlayed!==0)saved=undefined;
  }catch{/* Try the shared historical archive. */}
  try {
    if(!snapshot||snapshot.league.season!==Number(season)||!player)throw new Error("Unknown player season");
    return historyPlayer(await nbaProviders.history(snapshot),player.id,player.gamesPlayed);
  }catch{if(saved)return saved;throw new Error("Game history unavailable from all providers");}
}
const cbsInjury = shared.cbsInjury ??= createCbsInjuryLoader();
export async function loadPlayerInjury(id:string,season:string):Promise<PlayerInjury> {
  if(!validPlayerGamesRequest(id,season))throw new Error("Invalid player or season");
  let saved:PlayerInjury|undefined;
  try {saved=await primaryInjury(id,season);if(!saved.stale && saved.report && (saved.report.summary || saved.report.report || saved.report.estimatedReturn))return saved;}catch{/* Roster status and collected news remain available. */}
  const snapshot=(await loadLeague()).snapshot,player=snapshot?.players.find(p=>p.id===Number(id));
  if(!snapshot||!player||snapshot.league.season!==Number(season)||Date.now()-Date.parse(snapshot.syncedAt)>=86_400_000){if(saved)return saved;throw new Error("Injury report unavailable");}
  const backup = await cbsInjury(player, Number(season), snapshot.players);
  if (backup && (!backup.stale || !saved?.report)) return backup;
  if (saved?.report || saved && !saved.stale) return saved;
  if (backup) return backup;
  if (player.status === "ACTIVE") return { report: null, fetchedAt: snapshot.syncedAt, stale: Date.now()-Date.parse(snapshot.syncedAt)>=900_000 };
  const news=snapshot.news.filter(n=>n.playerIds.includes(player.id)&&/injur|ruled out|return|questionable|doubtful|sidelined|available|good to go/i.test(n.title))
    .filter(n=>n.publishedAt&&Date.now()-Date.parse(n.publishedAt)<7*86_400_000).sort((a,b)=>(b.publishedAt??"").localeCompare(a.publishedAt??""))[0];
  return {fetchedAt:snapshot.syncedAt,stale:Date.now()-Date.parse(snapshot.syncedAt)>=900_000,limited:true,
    report:{playerId:player.id,status:player.status,injury:null,estimatedReturn:null,reportedAt:news?.publishedAt??snapshot.syncedAt,
      summary:news?.title??"",report:"",reevaluation:false,source:news?.source??"ESPN fantasy roster",url:news?.url??`https://www.espn.com/nba/player/_/id/${player.id}`}};
}
