import test from "node:test";
import assert from "node:assert/strict";
import { espnCreditReader, officialCredits } from "../lib/stream-credits";
import { updateGameStream, type StreamSnapshot } from "../lib/matchup-stream";

test("a made three credits the shooter and a separately identified assister", () => {
  const changes = [{playerId:1, changes:{PTS:3,"3PM":1,FGM:1,FGA:1}}, {playerId:2, changes:{AST:1}}];
  const ids = new Map([[100,1],[101,2]]);
  assert.deepEqual(officialCredits({actionType:"3pt",shotResult:"Made",personId:100,assistPersonId:101}, ids), changes);
  assert.deepEqual(officialCredits({actionType:"rebound",personId:999}, ids), []);
  const espn = espnCreditReader([{id:1,name:"José Jones"},{id:2,name:"Joe Smith"}]);
  assert.deepEqual(espn({text:"Jose Jones makes 25-foot three point jumper (Joe Smith assists)"}), changes);
  assert.deepEqual(espn({text:"Joe Smith blocks Jose Jones's layup"}), [{playerId:2,changes:{BLK:1}}, {playerId:1,changes:{FGA:1}}]);
  assert.deepEqual(espn({text:"Jose Jones bad pass turnover (Joe Smith steals)"}), [{playerId:1,changes:{TO:1}},{playerId:2,changes:{STL:1}}]);
});

test("box-score fallback emits only observed changes and replaces them when play history returns", () => {
  const make = (minute:number, pts:number):StreamSnapshot => ({gameId:"game",stale:false,final:false,plays:null,
    fetchedAt:new Date(minute * 60_000).toISOString(),totals:[{playerId:9,stats:{PTS:pts,REB:1}}]});
  const initial = updateGameStream(undefined, make(1,8));
  assert.equal(initial.events.length,0);
  const plus = updateGameStream(initial,make(2,11));
  assert.deepEqual(plus.events[0].credits,[{playerId:9,changes:{PTS:3}}]);
  assert.equal(updateGameStream(plus,make(2,11)).events.length,1);
  assert.equal(updateGameStream(plus,make(1,8)),plus);
  const minus = updateGameStream(plus,make(3,10));
  assert.deepEqual(minus.events[1].credits,[{playerId:9,changes:{PTS:-1}}]);
  const official = {...plus.events[0], id:"play5",clock:"Q2 8:02"};
  const corrected = {...official,credits:[{playerId:9,changes:{PTS:2}}]};
  const first = updateGameStream(minus,{...make(4,10),plays:[official]});
  assert.deepEqual(updateGameStream(first,{...make(5,10),plays:[corrected]}).events,[corrected]);
});

test("ESPN stream credits resolve omitted suffixes in every role and skip conflicting identities", () => {
  const bobby = { id: 1, name: "Bobby Portis" };
  const junior = { id: 2, name: "Gary Trent Jr." };
  const read = espnCreditReader([bobby, junior]);
  assert.deepEqual(read({ text: "Bobby Portis Jr. makes layup (Gary Trent assists)" }), [
    { playerId: 1, changes: { PTS: 2, FGM: 1, FGA: 1 } }, { playerId: 2, changes: { AST: 1 } }
  ]);
  assert.deepEqual(read({ text: "Gary Trent bad pass turnover (Bobby Portis Jr. steals)" }), [
    { playerId: 2, changes: { TO: 1 } }, { playerId: 1, changes: { STL: 1 } }
  ]);
  assert.deepEqual(read({ text: "Gary Trent Sr. bad pass turnover" }), []);
  const ambiguous = espnCreditReader([junior, { id: 3, name: "Gary Trent Sr." }]);
  assert.deepEqual(ambiguous({ text: "Gary Trent defensive rebound" }), []);
  assert.deepEqual(ambiguous({ text: "Gary Trent Jr. offensive foul turnover" }), [{ playerId: 2, changes: { TO: 1 } }]);
});
