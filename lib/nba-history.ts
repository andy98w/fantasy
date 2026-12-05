import { z } from "zod";
import { apiNbaBox, apiNbaGames, type PlayerIdentity } from "./api-nba";
import type { CachedNba } from "./api-nba-store";
import { nbaAbbrev, nbaDate, type NbaGame } from "./nba";
import type { DailyLine } from "./daily";
import type { PlayerGames } from "./player-games";
import type { PublicJson } from "./public-json";

export type HistoryGame = { game:NbaGame; lines:DailyLine[]; display:Record<string,Record<string,string>>; complete:boolean };
export type NbaHistory = { version:1; season:number; source:string; fetchedAt:string; stale:boolean; games:HistoryGame[] };
const key=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
function historicalPlayers(players:PlayerIdentity[],names:{name:string;team:string}[]) {
  // A unique complete name can follow a player after an NBA trade. Abbreviated
  // names still use the adapter's stricter current-team rule.
  return [...players,...names.flatMap(n=>{
    const matches=players.filter(p=>key(p.name)===key(n.name));
    return matches.length===1?[{...matches[0],nbaTeam:n.team}]:[];
  })].filter((p,i,all)=>all.findIndex(x=>x.id===p.id&&x.nbaTeam===p.nbaTeam)===i);
}
function reconcile(g:NbaGame, rows:{team:string;points:number}[]) {
  return [g.home,g.away].every(t=>t.score!==null&&rows.some(r=>r.team===t.abbrev)&&rows.filter(r=>r.team===t.abbrev).reduce((n,r)=>n+r.points,0)===t.score);
}
export function apiHistory(schedule:CachedNba,statistics:CachedNba,season:number,players:PlayerIdentity[]):NbaHistory {
  const metadata=z.array(z.object({id:z.number(),season:z.number(),stage:z.number(),league:z.string()})).parse(schedule.rows);
  if(new Set(metadata.map(g=>g.id)).size!==metadata.length)throw new Error("Duplicate history fixtures");
  const regular=new Set(metadata.filter(g=>g.season===season-1&&g.stage===2&&g.league==="standard").map(g=>`apinba-${g.id}`));
  if(!regular.size)throw new Error("Regular-season history unavailable");
  const rows=z.array(z.object({game:z.object({id:z.number()}).passthrough(),player:z.object({firstname:z.string(),lastname:z.string()}).passthrough(),team:z.object({code:z.string()}).passthrough(),points:z.number().nullable()}).passthrough()).parse(statistics.rows);
  const games=apiNbaGames(schedule.rows).filter(g=>regular.has(g.id)&&(g.state==="final" || ["scheduled","live","suspended","delayed","unknown"].includes(g.state)&&Date.parse(g.startsAt)<Date.parse(schedule.fetchedAt)-6*3_600_000)).map((game):HistoryGame=>{
    if(game.state!=="final")return {game,lines:[],display:{},complete:false};
    const own=rows.filter(r=>`apinba-${r.game.id}`===game.id);
    try {
      const identities=historicalPlayers(players,own.map(r=>({name:`${r.player.firstname} ${r.player.lastname}`,team:nbaAbbrev(r.team.code)})));
      const result=apiNbaBox(own,game,identities,[schedule.fetchedAt,statistics.fetchedAt].sort()[0]);
      const complete=!result.partial && reconcile(game,own.filter(r=>r.points!==null).map(r=>({team:nbaAbbrev(r.team.code),points:r.points!}))) && own.every(r=>r.points!==null);
      return {game,lines:result.lines,display:Object.fromEntries(result.box.teams.flatMap(t=>t.players.filter(p=>p.id>0).map(p=>[String(p.id),{...p.stats,team:t.id===game.home.id?game.home.abbrev:game.away.abbrev}]))),complete};
    }catch{return {game,lines:[],display:{},complete:false};}
  });
  if(!games.some(g=>g.complete))throw new Error("No complete historical games");
  return {version:1,season,source:"API-NBA",fetchedAt:[schedule.fetchedAt,statistics.fetchedAt].sort()[0],stale:schedule.stale||statistics.stale,games};
}
export function officialHistory(payload:PublicJson,schedule:{season:number;games:NbaGame[];fetchedAt:string;stale:boolean},season:number,players:PlayerIdentity[]):NbaHistory {
  if(schedule.season!==season)throw new Error("Wrong history season");
  const data=z.object({parameters:z.object({Season:z.string()}).passthrough(),resultSets:z.array(z.object({name:z.string(),headers:z.array(z.string()),rowSet:z.array(z.array(z.unknown()))}))}).parse(payload.payload);
  if(data.parameters.Season!==`${season-1}-${String(season).slice(-2)}`)throw new Error("Wrong NBA history season");
  const set=data.resultSets.find(s=>s.name==="LeagueGameLog");if(!set)throw new Error("Missing NBA history");
  const rows=set.rowSet.map(row=>{
    if(row.length!==set.headers.length)throw new Error("Truncated NBA row");
    return Object.fromEntries(set.headers.map((name,i)=>[name,row[i]]));
  });
  const counts={PTS:"PTS",REB:"REB",AST:"AST",STL:"STL",BLK:"BLK",TO:"TOV",FGM:"FGM",FGA:"FGA",FTM:"FTM",FTA:"FTA","3PM":"FG3M","3PA":"FG3A"};
  const games=schedule.games.filter(g=>g.id.startsWith(`nba-002${String(season-1).slice(-2)}`)&&(g.state==="final" || ["scheduled","live","suspended","delayed","unknown"].includes(g.state)&&Date.parse(g.startsAt)<Date.parse(schedule.fetchedAt)-6*3_600_000)).map((game):HistoryGame=>{
    if(game.state!=="final")return {game,lines:[],display:{},complete:false};
    const own=rows.filter(r=>`nba-${r.GAME_ID}`===game.id),lines:DailyLine[]=[],display:HistoryGame["display"]={};
    let complete=own.length>0;
    const seen=new Set<number>();
    for(const r of own) {
      if(typeof r.PLAYER_NAME!=="string"||typeof r.TEAM_ABBREVIATION!=="string"||typeof r.MIN!=="number") {complete=false;continue;}
      const stats=Object.fromEntries(Object.entries(counts).map(([name,field])=>[name,r[field]]));
      if(Object.values(stats).some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0)||Number(stats.FGM)>Number(stats.FGA)||Number(stats.FTM)>Number(stats.FTA)||Number(stats["3PM"])>Number(stats["3PA"])) {complete=false;continue;}
      const matches=players.filter(p=>key(p.name)===key(String(r.PLAYER_NAME)));
      if(matches.length!==1)continue;
      const p=matches[0];if(seen.has(p.id)){complete=false;continue;}seen.add(p.id);
      lines.push({playerId:p.id,gameId:game.id,minutes:r.MIN,stats:stats as Record<string,number>});
      display[p.id]={minutes:String(r.MIN),points:String(r.PTS),rebounds:String(r.REB),assists:String(r.AST),steals:String(r.STL),blocks:String(r.BLK),turnovers:String(r.TOV),fouls:String(r.PF??"—"),plusMinus:String(r.PLUS_MINUS??"—"),
        "fieldGoalsMade-fieldGoalsAttempted":`${r.FGM}-${r.FGA}`,"freeThrowsMade-freeThrowsAttempted":`${r.FTM}-${r.FTA}`,"threePointFieldGoalsMade-threePointFieldGoalsAttempted":`${r.FG3M}-${r.FG3A}`};
      // Keep historical team membership alongside display stats for opponent labels.
      display[p.id].team=nbaAbbrev(r.TEAM_ABBREVIATION);
    }
    complete &&= reconcile(game,own.filter(r=>typeof r.PTS==="number"&&typeof r.TEAM_ABBREVIATION==="string").map(r=>({team:nbaAbbrev(String(r.TEAM_ABBREVIATION)),points:Number(r.PTS)})));
    return {game,lines,display,complete};
  });
  if(!games.some(g=>g.complete))throw new Error("NBA history unavailable");
  return {version:1,season,source:"NBA.com",fetchedAt:[payload.fetchedAt,schedule.fetchedAt].sort()[0],stale:payload.stale||schedule.stale,games};
}
export function historyPlayer(archive:NbaHistory,id:number,minimumGames:number,clock=Date.now):PlayerGames {
  if(clock()-Date.parse(archive.fetchedAt)>=86_400_000)throw new Error("History expired");
  const own=archive.games.filter(g=>g.complete&&g.lines.some(l=>l.playerId===id));
  if(!own.length||own.length<minimumGames)throw new Error("Player history incomplete");
  return {fetchedAt:archive.fetchedAt,stale:archive.stale||clock()-Date.parse(archive.fetchedAt)>=6*3_600_000,games:own.map(({game,display})=>{
    const stats=display[id],team=stats.team;
    const home=team===game.home.abbrev;
    // Provider histories must record the actual team at game time.
    if(![game.home.abbrev,game.away.abbrev].includes(team))throw new Error("Missing historical team");
    const us=home?game.home:game.away,them=home?game.away:game.home;
    return {game,stats,opponent:`${home?"vs":"@"} ${them.abbrev}`,result:us.score===null||them.score===null?"":us.score>them.score?"W":us.score<them.score?"L":"T"};
  }).sort((a,b)=>b.game.startsAt.localeCompare(a.game.startsAt))};
}
export function historyKey(league:number,season:number){return `history:${league}:${season}`;}
export function validArchive(value:unknown,season:number,clock=Date.now):value is NbaHistory {
  const a=value as NbaHistory|null;
  return !!a&&a.version===1&&a.season===season&&Array.isArray(a.games)&&Number.isFinite(Date.parse(a.fetchedAt))&&clock()-Date.parse(a.fetchedAt)<86_400_000;
}
