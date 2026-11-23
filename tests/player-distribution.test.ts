import test from "node:test";
import assert from "node:assert/strict";
import { gameMetric, gameRange, metricValue } from "../lib/player-distribution";
import type { PlayerGame } from "../lib/player-games";
import type { Player } from "../lib/schema";
const team = { id: "1", abbrev: "BOS", name: "Boston", logo: null, score: 100 };
const game = (i: number, stats: Record<string, string> = {}): PlayerGame => ({
  game: { id: String(i), state: "final", startsAt: "2026-11-01T00:00:00Z", detail: "Final", home: team, away: {...team, id: "2"} },
  opponent: "vs BOS", result: "W", stats: {minutes: "30", points: String(i), ...stats},
});
test("empirical ranges use completed played games, deduplicate IDs and need eight valid samples",()=>{
 const games=Array.from({length:10},(_,i)=>game(i+1));
 assert.deepEqual(gameRange(games,"PTS"),{low:3.25,high:7.75,median:5.5,games:10});
 assert.equal(gameRange(games.slice(0,7),"PTS"),null);
 assert.equal(gameRange([...games,game(1),game(20,{minutes:"0",points:"99"}),game(30,{points:"—"})],"PTS")?.games,10);
 assert.equal(gameRange(games.map(g=>({...g,game:{...g.game,state:"live"}})),"PTS"),null);
});
test("shooting ranges exclude zero attempts and missing data, preserve real zero makes",()=>{
 assert.equal(gameMetric(game(1,{"freeThrowsMade-freeThrowsAttempted":"0-0"}),"FT%"),null);
 assert.equal(gameMetric(game(1,{"freeThrowsMade-freeThrowsAttempted":"0-4"}),"FT%"),0);
 assert.equal(gameMetric(game(1,{"fieldGoalsMade-fieldGoalsAttempted":"5-10"}),"FG%"),.5);
 assert.equal(gameMetric(game(1,{"fieldGoalsMade-fieldGoalsAttempted":"12-10"}),"FG%"),null);
 assert.equal(gameMetric(game(1,{"threePointFieldGoalsMade-threePointFieldGoalsAttempted":"0-0"}),"3PM"),0);
 assert.equal(gameMetric(game(1,{minutes:"30:30"}),"MIN"),30.5);
 assert.equal(gameMetric(game(1),"Power"),null);
 assert.equal(gameMetric(game(1,{"fieldGoalsMade-fieldGoalsAttempted":"5-10"}),"FGA"),10);
 assert.equal(gameMetric(game(1,{"fieldGoalsMade-fieldGoalsAttempted":"5-10"}),"FGM"),5);
 assert.equal(gameMetric(game(1,{"freeThrowsMade-freeThrowsAttempted":"0-0"}),"FTA"),0);
 assert.equal(gameMetric(game(1,{"freeThrowsMade-freeThrowsAttempted":"2-4"}),"FTM"),2);
 assert.equal(gameMetric(game(1),"FGA"),null);
});
test("chart values preserve zeros and never substitute unknowns",()=>{
 const p={stats:{PTS:0,AST:null},power:null,percentRostered:0} as unknown as Player;
 assert.equal(metricValue(p,"PTS"),0);assert.equal(metricValue(p,"AST"),null);assert.equal(metricValue(p,"Power"),null);assert.equal(metricValue(p,"% rostered"),0);
});
