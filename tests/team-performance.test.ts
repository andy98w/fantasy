import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MatchupPlayers } from "../components/league/matchup-players";
import { dailyPerformers } from "../lib/daily";
import demo from "../lib/demo.json";
import { normalizeScoreboard } from "../lib/nba";
import { snapshotSchema } from "../lib/schema";
import { performanceSummary, teamPerformance } from "../lib/team-performance";
import scoreboard from "./fixtures/nba-scoreboard.json";

const date = "2026-10-29";
const game = { ...normalizeScoreboard(scoreboard, date)[0], state: "final" as const };
function setup() {
  const data = snapshotSchema.parse(demo);
  const m = data.matchups[0];
  data.matchups = [m];
  data.matchupHistory = [];
  const player = data.players[0];
  const stats = { ...player.stats, TO: 0, PTS: 35, FGM: 12, FGA: 19 } as Record<string, number>;
  const line = { gameId: game.id, playerId: player.id, minutes: 35, stats };
  m.result = "HOME";
  m.home.performanceComplete = true;
  m.home.performers = [{ playerId: player.id, name: "Credited Player", stats: {
    ...Object.fromEntries(Object.entries(stats).map(([k,v]) => [k,v * 2])), GP: 2,
  } }];
  return { data, m, player, line };
}

test("weekly delta sums Surprises for credited games even after player changes teams", () => {
  const { data, m, player, line } = setup();
  player.teamId = m.away.teamId;
  player.slot = "PG";
  const expected = dailyPerformers(data, [line], [game])[0].delta!;
  player.teamId = null;
  data.matchupHistory.push({ ...m, result: "UNDECIDED" });
  const { weeks } = teamPerformance(data);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].opponentId, m.away.teamId);
  assert.equal(weeks[0].final, true);
  assert.equal(weeks[0].games, 2);
  assert.ok(expected > 0 && Math.abs(weeks[0].delta! - expected * 2) < 1e-8);
  m.home.performanceComplete = false;
  assert.equal(teamPerformance(data).weeks[0].delta, null);
});

test("a partial comparison excludes low-sample games and never affects the completed rate", () => {
  const { data, m } = setup();
  const row = teamPerformance(data).weeks[0];
  m.home.performers.push({ playerId: -1, name: "No average", stats: { GP: 1, PTS: 50 } });
  const partial = teamPerformance(data).weeks[0];
  assert.equal(partial.delta, row.delta);
  assert.equal(partial.excluded, 1);
  const sample = [partial, { ...row, final: false }, { ...row, delta: null }];
  assert.equal(performanceSummary(sample).perGame, null);
  assert.deepEqual(performanceSummary([...sample, { ...row, delta: -2 }, { ...row, games: 4, delta: 8 }]),
    { count: 2, above: 1, perGame: 1 });
});

test("daily history uses active slots on that date, final games and the original opponent", () => {
  const { data, m, player, line } = setup();
  const entry = { playerId: player.id, slot: "BE" };
  data.forecastSchedule = { lineupDate: date, windows: [{ period: m.period, start: date, end: date }],
    games: [], pairs: [], slots: ["PG"], lineups: [{ teamId: m.home.teamId, entries: [entry] }] };
  const today = { date, games: [game], performances: [line], fetchedAt: null, status: "ready" as const, boxscoreStatus: "ready" as const };
  assert.equal(teamPerformance(data, today).days.length, 0);
  entry.slot = "PG";
  assert.equal(teamPerformance(data, { ...today, games: [{ ...game, state: "live" }] }).days.length, 0);
  const result = teamPerformance(data, today);
  assert.equal(result.days[0].opponentId, m.away.teamId);
  assert.equal(result.days[0].delta, result.weeks[0].delta! / 2);
  const old = { ...m, id: 500, period: m.period - 1, away: { ...m.away, teamId: 45 } };
  data.matchupHistory.push(old);
  data.teamDays = [{ period: old.period, date: "2026-10-22", teams: [
    { teamId: m.home.teamId, playerIds: [player.id], stats: line.stats },
  ] }];
  assert.deepEqual(teamPerformance(data, today).days.map(r => r.opponentId), [m.away.teamId, 45]);
});

test("Records shows only credited players and keeps restored points separate", () => {
  const { data, m } = setup();
  m.home.performanceComplete = false;
  m.home.statCorrections = [{ id: "1", date, label: "Manual", stats: { PTS: 25 } }];
  m.home.performers.push({ playerId: -1, name: "Unused Player", stats: { GP: 0 } });
  const html = renderToStaticMarkup(createElement(MatchupPlayers, {
    archive: true, players: data.players, teams: data.teams, matchup: m, onPlayer: () => {},
  }));
  assert.match(html, /Credited Player/);
  assert.match(html, /Restored totals have no player breakdown/);
  assert.doesNotMatch(html, /Unused Player|Current status|Player stats period/);
});
