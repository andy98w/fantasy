import { BOX_COLUMNS, type GameBoxscore } from "./game-boxscore";
import { normalizeBoxscore } from "./daily";
import { nbaDate, sameNbaGame, type NbaGame, type PerformanceDay, type TodayData } from "./nba";
import { nbaPollInterval } from "./nba-polling";
export type NbaSource = { name: "espn" | "nba" | "api-nba"; scoreboard: (date:string)=>Promise<PerformanceDay>; boxscore:(id:string,details?:boolean)=>Promise<GameBoxscore> };
export type GameRegistry = { read:(id:string)=>Promise<NbaGame|null>; save:(games:NbaGame[])=>Promise<void> };
const sourceOf = (id:string) => id.startsWith("nba-") ? "nba" : id.startsWith("apinba-") ? "api-nba" : "espn";
export function remapBox(box: GameBoxscore, target: NbaGame): GameBoxscore {
  if (!sameNbaGame(box.game,target)) throw new Error("Mismatched fallback fixture");
  const ids = new Map([[box.game.home.id,target.home.id],[box.game.away.id,target.away.id]]);
  return { ...box, game:{...box.game,id:target.id,home:{...box.game.home,id:target.home.id},away:{...box.game.away,id:target.away.id}},
    teams:box.teams.map(t=>({...t,id:ids.get(t.id)!})),
    shotReport:box.shotReport && {...box.shotReport,shots:box.shotReport.shots.map(s=>({...s,gameId:target.id,teamId:ids.get(s.teamId) ?? s.teamId}))},
    playByPlay:box.playByPlay && {...box.playByPlay,plays:box.playByPlay.plays.map(p=>({...p,teamId:p.teamId===null?null:ids.get(p.teamId) ?? p.teamId}))} };
}
export function boxLines(box:GameBoxscore) {
  return normalizeBoxscore({header:{id:box.game.id},boxscore:{players:box.teams.map(t=>({team:{id:t.id},statistics:[{keys:BOX_COLUMNS.map(([key])=>key),athletes:t.players.filter(p=>p.id>0).map(p=>({athlete:{id:String(p.id)},didNotPlay:p.didNotPlay,stats:BOX_COLUMNS.map(([key])=>p.stats[key]??"—")}))}]}))}},box.game);
}
/** Try providers by capability, keeping caller identities and original timestamps. */
export function createNbaFallback(sources:NbaSource[], registry?:GameRegistry, clock=Date.now) {
  const known = new Map<string,NbaGame>();
  async function remember(games:NbaGame[]) {
    games.forEach(g=>known.set(g.id,g));
    while(known.size>1500) known.delete(known.keys().next().value!);
    try { await registry?.save(games); } catch { /* A registry outage doesn't discard current data. */ }
  }
  async function scoreboard(date:string, includeBudgeted=true):Promise<PerformanceDay> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))) throw new Error("Invalid date");
    const stale:PerformanceDay[]=[];
    for(const source of sources) {
      if(!includeBudgeted&&source.name==="api-nba") continue;
      try {
        const day=await source.scoreboard(date);
        if(day.date!==date||day.status==="error") continue;
        await remember(day.games);
        if(day.status==="ready") return day;
        stale.push(day);
      } catch { /* Continue with the next independent provider. */ }
    }
    return stale.sort((a,b)=>Date.parse(b.fetchedAt??"")-Date.parse(a.fetchedAt??""))[0] ?? {date,games:[],fetchedAt:null,status:"error"};
  }
  async function boxscore(id:string,details=true):Promise<GameBoxscore> {
    if(!/^(?:\d{6,12}|apinba-[1-9]\d{0,11}|nba-\d{10})$/.test(id)) throw new Error("Invalid game ID");
    let target=known.get(id);
    if(!target) {try {target=await registry?.read(id)??undefined;} catch { /* Direct provider access remains possible. */ }}
    let native:GameBoxscore|undefined,nativeAttempted=false;
    // Old direct API-NBA/NBA links may predate the shared registry. Resolve
    // their own fixture first so richer providers can still be matched.
    if(!target&&sourceOf(id)!=="espn") {
      nativeAttempted=true;
      try {native=await sources.find(s=>s.name===sourceOf(id))?.boxscore(id,details);if(native?.game.id===id){target=native.game;await remember([target]);}}
      catch {/* The loop still tries the normal source paths. */}
    }
    const stale:GameBoxscore[]=[];
    let fresh:GameBoxscore|undefined;
    const richness=(box:GameBoxscore)=>Number(!!box.shotReport?.available)+Number(!!box.playByPlay?.available)+Number(box.teams.every(t=>t.players.every(p=>p.starterKnown!==false)));
    for(const source of sources) {
      if(fresh&&source.name==="api-nba")break; // This provider cannot enrich play/lineup detail.
      if(nativeAttempted&&!native&&source.name===sourceOf(id))continue;
      try {
        let mapped=id;
        if(source.name!==sourceOf(id)) {
          if(!target) continue;
          const day=await source.scoreboard(nbaDate(new Date(target.startsAt)));
          const matches=day.games.filter(g=>sameNbaGame(g,target!));
          if(matches.length!==1) continue;
          mapped=matches[0].id;
        }
        let box=native&&source.name===sourceOf(id)&&mapped===id?native:await source.boxscore(mapped,details);
        if(box.game.id!==mapped || (["live","final"].includes(box.game.state) && (box.teams.length!==2||box.teams.some(t=>!t.players.length)))) continue;
        if(["live","final"].includes(box.game.state)) {
          // HTTP success and populated teams do not establish usable daily stats.
          boxLines(box);
          if(box.teams.some(t=>t.players.some(p=>!p.didNotPlay&&Number(p.stats.points)>0&&!/^\d+(?::\d{2}(?:\.\d+)?)?$/.test(p.stats.minutes))))continue;
        }
        box={...box,source:box.source??source.name};
        await remember([box.game]);
        if(!target) {target=box.game;known.set(id,target);}
        if(mapped!==id) box=remapBox(box,target);
        if(!box.stale) {
          if(!details||richness(box)===3)return box;
          if(!fresh||richness(box)>richness(fresh))fresh=box;
          continue;
        }
        stale.push(box);
      } catch { /* Preserve last usable data after all fresh sources fail. */ }
    }
    if(fresh)return fresh;
    const last=stale.sort((a,b)=>Date.parse(b.fetchedAt)-Date.parse(a.fetchedAt))[0];
    if(last) return last;
    throw new Error("Box score unavailable from all providers");
  }
  async function withStats(day:PerformanceDay):Promise<PerformanceDay> {
    const scoreboardTime = day.status === "ready" ? day.fetchedAt : null;
    const games = new Map(day.games.map(game => [game.id, { ...game, clockFetchedAt: scoreboardTime }]));
    const lines: ReturnType<typeof boxLines> = [], times = day.fetchedAt ? [day.fetchedAt] : [];
    let failures=0,partial=false,stale=day.status==="stale";
    const started=day.games.filter(g=>["live","final"].includes(g.state));
    for(const game of started) {
      try {
        const box=await boxscore(game.id,false), rows=boxLines(box);
        games.set(game.id, { ...box.game, clockFetchedAt: box.stale ? null : box.fetchedAt });
        lines.push(...rows);times.push(box.fetchedAt);stale ||= box.stale;
        partial ||= box.teams.some(t=>t.players.some(p=>!p.didNotPlay&&Number.parseFloat(p.stats.minutes)>0&&!rows.some(r=>r.playerId===p.id)));
      } catch { failures++; }
    }
    return {...day,games:[...games.values()],performances:lines,fetchedAt:times.sort()[0]??null,status:day.status==="error"?"error":stale?"stale":"ready",
      boxscoreStatus:started.length&&failures===started.length?"error":failures||partial?"partial":"ready"};
  }
  let pending:Promise<TodayData>|undefined, saved:TodayData|undefined, expires=0;
  async function today():Promise<TodayData> {
    const date=nbaDate(new Date(clock()));
    if(pending) return pending;
    if(saved?.date===date&&expires>clock()) return saved;
    pending=(async()=>{
      const current=await scoreboard(date);
      let result:TodayData=current;
      if(current.games.some(g=>["live","final","suspended"].includes(g.state))) result=await withStats(current);
      else if(current.status!=="error") {
        for(let back=1;back<=14;back++) {
          const priorDate=new Date(Date.parse(`${date}T12:00:00Z`)-back*86_400_000).toISOString().slice(0,10);
          const prior=await scoreboard(priorDate,back===1);
          if(prior.status==="error") break;
          if(prior.games.some(g=>["live","final","suspended"].includes(g.state))) { result={...current,performerDay:await withStats(prior)};break; }
        }
      }
      // Failed refreshes may retain a same-day result, never invent fresh timestamps.
      if(result.status==="error" && saved?.date===date && saved.fetchedAt && clock()-Date.parse(saved.fetchedAt)<900_000) result={...saved,status:"stale"};
      saved=result; expires=clock()+Math.min(nbaPollInterval(result,clock()),result.performerDay?nbaPollInterval(result.performerDay,clock()):Infinity);
      return result;
    })();
    try{return await pending;}finally{pending=undefined;}
  }
  return {scoreboard,boxscore,today,remember};
}
