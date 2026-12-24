import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { snapshotSchema, type Player, type ForecastSchedule } from "../lib/schema";
import { dailyLineup, projectTeam, previewRosterForecast, scheduledOpponent, forecastScore, tradeProduction, projectionSummary } from "../lib/forecast";
import { Forecast } from "../components/league/forecast";
import { normalizeScoreboard, type TodayData } from "../lib/nba";
import { normalizeGameBoxscore } from "../lib/game-boxscore";
import demo from "../lib/demo.json";
import board from "./fixtures/nba-scoreboard.json";
const base = snapshotSchema.parse(demo);
const stats = { PTS: 20, REB: 5, AST: 4, STL: 1, BLK: 1, "3PM": 2, TO: 2, FGM: 5, FGA: 10, FTM: 4, FTA: 5 };
const player = (id: number, changes: Partial<Player> = {}): Player => ({ ...base.players[0], id, teamId: 1, name: `Player ${id}`, slot: "PG", eligibleSlots: ["PG", "UTIL"], status: "ACTIVE", gamesPlayed: 5, nbaTeam: "ATL", stats, zTotal: id, ...changes });
const schedule: ForecastSchedule = {
  lineupDate: "2026-10-29", slots: ["PG", "UTIL"],
  windows: [{period: 2, start: "2026-10-26", end: "2026-11-01"}, {period: 3, start: "2026-11-02", end: "2026-11-08"}],
  games: [
    {id:"1",startsAt:"2026-10-30T00:00:00Z",date:"2026-10-29",home:"ATL",away:"BOS",scoringPeriod:10},
    {id:"2",startsAt:"2026-11-03T01:00:00Z",date:"2026-11-02",home:"ATL",away:"BOS",scoringPeriod:14},
    {id:"3",startsAt:"2026-11-05T01:00:00Z",date:"2026-11-04",home:"ATL",away:"BOS",scoringPeriod:16},
  ], pairs: [{period:3,home:1,away:2}],
};
const now = Date.parse("2026-10-29T22:00:00Z");
function snapshot(players: Player[]) { return {...base, league:{...base.league,matchupPeriod:2}, forecastSchedule:structuredClone(schedule), players}; }

test("legal lineup matching preserves scarce positions and fills slots even with negative power", () => {
  const p = [player(1,{eligibleSlots:["PG","SG"],zTotal:10}),player(2,{eligibleSlots:["PG"],zTotal:-5}),player(3,{eligibleSlots:["SG"],zTotal:-10})];
  assert.deepEqual(dailyLineup(p,["PG","SG"]).map(p=>p.id).sort(),[1,2]);
  assert.equal(dailyLineup(p,["C"]).length,0);
  assert.equal(dailyLineup(p,Array(13).fill("UTIL")).length,0);
});

test("future forecasts count playable games, bench overflow, exclude IR/out, and weight shooting", () => {
  const d=snapshot([player(1),player(2,{stats:{...stats,FGM:9,FGA:30},slot:"BE"}),player(3,{slot:"IR",zTotal:100}),player(4,{status:"OUT",zTotal:200}),player(5,{zTotal:-10})]);
  const p=projectTeam(d,1,schedule.windows[1],now);
  assert.equal(p.issue,null); assert.equal(p.games,4); assert.equal(p.benched,2);
  assert.equal(p.side.stats.PTS,80); assert.equal(p.side.stats["FG%"],.35);
  assert.deepEqual(p.excluded.map(p=>p.id),[3,4]);
  assert.equal(scheduledOpponent(schedule,3,1),2);
  assert.equal(scheduledOpponent(schedule,3,2),1);
  assert.equal(scheduledOpponent(schedule,2,1),undefined);
});

test("missing baselines or unsupported schedules never become zero-value forecasts", () => {
  const d=snapshot([player(1,{gamesPlayed:0})]);
  const p=projectTeam(d,1,schedule.windows[1],now);
  assert.equal(p.missing[0].id,1); assert.ok(p.issue); assert.equal(forecastScore(p,p),null);
  assert.deepEqual(p.side.stats,{});
  assert.ok(projectTeam({...d,forecastSchedule:null},1,schedule.windows[1],now).issue);
  assert.ok(projectTeam(d,1,schedule.windows[0],Date.parse("2026-11-03T00:00:00Z")).issue);
});

test("current week adds actual totals and only remaining live production; started bench stays benched", () => {
  const d=snapshot([player(1),player(2,{slot:"BE"})]);
  d.forecastSchedule.slots=["PG"];
  d.matchups=[{id:1,period:2,result:"UNDECIDED",home:{teamId:1,wins:0,ties:0,stats:{...stats,PTS:100},performers:[],performanceComplete:false},away:{teamId:2,wins:0,ties:0,stats,performers:[],performanceComplete:false}}];
  const time=Date.parse("2026-10-30T01:00:00Z");
  d.syncedAt=new Date(time).toISOString();
  const today: TodayData={date:"2026-10-29",fetchedAt:new Date(time).toISOString(),status:"ready",games:[{id:"1",startsAt:schedule.games[0].startsAt,state:"live",detail:"Halftime",remainingFraction:.5,home:{id:"1",name:"Atlanta",abbrev:"ATL",score:50,logo:null},away:{id:"2",name:"Boston",abbrev:"BOS",score:50,logo:null}}]};
  const p=projectTeam(d,1,schedule.windows[0],time,today);
  assert.equal(p.issue,null);assert.equal(p.side.stats.PTS,110);assert.equal(p.games,0);assert.equal(p.liveGames,1);
  today.games[0].state="final";today.games[0].remainingFraction=0;
  assert.equal(projectTeam(d,1,schedule.windows[0],time,today).side.stats.PTS,100);
  today.fetchedAt = new Date(time - 300_000).toISOString();
  const afterFinal = projectTeam(d,1,schedule.windows[0],time,today);
  assert.equal(afterFinal.issue, null);
  assert.equal(afterFinal.side.stats.PTS, 100);
  assert.equal(afterFinal.days[0].lockedSlots, 1);
  today.games[0].state = "live";
  today.games[0].remainingFraction = .5;
  assert.ok(projectTeam(d,1,schedule.windows[0],time,today).issue);
  // Another game's old box score can make the aggregate stale.
  today.status = "stale";
  today.games[0].clockFetchedAt = new Date(time).toISOString();
  assert.equal(projectTeam(d,1,schedule.windows[0],time,today).side.stats.PTS, 110);
  today.games[0].clockFetchedAt = null;
  assert.ok(projectTeam(d,1,schedule.windows[0],time,today).issue);
});

test("unstarted games can use only unlocked slots and postponed games are skipped", () => {
  const d=snapshot([player(1),player(2,{slot:"BE",nbaTeam:"LAL"})]);
  d.forecastSchedule.slots=["PG"];
  d.forecastSchedule.games.push({...schedule.games[0],id:"4",startsAt:"2026-10-30T04:00:00Z",home:"LAL",away:"NYK"});
  d.matchups=[{id:1,period:2,result:"UNDECIDED",home:{teamId:1,wins:0,ties:0,stats,performers:[],performanceComplete:false},away:{teamId:2,wins:0,ties:0,stats,performers:[],performanceComplete:false}}];
  const time=Date.parse("2026-10-30T03:00:00Z");
  d.syncedAt=new Date(time).toISOString();
  const today:TodayData={date:"2026-10-29",fetchedAt:new Date(time).toISOString(),status:"ready",games:[{id:"1",startsAt:schedule.games[0].startsAt,state:"final",detail:"Final",remainingFraction:0,home:{id:"1",abbrev:"ATL",name:"A",score:0,logo:null},away:{id:"2",abbrev:"BOS",name:"B",score:0,logo:null}}]};
  const p=projectTeam(d,1,schedule.windows[0],time,today);
  assert.equal(p.games,0);assert.equal(p.benched,1);assert.equal(p.side.stats.PTS,20);
  assert.equal(p.days[0].lockedSlots, 1); assert.deepEqual(p.days[0].openSlots, []);
  assert.deepEqual(p.days[0].benchedPlayerIds, [2]);
  today.games[0].state="postponed";
  assert.equal(projectTeam(d,1,schedule.windows[0],time,today).games,1);
});

test("live clock yields remaining regulation fraction and never invents unknown clocks", () => {
  const payload=structuredClone(board);
  const status=payload.events[0].competitions[0].status as unknown as Record<string,unknown>;
  status.type={name:"STATUS_IN_PROGRESS",state:"in",completed:false};status.period=3;status.clock=360;
  const g=normalizeScoreboard(payload,"2026-10-29")[0];assert.equal(g.remainingFraction,.375);
  delete status.clock;delete status.displayClock;
  assert.equal(normalizeScoreboard(payload,"2026-10-29")[0].remainingFraction,null);
});

test("ESPN summary display clocks keep current-week forecasts available", () => {
  const d = snapshot([player(1)]);
  const time = Date.parse("2026-10-30T02:00:00Z"), fetchedAt = new Date(time).toISOString();
  d.syncedAt = fetchedAt;
  d.matchups = [{ id: 1, period: 2, result: "UNDECIDED",
    home: { teamId: 1, wins: 0, ties: 0, stats: { ...stats, PTS: 100 }, performers: [], performanceComplete: false },
    away: { teamId: 2, wins: 0, ties: 0, stats, performers: [], performanceComplete: false } }];
  const competition = structuredClone(board.events[0].competitions[0]);
  const status = competition.status as unknown as Record<string, unknown>;
  delete status.clock;
  status.period = 4; status.displayClock = "2:37";
  status.type = { name: "STATUS_IN_PROGRESS", state: "in", completed: false, shortDetail: "2:37 - 4th" };
  const box = normalizeGameBoxscore({ header: { id: "1", competitions: [competition] } }, "1", fetchedAt);
  const today: TodayData = { date: "2026-10-29", fetchedAt, status: "ready",
    games: [{ ...box.game, clockFetchedAt: box.fetchedAt }] };
  const projection = projectTeam(d, 1, schedule.windows[0], time, today);
  assert.equal(projection.issue, null);
  assert.equal(projection.liveGames, 1);
  assert.equal(projection.side.stats.PTS, 101.1);
  assert.equal(box.game.remainingFraction, 157 / 2880);
  today.games[0].clockFetchedAt = new Date(time - 120_000).toISOString();
  assert.equal(projectTeam(d, 1, schedule.windows[0], time, today).issue, "Live game status unavailable.");
});

test("forecast page labels projections and uses one collapsed assumptions section", () => {
  const d=snapshot([player(1),player(2,{teamId:2})]);
  const html=renderToStaticMarkup(createElement(Forecast,{data:d}));
  assert.match(html,/Next week/);assert.match(html,/Rest of this week/);assert.match(html,/Projected/);assert.match(html,/Forecast assumptions/);
  assert.doesNotMatch(html,/<details[^>]*open/);
});

test("optional malformed forecast metadata cannot hide an otherwise valid league", () => {
  assert.equal(snapshotSchema.parse({...demo,forecastSchedule:{slots:[]}}).forecastSchedule,null);
});

 test("opportunities preserve usable slots with positional constraints", () => {
  const d = snapshot([player(1, { eligibleSlots: ["PG"] })]);
  const p = projectTeam(d, 1, schedule.windows[1], now);
  assert.equal(p.issue, null);
  assert.deepEqual(p.days.map(day => day.openSlots), [["UTIL"], ["UTIL"]]);
  assert.deepEqual(p.days[0].selectedPlayerIds, [1]);
});


test("conservative and conditional availability distinguish uncertain players and future returns", () => {
  const d=snapshot([player(1,{status:"DAY_TO_DAY"}),player(2,{status:"OUT"}),player(3,{slot:"IR",status:"OUT"}),player(4,{status:"UNKNOWN"}),player(5,{status:"SUSPENDED"})]);
  const original=JSON.stringify(d);
  const baseline=projectTeam(d,1,schedule.windows[1],now);
  assert.equal(baseline.games,0); assert.equal(baseline.assumptions.length,5);
  assert.equal(baseline.exclusions.length,10);
  const possible=projectTeam(d,1,schedule.windows[1],now,undefined,{scenario:"if_available"});
  assert.equal(possible.issue,null); assert.equal(possible.games,4);
  assert.equal(possible.benched,6); assert.deepEqual(possible.activationPlayerIds,[3]);
  assert.equal(possible.availabilityAsOf,d.syncedAt);
  assert.equal(JSON.stringify(d),original);
});

test("conditional availability never overrides today's OUT, IR or suspension; credited stats remain", () => {
  const d=snapshot([player(1,{status:"OUT"}),player(2,{slot:"IR",status:"ACTIVE"}),player(3,{status:"DAY_TO_DAY",slot:"BE"}),player(4,{status:"SUSPENSION",slot:"BE"})]);
  d.syncedAt=new Date(now).toISOString();
  d.matchups=[{id:1,period:2,result:"UNDECIDED",home:{teamId:1,wins:0,ties:0,stats:{...stats,PTS:100},performers:[],performanceComplete:false},away:{teamId:2,wins:0,ties:0,stats,performers:[],performanceComplete:false}}];
  const baseline=projectTeam(d,1,schedule.windows[0],now);
  const possible=projectTeam(d,1,schedule.windows[0],now,undefined,{scenario:"if_available"});
  assert.equal(baseline.side.stats.PTS,100);
  assert.equal(possible.side.stats.PTS,120);
  assert.deepEqual(possible.players.map(p=>p.player.id),[3]);
  assert.deepEqual(possible.excluded.map(p=>p.id),[1,2,4]);
});

test("IR returns require roster capacity and unavailable scenarios expose no partial stats", () => {
  const d=snapshot([player(1),player(2,{slot:"BE"}),player(3,{slot:"IR",status:"OUT"})]);
  d.league={...d.league,rosterSlots:{PG:1,BE:1,IR:1}};
  const possible=projectTeam(d,1,schedule.windows[1],now,undefined,{scenario:"if_available"});
  assert.equal(possible.activationSlotsNeeded,1); assert.match(possible.issue!,/No drops assumed/);
  const summary=projectionSummary(possible);
  assert.equal(summary.games,null); assert.deepEqual(summary.stats,{}); assert.deepEqual(summary.players,[]);
  d.players=d.players.filter(p=>p.id!==2);
  assert.equal(projectTeam(d,1,schedule.windows[1],now,undefined,{scenario:"if_available"}).issue,null);
});

test("trade production assigns incoming players to the receiving team without mutating ownership", () => {
  const d=snapshot([player(1),player(2,{teamId:2,slot:"IR",status:"OUT"})]);
  const before=JSON.stringify(d);
  const baseline=tradeProduction(d,1,[d.players[0]],[d.players[1]],now,"conservative");
  assert.equal(baseline.before!.side.stats.PTS,40); assert.equal(baseline.after!.games,0);
  const possible=tradeProduction(d,1,[d.players[0]],[d.players[1]],now,"if_available");
  assert.equal(possible.after!.side.stats.PTS,40);
  assert.equal(JSON.stringify(d),before);
});

test("zero-game forecasts use only complete immediately previous-season actuals and label the estimate", () => {
  const p = player(1, { gamesPlayed: 0, stats: {}, previousSeason: { season: 2026, gamesPlayed: 60, stats } });
  const data = snapshot([p]);
  const projected = projectTeam(data, 1, schedule.windows[1], now);
  assert.equal(projected.issue, null);
  assert.equal(projected.side.stats.PTS, 40);
  assert.deepEqual(projected.baselineEstimates, [{playerId:1,name:"Player 1",season:2026,gamesPlayed:60}]);
  assert.deepEqual(projectionSummary(projected).baselineEstimates, projected.baselineEstimates);
  assert.deepEqual(p.stats, {}); // forecasts never populate actual stats or power
  p.gamesPlayed = 1; p.stats = {...stats, PTS: 7, FGM: 2, "3PM": 1, FTM: 2};
  const current = projectTeam(data, 1, schedule.windows[1], now);
  assert.equal(current.side.stats.PTS, Math.round(20 * (404 / 41 + 21 / 11 + 202 / 51)) / 10);
  assert.equal(p.stats.PTS, 7); // actual performance remains separate
  assert.equal(current.outlookEstimates[0].source, "blended");
  assert.ok(current.outlookEstimates[0].currentWeights.REB < .1);
  assert.deepEqual(current.baselineEstimates, []);
  p.stats = {}; // incomplete played-season stats must not silently mix seasons
  assert.match(projectTeam(data, 1, schedule.windows[1], now).issue!, /Player 1/);
});

test("fallback refuses older, missing and partial season stats and honors unavailable status", () => {
  for (const previousSeason of [undefined, {season:2025,gamesPlayed:60,stats}, {season:2026,gamesPlayed:60,stats:{PTS:20}}]) {
    const data = snapshot([player(1, {gamesPlayed:0,stats:{},previousSeason})]);
    assert.match(projectTeam(data,1,schedule.windows[1],now).issue!, /Missing season stats: Player 1/);
  }
  const data = snapshot([player(1,{gamesPlayed:0,stats:{},status:"OUT",previousSeason:{season:2026,gamesPlayed:60,stats}})]);
  assert.deepEqual(projectTeam(data,1,schedule.windows[1],now).baselineEstimates, []);
  assert.equal(projectTeam(data,1,schedule.windows[1],now,undefined,{scenario:"if_available"}).side.stats.PTS,40);
});

test("numeric ESPN IR capacity requires explicit hypothetical roster exclusions", () => {
  const data = snapshot([player(1),player(2,{slot:"IR"})]);
  data.league.rosterSlots = {"0":1,"13":1};
  assert.match(projectTeam(data,1,schedule.windows[1],now,undefined,{scenario:"if_available"}).issue!, /1 non-IR roster slot/);
  const result = projectTeam(data,1,schedule.windows[1],now,undefined,{scenario:"if_available",omittedPlayerIds:[1]});
  assert.equal(result.issue,null);
  assert.deepEqual(result.rosterExclusions,[{playerId:1,name:"Player 1"}]);
  assert.deepEqual(result.activationPlayerIds,[2]);
  assert.equal(data.players.length,2);
});

test("hypothetical omissions cannot reopen a started player's lineup slot", () => {
  const data = snapshot([player(1),player(2,{slot:"BE"})]);
  data.syncedAt=new Date(now).toISOString();
  data.forecastSchedule!.slots=["PG"];
  data.forecastSchedule!.games=[{id:"1",startsAt:"2026-10-29T21:00:00Z",date:"2026-10-29",home:"ATL",away:"BOS",scoringPeriod:10}];
  data.matchups=[{id:1,period:2,result:"UNDECIDED",home:{teamId:1,wins:0,ties:0,stats:{...stats},performers:[],performanceComplete:false},away:{teamId:2,wins:0,ties:0,stats:{...stats},performers:[],performanceComplete:false}}];
  const game={...normalizeScoreboard(board,"2026-10-29")[0],id:"1",state:"live" as const,remainingFraction:.5};
  const today:TodayData={date:"2026-10-29",fetchedAt:new Date(now).toISOString(),status:"ready",games:[game]};
  const result=projectTeam(data,1,schedule.windows[0],now,today,{scenario:"if_available",omittedPlayerIds:[1]});
  assert.equal(result.issue,null);
  assert.equal(result.days[0].lockedSlots,1);
  assert.equal(result.side.stats.PTS,30); // actual 20 + locked player's remaining 10
  assert.deepEqual(result.players.map(p=>p.player.id),[1]);
});

test("IR preflight reports capacity for every returning player across the whole window", () => {
  const data=snapshot([player(1),player(2,{slot:"IR",nbaTeam:"ATL"}),player(3,{slot:"IR",nbaTeam:"TOR"})]);
  data.league.rosterSlots={"0":1,"13":2};
  data.forecastSchedule!.games.push({id:"4",startsAt:"2026-11-06T01:00:00Z",date:"2026-11-05",home:"TOR",away:"BOS",scoringPeriod:17});
  const result=projectTeam(data,1,schedule.windows[1],now,undefined,{scenario:"if_available"});
  assert.equal(result.activationSlotsNeeded,2);
  assert.deepEqual(result.activationPlayerIds,[2,3]);
});


test("forecast lineup selects outlook strength and trades retain the original reference context", () => {
  const weak=player(1,{zTotal:100,stats:{...stats,PTS:4,REB:1,AST:1,STL:0,BLK:0,"3PM":0,TO:5,FGM:2,FTM:0,FTA:0}});
  const strong=player(2,{zTotal:-100});
  const d=snapshot([weak,strong]);d.model={...d.model,poolIds:[1,2]};d.forecastSchedule.slots=["PG"];
  const p=projectTeam(d,1,schedule.windows[1],now);
  assert.deepEqual(p.days[0].selectedPlayerIds,[2]);assert.equal(p.side.stats.PTS,40);
  const moved={...strong,teamId:2};
  const trade=tradeProduction({...d,players:[weak,moved]},1,[weak],[weak,moved],now,"conservative");
  assert.deepEqual(trade.after!.days[0].selectedPlayerIds,[2]);
  assert.equal(moved.teamId,2);
});

function changedOwnershipFixture() {
  const time = Date.parse("2026-10-30T01:00:00Z");
  const data = snapshot([
    player(1, { teamId: null, slot: null, name: "Dropped starter" }),
    player(2, { slot: null, name: "New pickup" }),
    player(3, { slot: "BE", nbaTeam: "LAL" }),
  ]);
  data.syncedAt = new Date(time).toISOString();
  data.forecastSchedule.slots = ["PG"];
  data.forecastSchedule.lineups = [{ teamId: 1, entries: [{ playerId: 1, slot: "PG" }, { playerId: 3, slot: "BE" }] }, { teamId: 2, entries: [] }];
  data.forecastSchedule.games.push(
    {...schedule.games[0], id:"later", startsAt:"2026-10-30T04:00:00Z", home:"LAL", away:"NYK"},
    {...schedule.games[0], id:"tomorrow", startsAt:"2026-10-31T01:00:00Z", date:"2026-10-30"},
  );
  data.matchups = [{id:1,period:2,result:"UNDECIDED",home:{teamId:1,wins:0,ties:0,stats:{...stats,PTS:100},performers:[],performanceComplete:false},away:{teamId:2,wins:0,ties:0,stats:{...stats,PTS:80},performers:[],performanceComplete:false}}];
  const today: TodayData = {date:"2026-10-29",fetchedAt:new Date(time).toISOString(),status:"ready",games:[{
    ...normalizeScoreboard(board,"2026-10-29")[0],id:"1",state:"live",remainingFraction:.5,
  }]};
  return {data, time, today};
}

test("same-day add/drop retains live starter and locked slot; pickup contributes only future games", () => {
  const {data,time,today} = changedOwnershipFixture();
  const original = JSON.stringify(data);
  const result = projectTeam(data,1,schedule.windows[0],time,today);
  assert.equal(result.issue,null);
  assert.equal(result.side.stats.PTS,130); // 100 scored + 10 dropped player's live remainder + 20 pickup tomorrow
  assert.equal(result.liveGames,1); assert.equal(result.games,1);
  assert.equal(result.days[0].lockedSlots,1);
  assert.deepEqual(result.days[0].benchedPlayerIds,[3]);
  assert.deepEqual(result.players.map(row=>[row.player.id,row.games]),[[2,1],[1,.5]]);
  assert.equal(projectionSummary(result).issue,null);
  assert.equal(JSON.stringify(data),original);
  today.games[0].state="final"; today.games[0].remainingFraction=0;
  const final=projectTeam(data,1,schedule.windows[0],time,today);
  assert.equal(final.side.stats.PTS,120); // no double count of the completed game
  assert.equal(final.days[0].lockedSlots,1);
});

test("a started traded player remains with the old lineup and cannot count live for the new owner", () => {
  const {data,time,today} = changedOwnershipFixture();
  data.players[0].teamId=2;
  const oldTeam=projectTeam(data,1,schedule.windows[0],time,today);
  const newTeam=projectTeam(data,2,schedule.windows[0],time,today);
  assert.equal(oldTeam.side.stats.PTS,130);
  assert.equal(newTeam.issue,null);
  assert.equal(newTeam.liveGames,0);assert.equal(newTeam.games,1);
  assert.equal(newTeam.side.stats.PTS,100); // 80 scored + 20 tomorrow
});

test("before tipoff the scoring-day roster controls eligibility, then current ownership takes over tomorrow", () => {
  const {data,today} = changedOwnershipFixture();
  const time=Date.parse("2026-10-29T23:00:00Z");data.syncedAt=new Date(time).toISOString();
  today.games[0].state="scheduled";
  const result=projectTeam(data,1,schedule.windows[0],time,today);
  assert.equal(result.issue,null);
  assert.equal(result.days[0].lockedSlots,0);
  assert.deepEqual(result.days[0].selectedPlayerIds,[1]);
  assert.deepEqual(result.days[1].selectedPlayerIds,[2]);
  assert.equal(result.games,2);
});

test("a locked starter still has a full game left when the live feed confirms pregame", () => {
  const { data, time, today } = changedOwnershipFixture();
  today.games[0].state = "scheduled";
  today.games[0].remainingFraction = 1;
  const result = projectTeam(data, 1, schedule.windows[0], time, today);
  assert.equal(result.issue, null);
  assert.equal(result.games, 2);
  assert.equal(result.liveGames, 0);
  assert.equal(result.days[0].lockedSlots, 1);
  assert.deepEqual(result.days[0].selectedPlayerIds, [1]);
  assert.deepEqual(result.days[0].benchedPlayerIds, [3]);
  assert.equal(result.side.stats.PTS, 140);
});

test("missing lineup slots name the player and old snapshots remain conservative", () => {
  const {data,time,today} = changedOwnershipFixture();
  data.forecastSchedule.lineups![0].entries[0].slot=null;
  assert.match(projectTeam(data,1,schedule.windows[0],time,today).issue!,/Dropped starter/);
  delete data.forecastSchedule.lineups;
  const result=projectTeam(data,1,schedule.windows[0],time,today);
  assert.match(result.issue!,/New pickup/);assert.deepEqual(result.side.stats,{});
});

test("dated IR and bench placements never inherit the new owner's active slot", () => {
  for (const slot of ["IR","BE"]) {
    const {data,time,today} = changedOwnershipFixture();
    data.players[0].teamId=2;data.players[0].slot="PG";
    data.forecastSchedule.lineups![0].entries[0].slot=slot;
    const result=projectTeam(data,1,schedule.windows[0],time,today);
    assert.equal(result.issue,null);assert.equal(result.liveGames,0);
    assert.equal(result.days[0].lockedSlots,0);
    assert.ok(!result.players.some(row=>row.player.id===1));
  }
});


test("explicit IR selections leave unselected players inactive and respect free roster space", () => {
  const data = snapshot([player(1), player(2, {slot:"IR", status:"OUT"}), player(3, {slot:"IR", status:"ACTIVE"})]);
  data.league.rosterSlots = {PG:1, BE:1, IR:2};
  const baseline = previewRosterForecast(data, 1, schedule.windows[1], now, undefined, {scenario:"if_available", activatedPlayerIds:[]});
  assert.equal(baseline.projection.issue, null);
  assert.equal(baseline.projection.side.stats.PTS, 40);
  assert.deepEqual(baseline.projection.activationPlayerIds, []);
  const selected = previewRosterForecast(data, 1, schedule.windows[1], now, undefined, {scenario:"if_available", activatedPlayerIds:[2,999]});
  assert.equal(selected.pendingSlots, 0);
  assert.equal(selected.projection.side.stats.PTS, 80);
  assert.deepEqual(selected.projection.activationPlayerIds, [2]);
  assert.ok(selected.projection.exclusions.some(p => p.playerId === 3 && /not selected/.test(p.reason)));
  const conservative = previewRosterForecast(data, 1, schedule.windows[1], now, undefined, {scenario:"conservative", activatedPlayerIds:[2]});
  assert.equal(conservative.projection.side.stats.PTS, 40);
});

test("pending IR changes retain the unmodified roster forecast until all space is available", () => {
  const data = snapshot([player(1), player(2,{slot:"BE"}), player(3,{slot:"IR",status:"OUT"}), player(4,{slot:"IR",status:"OUT"})]);
  data.league.rosterSlots = {PG:1, BE:1, IR:2};
  const original = JSON.stringify(data);
  const options = {scenario:"if_available" as const, activatedPlayerIds:[3,4], omittedPlayerIds:[2]};
  const pending = previewRosterForecast(data,1,schedule.windows[1],now,undefined,options);
  assert.equal(pending.pendingSlots,1);
  assert.equal(pending.projection.issue,null);
  assert.equal(pending.projection.side.stats.PTS,80);
  assert.deepEqual(pending.projection.players.map(p=>p.player.id).sort(),[1,2]);
  assert.deepEqual(pending.projection.rosterExclusions,[]);
  assert.deepEqual(pending.projection.activationPlayerIds,[]);
  assert.ok(forecastScore(pending.projection,pending.projection));
  const ready = previewRosterForecast(data,1,schedule.windows[1],now,undefined,{...options,omittedPlayerIds:[1,2]});
  assert.equal(ready.pendingSlots,0);
  assert.deepEqual(ready.projection.activationPlayerIds,[3,4]);
  assert.deepEqual(ready.projection.players.map(p=>p.player.id).sort(),[3,4]);
  assert.equal(JSON.stringify(data),original);
});

test("IR preview keeps data errors visible, including in a capacity fallback", () => {
  const data = snapshot([player(1,{gamesPlayed:0,stats:{}}),player(2,{slot:"IR"})]);
  data.league.rosterSlots = {PG:1,IR:1};
  const result = previewRosterForecast(data,1,schedule.windows[1],now,undefined,{scenario:"if_available",activatedPlayerIds:[2]});
  assert.equal(result.pendingSlots,1);
  assert.match(result.projection.issue!,/Missing season stats/);
  assert.deepEqual(result.projection.side.stats,{});
  const unavailable = previewRosterForecast({...data,forecastSchedule:null},1,schedule.windows[1],now,undefined,{scenario:"if_available",activatedPlayerIds:[]});
  assert.match(unavailable.projection.issue!,/Schedule unavailable/);
});

test("independent injury choices reverse both teams' projections", () => {
  const data = snapshot([1, 2, 3, 4].map(id => player(id, { teamId: id <= 2 ? 1 : 2, status: "OUT" })));
  for (const homeIn of [true, false]) {
    const availabilityOverrides = { 1: homeIn, 2: homeIn, 3: !homeIn, 4: !homeIn };
    const points = [1, 2].map(id => projectTeam(data, id, schedule.windows[1], now, undefined, { availabilityOverrides }).side.stats.PTS);
    assert.deepEqual(points, homeIn ? [80, 0] : [0, 80]);
  }
});

test("a pending pickup on a full roster leaves the assigned lineup and IR capacity intact", () => {
  const data = snapshot([player(1), player(2, {slot:"BE"}), player(3, {slot:null}), player(4, {slot:"IR"})]);
  data.league.rosterSlots = {PG:1, BE:1, IR:1};
  const baseline = projectTeam(data, 1, schedule.windows[1], now);
  assert.equal(baseline.issue, null);
  assert.equal(baseline.side.stats.PTS, 80);
  assert.deepEqual(baseline.pendingRosterPlayers, [{playerId:3, name:"Player 3"}]);
  assert.deepEqual(baseline.rosterExclusions, []);
  const options = { activatedPlayerIds:[4], availabilityOverrides:{4:true} };
  const pending = previewRosterForecast(data, 1, schedule.windows[1], now, undefined, options);
  assert.equal(pending.pendingSlots, 1);
  assert.equal(pending.projection.side.stats.PTS, 80);
  const ready = projectTeam(data, 1, schedule.windows[1], now, undefined, {...options, omittedPlayerIds:[2]});
  assert.deepEqual(ready.players.map(row => row.player.id).sort(), [1,4]);
});

test("today's injury choices affect unstarted games and retain earned stats after tipoff", () => {
  const {data, time, today} = changedOwnershipFixture();
  data.players[0].status = "OUT";
  data.players[2].status = "OUT";
  data.forecastSchedule.slots = ["PG", "UTIL"];
  const result = projectTeam(data,1,schedule.windows[0],time,today, {availabilityOverrides:{1:true,2:false,3:true}});
  assert.equal(result.issue,null);
  assert.equal(result.side.stats.PTS,140); // 100 earned, 20 for the later game, 20 for tomorrow's healthy pickup
  assert.equal(result.liveGames,0);
  assert.equal(result.days[0].lockedSlots,1);
});
