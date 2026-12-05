import { apiHistory, officialHistory, historyKey, validArchive, type NbaHistory } from "./nba-history";
import type { createOfficialNba } from "./nba-official";
import type { CachedNba } from "./api-nba-store";
import type { PublicNbaStore } from "./public-nba-store";
import type { Snapshot } from "./schema";

/** One bulk season read serves all players, calibration and trade reviews. */
export function createHistoryFallback(official:ReturnType<typeof createOfficialNba>, store?:Pick<PublicNbaStore,"readResource"|"saveResource"|"save"|"claim">, api?:(path:string,ttl:number)=>Promise<CachedNba>,clock=Date.now) {
  const entries=new Map<string,{value?:NbaHistory;expires:number;pending?:Promise<NbaHistory>}>();
  return async function load(snapshot:Snapshot):Promise<NbaHistory> {
    const season=snapshot.league.season,key=historyKey(snapshot.league.id,season);
    let entry=entries.get(key);
    if(entry?.pending)return entry.pending;
    const previous=()=>{
      if(!validArchive(entry?.value,season,clock))throw new Error("Historical fallback unavailable");
      return {...entry.value,stale:entry.value.stale||clock()-Date.parse(entry.value.fetchedAt)>=6*3_600_000};
    };
    if(entry&&entry.expires>clock())return previous();
    if(!entry){entry={expires:0};entries.set(key,entry);}
    const current=entry;
    current.pending=(async()=>{
      current.expires=clock()+300_000;
      try {
        const persisted=await store?.readResource(key);
        if(validArchive(persisted,season,clock))current.value=persisted;
        if(current.value&&clock()-Date.parse(current.value.fetchedAt)<6*3_600_000&&!current.value.stale)return current.value;
        if(store&&!await store.claim(`refresh:${key}`,300_000))return previous();
        let value:NbaHistory;
        try {
          const schedule=await official.schedule();
          const params=new URLSearchParams({Counter:"0",DateFrom:"",DateTo:"",Direction:"DESC",LeagueID:"00",PlayerOrTeam:"P",Season:`${season-1}-${String(season).slice(-2)}`,SeasonType:"Regular Season",Sorter:"DATE"});
          const stats=await official.json(`https://stats.nba.com/stats/leaguegamelog?${params}`,6*3_600_000);
          value=officialHistory(stats,schedule,season,snapshot.players);
        }catch {
          if(!api)throw new Error("History fallback unavailable");
          // The shared quota/gap applies here too. A cold pair warms over two
          // refresh attempts; never bypass the reservation or issue bulk fanout.
          const games=await api(`/games?season=${season-1}`,6*3_600_000);
          const stats=await api(`/players/statistics?season=${season-1}`,6*3_600_000);
          value=apiHistory(games,stats,season,snapshot.players);
        }
        current.value=value;
        await store?.saveResource(key,value);
        await store?.save(value.games.map(g=>g.game));
        return value;
      }catch{return previous();}finally{current.pending=undefined;}
    })();
    return current.pending;
  };
}
