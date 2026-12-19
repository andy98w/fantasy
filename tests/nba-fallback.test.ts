import test from "node:test";
import assert from "node:assert/strict";
import { createPublicJson } from "../lib/public-json";
import { officialBox, officialPlayer, officialGame, officialPlays, officialSchedule } from "../lib/nba-official";
import { createNbaFallback, type NbaSource } from "../lib/nba-fallback";
import { sameNbaGame, type PerformanceDay } from "../lib/nba";
import { apiHistory, historyPlayer, officialHistory } from "../lib/nba-history";
import { createHistoryFallback } from "../lib/nba-history-loader";
import { createOfficialNba } from "../lib/nba-official";
import type { Snapshot } from "../lib/schema";

const at="2026-12-03T04:00:00.000Z",date="2026-12-02";
const stats={minutes:"PT20M30.00S",points:10,reboundsTotal:3,assists:4,steals:1,blocks:0,turnovers:2,foulsPersonal:1,plusMinusPoints:0,fieldGoalsMade:4,fieldGoalsAttempted:8,freeThrowsMade:0,freeThrowsAttempted:0,threePointersMade:2,threePointersAttempted:4};
const raw={gameId:"0022600300",gameTimeUTC:"2026-12-03T03:00:00Z",gameStatus:3,gameStatusText:"Final",period:4,gameClock:"PT00M00.00S",
  awayTeam:{teamId:1610612752,teamTricode:"NYK",teamName:"Knicks",score:10,players:[{personId:1628973,name:"Jalen Brunson",starter:"1",oncourt:"0",played:"1",statistics:stats}]},
  homeTeam:{teamId:1610612738,teamTricode:"BOS",teamName:"Celtics",score:10,players:[{personId:1628369,name:"Jayson Tatum",starter:"1",oncourt:"0",played:"1",statistics:stats}]}};
const players=[{id:3934672,name:"Jalen Brunson",nbaTeam:"NYK"},{id:4065648,name:"Jayson Tatum",nbaTeam:"BOS"}];
const game=officialGame(raw),parsed=()=>officialBox({game:raw},game.id,players,at);
const day:PerformanceDay={date,games:[game],fetchedAt:at,status:"ready"};
const espnGame={...game,id:"401999999",home:{...game.home,id:"2"},away:{...game.away,id:"18"}};
const offline=async()=>{throw new Error("offline");};
const source=(name:NbaSource["name"],extras:Partial<NbaSource>={}):NbaSource=>({name,scoreboard:offline,boxscore:offline,...extras});

test("official NBA normalizers preserve identities, roles, time and missing fields",()=>{
  const {box}=parsed();assert.equal(box.teams[0].players[0].id,players[0].id);assert.equal(box.teams[0].players[0].starterKnown,true);
  assert.equal(box.teams[0].players[0].onCourt,undefined);assert.equal(box.game.remainingFraction,0);
  assert.equal(officialBox({game:raw},game.id,[],at).box.teams[0].players[0].id,-1628973);
  assert.throws(()=>officialBox({game:raw},"nba-0022600301",players,at));
  assert.throws(()=>officialBox({game:{...raw,homeTeam:{...raw.homeTeam,players:[]}}},game.id,players,at));
  const schedule=officialSchedule({leagueSchedule:{seasonYear:"2026-27",gameDates:[{games:[raw]}]}});
  assert.equal(schedule.season,2027);assert.equal(schedule.games[0].id,game.id);
  assert.equal(sameNbaGame(game,espnGame),true);assert.equal(sameNbaGame(game,{...espnGame,startsAt:"2026-12-04T03:00:00Z"}),false);
});
test("official shots and play-by-play map player/team identities and keep unlocated shots unlocated",()=>{
  const {box,ids}=parsed();
  const shot={actionNumber:10,actionType:"3pt",period:1,clock:"PT10M00.00S",description:"Brunson 3PT",orderNumber:10,teamId:1610612752,personId:1628973,shotResult:"Made",scoreAway:"3",scoreHome:"0",xLegacy:220,yLegacy:50};
  const reports=officialPlays({game:{gameId:raw.gameId,actions:[shot,{...shot,actionNumber:11,clock:"PT09M00.00S",xLegacy:null,yLegacy:null}]}},box,ids);
  assert.equal(reports.shotReport.shots.length,2);assert.equal(reports.shotReport.shots[0].playerId,players[0].id);
  assert.equal(reports.shotReport.shots[0].x,47);assert.equal(reports.shotReport.shots[0].y,5);assert.equal(reports.shotReport.shots[1].x,null);
  assert.equal(reports.playByPlay.plays[0].teamId,game.away.id);assert.equal(reports.playByPlay.plays[0].awayScore,3);
});
test("ESPN succeeds without calling other providers; verified empty days stay empty",async()=>{
  let fallbackCalls=0;
  const provider=createNbaFallback([source("espn",{scoreboard:async d=>({...day,date:d,games:[]})}),source("nba",{scoreboard:async()=>{fallbackCalls++;return day;}})]);
  assert.deepEqual((await provider.scoreboard(date)).games,[]);assert.equal(fallbackCalls,0);
});
test("native ESPN game links recover through persisted fixture identity and remap every report",async()=>{
  const {box,ids}=parsed();Object.assign(box,officialPlays({game:{gameId:raw.gameId,actions:[{actionNumber:1,description:"Jump ball",period:1,clock:"PT12M00.00S",teamId:1610612752,scoreAway:"0",scoreHome:"0"}]}},box,ids));
  const provider=createNbaFallback([source("espn"),source("nba",{scoreboard:async()=>day,boxscore:async id=>{assert.equal(id,game.id);return box;}})],{read:async()=>espnGame,save:async()=>{}});
  const recovered=await provider.boxscore(espnGame.id);assert.equal(recovered.game.id,espnGame.id);assert.equal(recovered.source,"nba");
  assert.equal(recovered.teams[0].id,espnGame.away.id);assert.equal(recovered.playByPlay?.plays[0].teamId,espnGame.away.id);
  assert.equal(recovered.fetchedAt,at);
});
test("fallback rejects ambiguous fixtures and doesn't pass ESPN IDs to API-NBA",async()=>{
  let calls=0;
  const provider=createNbaFallback([source("espn"),source("nba",{scoreboard:async()=>({...day,games:[game,{...game,id:"nba-0022600301"}]}),boxscore:async()=>{calls++;return parsed().box;}})],{read:async()=>espnGame,save:async()=>{}});
  await assert.rejects(provider.boxscore(espnGame.id));assert.equal(calls,0);
});
test("Today uses fallback boxes on ESPN schedules and keeps public game IDs aligned",async()=>{
  const provider=createNbaFallback([source("espn",{scoreboard:async()=>({...day,games:[espnGame]})}),source("nba",{scoreboard:async()=>day,boxscore:async()=>parsed().box})],undefined,()=>Date.parse(at));
  const result=await provider.today();assert.equal(result.boxscoreStatus,"ready");assert.equal(result.performances?.length,2);assert.equal(result.performances?.[0].gameId,espnGame.id);
  assert.equal(result.games[0].clockFetchedAt, at);
});
test("malformed successful ESPN box scores fall back before daily stats are discarded",async()=>{
  const broken=parsed().box;
  broken.game=espnGame;broken.teams=broken.teams.map(t=>({...t,id:t.id===game.home.id?espnGame.home.id:espnGame.away.id}));
  broken.teams[0].players[0].stats.assists="—";
  const provider=createNbaFallback([source("espn",{scoreboard:async()=>({...day,games:[espnGame]}),boxscore:async()=>broken}),source("nba",{scoreboard:async()=>day,boxscore:async()=>parsed().box})],undefined,()=>Date.parse(at));
  const result=await provider.today();assert.equal(result.boxscoreStatus,"ready");assert.equal(result.performances?.length,2);
});
test("public JSON cache coalesces requests, cools down independently and preserves timestamps",async()=>{
  let now=Date.parse(at),calls=0,fail=false;
  const load=createPublicJson(async()=>{calls++;return fail?new Response("denied",{status:403,headers:{"retry-after":"1800"}}):Response.json({ok:true});},()=>now);
  const url="https://cdn.nba.com/static/json/test.json";
  await Promise.all([load(url,1000),load(url,1000)]);assert.equal(calls,1);
  now+=1001;fail=true;const stale=await load(url,1000);assert.equal(stale.stale,true);assert.equal(stale.fetchedAt,at);
  await assert.rejects(load("https://cdn.nba.com/another.json",1000));assert.equal(calls,2);
  fail=false;now+=1_800_001;assert.equal((await load(url,1000)).stale,false);assert.equal(calls,3);
  await assert.rejects(load("https://example.com/",1000));
});
test("bulk API history excludes preseason and incomplete games, follows actual historical teams",()=>{
  const apiGame={id:42,season:2026,stage:2,league:"standard",date:{start:raw.gameTimeUTC},status:{short:3,long:"Finished",clock:null},periods:{current:4,total:4},
    teams:{home:{id:1,name:"Boston",code:"BOS"},visitors:{id:2,name:"New York",code:"NYK"}},scores:{home:{points:10},visitors:{points:10}}};
  const row={game:{id:42},player:{id:8,firstname:"Jalen",lastname:"Brunson"},team:apiGame.teams.visitors,min:"20:30",points:10,fgm:4,fga:8,ftm:0,fta:0,tpm:2,tpa:4,totReb:3,assists:4,pFouls:1,steals:1,turnovers:2,blocks:0,plusMinus:"0",comment:null};
  const home={...row,player:{id:9,firstname:"Jayson",lastname:"Tatum"},team:apiGame.teams.home};
  const feed=(rows:unknown[])=>({rows,fetchedAt:at,stale:false});
  const archive=apiHistory(feed([apiGame,{...apiGame,id:43,stage:1}]),feed([row,home]),2027,[{...players[0],nbaTeam:"LAL"},players[1]]);
  assert.equal(archive.games.length,1);assert.equal(archive.games[0].complete,true);
  const history=historyPlayer(archive,players[0].id,1,()=>Date.parse(at));assert.equal(history.games[0].opponent,"@ BOS");assert.equal(history.games[0].stats.points,"10");
  assert.throws(()=>historyPlayer(archive,players[0].id,2,()=>Date.parse(at)),/incomplete/);
  assert.throws(()=>apiHistory(feed([apiGame]),feed([row]),2027,players));
});
test("official bulk history validates season and reconciles all player points to final scores",()=>{
  const headers=["GAME_ID","PLAYER_NAME","TEAM_ABBREVIATION","MIN","PTS","REB","AST","STL","BLK","TOV","FGM","FGA","FTM","FTA","FG3M","FG3A"];
  const rows=players.map(p=>[raw.gameId,p.name,p.nbaTeam,20.5,10,3,4,1,0,2,4,8,0,0,2,4]);
  const payload={parameters:{Season:"2026-27"},resultSets:[{name:"LeagueGameLog",headers,rowSet:rows}]};
  const schedule={season:2027,games:[game],fetchedAt:at,stale:false};
  const archive=officialHistory({payload,fetchedAt:at,stale:false},schedule,2027,players);
  assert.equal(archive.games[0].lines.length,2);assert.equal(historyPlayer(archive,players[0].id,1,()=>Date.parse(at)).games[0].opponent,"@ BOS");
  assert.throws(()=>officialHistory({payload:{...payload,parameters:{Season:"2025-26"}},fetchedAt:at,stale:false},schedule,2027,players));
  assert.throws(()=>officialHistory({payload:{...payload,resultSets:[{name:"LeagueGameLog",headers,rowSet:rows.slice(0,1)}]},fetchedAt:at,stale:false},schedule,2027,players));
});

test("shared history archives avoid upstream calls and expired data never becomes fresh",async()=>{
  let now=Date.parse(at),calls=0;
  const archive={version:1 as const,season:2027,source:"NBA.com",fetchedAt:at,stale:false,games:[]};
  const snapshot={league:{id:123,season:2027},players} as unknown as Snapshot;
  const official=createOfficialNba(async()=>players,async()=>{calls++;throw new Error("denied");});
  const store={readResource:async()=>archive,claim:async()=>true,saveResource:async()=>{},save:async()=>{}};
  const load=createHistoryFallback(official,store,undefined,()=>now);
  const [a,b]=await Promise.all([load(snapshot),load(snapshot)]);assert.deepEqual(a,b);assert.equal(calls,0);
  now+=6*3_600_000+1;const saved=await load(snapshot);assert.equal(saved.stale,true);assert.equal(saved.fetchedAt,at);assert.equal(calls,1);
  now+=86_400_000;await assert.rejects(load(snapshot));
});

test("missing game details try NBA without spending API-NBA quota; stale primary yields to fresh fallback",async()=>{
  let calls=0;
  const {box,ids}=parsed();Object.assign(box,officialPlays({game:{gameId:raw.gameId,actions:[]}},box,ids));
  const primary={...parsed().box,game:espnGame,teams:parsed().box.teams.map(t=>({...t,id:t.id===game.home.id?espnGame.home.id:espnGame.away.id})),source:"espn" as const};
  const provider=createNbaFallback([source("espn",{scoreboard:async()=>({...day,games:[espnGame]}),boxscore:async()=>primary}),
    source("nba",{scoreboard:async()=>day,boxscore:async()=>box}),source("api-nba",{boxscore:async()=>{calls++;throw new Error("unexpected");}})]);
  assert.equal((await provider.boxscore(espnGame.id)).source,"nba");assert.equal(calls,0);
  primary.stale=true;assert.equal((await provider.boxscore(espnGame.id)).stale,false);
});

test("future Cup placeholders do not discard known fixtures or become verified empty dates",async t=>{
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(at) });
  const future={...raw,gameId:"0022601230",gameDateTimeUTC:"2026-12-18T01:00:00Z",gameStatus:1,gameStatusText:"TBD",
    homeTeam:{...raw.homeTeam,teamId:0,teamTricode:""},awayTeam:{...raw.awayTeam,teamId:0,teamTricode:""}};
  const payload={leagueSchedule:{seasonYear:"2026-27",gameDates:[{games:[raw,future]}]}};
  const parsed=officialSchedule(payload,()=>Date.parse(at));
  assert.equal(parsed.games.length,1);assert.deepEqual(parsed.unresolvedDates,["2026-12-17"]);
  assert.throws(()=>officialSchedule(payload,()=>Date.parse("2026-12-19")));
  assert.throws(()=>officialSchedule({leagueSchedule:{seasonYear:"2026-27",gameDates:[{games:[raw,{...future,gameStatus:3}]}]}},()=>Date.parse(at)));
  const official=createOfficialNba(async()=>players,async()=>({payload,fetchedAt:at,stale:false}));
  await assert.rejects(official.scoreboard("2026-12-17"),/unresolved/);
  assert.equal((await official.scoreboard(date)).games.length,1);
});

test("NBA live stats resolve Bobby Portis Jr. to his fantasy ID without conflating namesakes", () => {
  const bobby = { id: 3064482, name: "Bobby Portis", nbaTeam: "MIA" };
  const nbaPlayer = { ...raw.awayTeam.players[0], personId: 1626171, name: "Bobby Portis Jr." };
  const fixture = { ...raw, awayTeam: { ...raw.awayTeam, teamTricode: "MIA", players: [nbaPlayer] } };
  const { box, ids } = officialBox({game:fixture}, game.id, [bobby], at);
  assert.equal(box.teams[0].players[0].id, bobby.id);
  assert.equal(ids.get(nbaPlayer.personId), bobby.id);
  const senior = { ...bobby, id: 2, name: "Bobby Portis Sr." };
  const junior = { ...bobby, id: 3, name: "Bobby Portis Jr." };
  assert.equal(officialPlayer("Bobby Portis Jr.", "IND", [bobby]), undefined);
  assert.equal(officialPlayer("Bobby Portis Jr.", "MIA", [senior]), undefined);
  assert.equal(officialPlayer("Bobby Portis", "MIA", [senior, junior]), undefined);
  assert.equal(officialPlayer("Bobby Portis", "MIA", [junior]), junior);
  assert.equal(officialPlayer("Bobby Portis Jr.", "MIA", [bobby, junior]), junior);
});
