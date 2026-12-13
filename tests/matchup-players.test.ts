import test from "node:test";
import assert from "node:assert/strict";
import { snapshotSchema } from "../lib/schema";
import { matchupPlayers, sortMatchupPlayers, todayMatchupPlayers, matchupGameLabel, matchupPlayerGroups, matchupPlayerDay, matchupPlayerPeriods } from "../lib/matchup-players";
import { nextDate, type TodayData, type NbaGame } from "../lib/nba";
import demo from "../lib/demo.json";

const date = "2026-11-02";
const game: NbaGame = { id: "today", startsAt: "2026-11-03T00:00:00Z", state: "live", detail: "4:20 - 3rd",
  home: { id: "1", abbrev: "NYK", name: "Knicks", score: 70, logo: null },
  away: { id: "2", abbrev: "WAS", name: "Wizards", score: 68, logo: null } };

test("daily view keeps the last played slate through empty days and delayed tips, then switches globally", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const player = { ...snapshot.players[0], teamId: matchup.home.teamId, nbaTeam: "NYK" };
  const previous = { date: "2026-11-01", fetchedAt: null, status: "ready" as const,
    games: [{ ...game, id: "previous", startsAt: "2026-11-02T01:00:00Z", state: "final" as const }],
    performances: [{ playerId: player.id, gameId: "previous", minutes: 30, stats: { PTS: 25 } }] };
  const morning: TodayData = { date, fetchedAt: null, status: "ready", games: [], performerDay: previous };
  assert.equal(matchupPlayerDay(morning, date), previous);
  const beforeTip = matchupPlayerPeriods(morning, date);
  assert.deepEqual([beforeTip.statsLabel, beforeTip.scheduleLabel, beforeTip.scheduleDate], ["Yesterday", "Today", date]);
  const selected = matchupPlayerDay(morning, date)!;
  assert.equal(todayMatchupPlayers(matchup, [player], selected, selected.date)[0].stats.PTS, 25);
  for (const state of ["scheduled", "delayed", "postponed", "cancelled"] as const) {
    assert.equal(matchupPlayerDay({ ...morning, games: [{ ...game, state }] }, date), previous);
  }
  for (const state of ["live", "final", "suspended"] as const) {
    // The first game has neither fantasy team's players; still leave the recap.
    const started = { ...morning, games: [{ ...game, state, home: { ...game.home, abbrev: "LAL" }, away: { ...game.away, abbrev: "BOS" } }], performances: [] };
    assert.equal(matchupPlayerDay(started, date), started);
    const afterTip = matchupPlayerPeriods(started, date);
    assert.deepEqual([afterTip.statsLabel, afterTip.scheduleLabel, afterTip.scheduleDate], ["Today", "Tomorrow", nextDate(date)]);
    assert.deepEqual(todayMatchupPlayers(matchup, [player], matchupPlayerDay(started, date), date), []);
  }
  const recapRows = todayMatchupPlayers(matchup, [{ ...player, slot: "BE" }], selected, selected.date);
  assert.equal(matchupPlayerGroups(recapRows, true, true)[0].label, "Lineup slot unavailable");
});

test("recap selection respects Pacific date, failed feeds, and loader's started-day latch", () => {
  const previous = { date: "2026-11-01", fetchedAt: null, status: "stale" as const,
    games: [{ ...game, startsAt: "2026-11-02T01:00:00Z", state: "final" as const }] };
  const morning: TodayData = { date, fetchedAt: null, status: "ready", games: [], performerDay: previous };
  assert.equal(matchupPlayerDay(morning, date)?.status, "stale");
  assert.equal(matchupPlayerDay({ ...morning, games: previous.games }, date), previous);
  assert.equal(matchupPlayerDay({ ...morning, date: "2026-11-01" }, date), undefined);
  assert.equal(matchupPlayerDay(undefined, date), undefined);
  for (const bad of [{ ...previous, status: "error" as const }, { ...previous, date: "2026-11-04" }, { ...previous, games: [] }]) {
    const current = { ...morning, performerDay: bad };
    assert.equal(matchupPlayerDay(current, date), current);
  }
  const latched: TodayData = { ...morning, status: "error", performerDay: { ...morning, date } };
  assert.equal(matchupPlayerDay(latched, date), latched);
});

test("Today separates fantasy bench/IR by slot without changing earned weekly totals or stat sort order", () => {
  const player = snapshotSchema.parse(demo).players[0];
  const rows = [
    { slot: "BE", status: "ACTIVE", pts: 40 },
    { slot: "PG", status: "OUT", pts: 30 },
    { slot: "13", status: "ACTIVE", pts: 20 },
    { slot: "UTIL", status: "ACTIVE", pts: 10 },
    { slot: "12", status: "ACTIVE", pts: 5 },
    { slot: null, status: "ACTIVE", pts: 3 },
  ].map((entry, i) => ({ playerId: i, name: `Player ${i}`, teamId: 1, stats: { PTS: entry.pts }, player: { ...player, id: i, slot: entry.slot, status: entry.status } }));
  const groups = matchupPlayerGroups(rows, true);
  assert.deepEqual(groups.map(group => group.key), ["active", "inactive", "unknown"]);
  assert.deepEqual(groups[0].rows.map(row => row.stats.PTS), [30, 10]);
  assert.deepEqual(groups[1].rows.map(row => row.stats.PTS), [40, 20, 5]);
  assert.deepEqual(groups[2].rows.map(row => row.stats.PTS), [3]);
  assert.deepEqual(matchupPlayerGroups(rows, false), [{ key: "week", label: null, rows }]);
  assert.deepEqual(matchupPlayerGroups([rows[0]], true).map(group => group.key), ["inactive"]);
});

test("today rows use only today's NBA stats and current ownership, including bench and IR", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const player = { ...snapshot.players[0], teamId: matchup.home.teamId, nbaTeam: "NY", slot: "BE", stats: { PTS: 999 } };
  const off = { ...player, id: 9876, nbaTeam: "BOS" };
  const inactive = { ...player, id: 9877, status: "OUT", slot: "IR", teamId: matchup.away.teamId };
  matchup.home.performers = [{ playerId: player.id, name: player.name, stats: { PTS: 100 } }];
  const today: TodayData = { date, fetchedAt: null, status: "ready", games: [game], performances: [
    { playerId: player.id, gameId: game.id, minutes: 22.5, stats: { PTS: 12, FGM: 4, FGA: 10, FTM: 0, FTA: 0, STL: 0 } },
    { playerId: off.id, gameId: "yesterday", minutes: 40, stats: { PTS: 50 } },
  ] };
  const rows = todayMatchupPlayers(matchup, [player, off, inactive], today, date);
  assert.deepEqual(rows.map(row => row.playerId), [player.id, inactive.id]);
  assert.equal(rows[0].stats.PTS, 12);
  assert.equal(rows[0].stats.MIN, 22.5);
  assert.equal(rows[0].stats["FG%"], .4);
  assert.equal(rows[0].stats["FT%"], null);
  assert.equal(rows[0].stats.STL, 0);
  assert.deepEqual(rows[1].stats, {});
  assert.equal(rows[1].teamId, matchup.away.teamId);
  assert.equal(matchupPlayers(matchup, [player])[0].stats.PTS, 100);
  assert.equal(matchupGameLabel(game, false), "In progress");
  assert.equal(matchupGameLabel(game, true), "Last seen live");
});

test("daily row builder only uses the explicitly selected date and never invents pregame stats", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const player = { ...snapshot.players[0], teamId: matchup.home.teamId, nbaTeam: "NYK" };
  const recap = { date: "2026-11-01", fetchedAt: null, status: "ready" as const, games: [game], performances: [{ playerId: player.id, gameId: game.id, minutes: 30, stats: { PTS: 50 } }] };
  const today: TodayData = { date, fetchedAt: null, status: "ready", games: [{ ...game, state: "scheduled" }], performerDay: recap };
  const rows = todayMatchupPlayers(matchup, [player], today, date);
  assert.deepEqual(rows[0].stats, {});
  assert.match(matchupGameLabel(rows[0].game!, false), /4:00 PM PT/);
  assert.deepEqual(todayMatchupPlayers(matchup, [player], recap, date), []);
  assert.deepEqual(todayMatchupPlayers(matchup, [player], { ...today, status: "error" }, date), []);
  assert.deepEqual(todayMatchupPlayers(matchup, [player], { ...today, games: [{ ...game, startsAt: "2026-11-02T01:00:00Z" }] }, date), []);
  for (const state of ["final", "postponed", "cancelled"] as const) {
    const row = todayMatchupPlayers(matchup, [player], { ...today, games: [{ ...game, state, detail: "" }] }, date)[0];
    assert.doesNotMatch(matchupGameLabel(row.game!, false), /In progress/);
    assert.deepEqual(row.stats, {});
  }
});

test("weekly rows retain credited team after a trade and never substitute season averages", () => {
  const snapshot = snapshotSchema.parse(demo);
  const matchup = snapshot.matchups[0];
  const traded = { ...snapshot.players[0], teamId: matchup.away.teamId, stats: { PTS: 999 } };
  matchup.home.performers = [{ playerId: traded.id, name: traded.name, stats: { PTS: 12, GP: 1, TO: 0 } }];
  matchup.home.performanceComplete = false;
  matchup.away.performers = [];
  const rows = matchupPlayers(matchup, [traded]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].teamId, matchup.home.teamId);
  assert.equal(rows[0].stats.PTS, 12);
  assert.equal(rows[1].stats.PTS, undefined);
  assert.equal(rows.filter(r => r.teamId === matchup.away.teamId).length, 1);
  assert.deepEqual(sortMatchupPlayers(rows, "TO", false).map(r => r.stats.TO), [0, undefined]);
  assert.deepEqual(sortMatchupPlayers(rows, "PTS", true).map(r => r.stats.PTS), [12, undefined]);
});

test("weekly sorting handles percentages, ties and missing values in both directions", () => {
  const rows = [
    { playerId: 1, name: "B", teamId: 1, stats: { "FG%": .5 } },
    { playerId: 2, name: "C", teamId: 1, stats: { "FG%": null } },
    { playerId: 3, name: "A", teamId: 1, stats: { "FG%": .5 } },
    { playerId: 4, name: "D", teamId: 1, stats: { "FG%": .7 } },
  ];
  assert.deepEqual(sortMatchupPlayers(rows, "FG%", true).map(r => r.name), ["D", "A", "B", "C"]);
  assert.deepEqual(sortMatchupPlayers(rows, "FG%", false).map(r => r.name), ["A", "B", "D", "C"]);
});


test("recap uses dated ownership and slots after moves, never today's bench or IR", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const original = { ...snapshot.players[0], nbaTeam: "NYK", teamId: matchup.home.teamId, slot: "PG" };
  const benched = { ...original, id: 98765, name: "Benched yesterday", slot: "BE" };
  const slate = { date, fetchedAt: null, status: "ready" as const, games: [game], performances: [
    {playerId: original.id, gameId: game.id, minutes: 35, stats: {PTS:27}},
    {playerId: benched.id, gameId: game.id, minutes: 20, stats: {PTS:15}},
  ] };
  const saved = {date, capturedAt:"2026-11-03T08:00:00Z", players:[original,benched], lineups:[
    {teamId:matchup.home.teamId,entries:[{playerId:original.id,slot:"PG"},{playerId:benched.id,slot:"BE"}]},
  ]};
  const current = [{...original,teamId:matchup.away.teamId,slot:"IR"}, {...benched,slot:"UTIL"}];
  const rows = todayMatchupPlayers(matchup,current,slate,date,saved);
  assert.deepEqual(rows.map(row=>row.teamId),[matchup.home.teamId,matchup.home.teamId]);
  assert.equal(rows[0].player?.slot,"IR"); // Current profile is still available to click.
  const groups = matchupPlayerGroups(rows,true,true);
  assert.deepEqual(groups.map(group=>group.key),["active","inactive"]);
  assert.equal(groups[0].rows[0].stats.PTS,27);
  assert.equal(groups[1].rows[0].playerId,benched.id);
  const dropped = todayMatchupPlayers(matchup,[],slate,date,saved);
  assert.equal(dropped[0].playerId,original.id);
  for (const unavailable of [undefined,{...saved,date:"2026-11-01"},{...saved,capturedAt:"2026-11-02T15:00:00Z"}]) {
    const unknown = todayMatchupPlayers(matchup,current,slate,date,unavailable);
    assert.deepEqual(matchupPlayerGroups(unknown,true,true).map(group=>group.key),["unknown"]);
  }
});


test("Tomorrow uses the next Pacific date across year rollover and keeps scheduled stats empty", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const tomorrow = nextDate("2026-12-31");
  assert.equal(tomorrow, "2027-01-01");
  const player = { ...snapshot.players[0], teamId: matchup.home.teamId, nbaTeam: "NYK", slot: "BE" };
  const scheduled: NbaGame = { ...game, state: "scheduled", startsAt: "2027-01-02T03:00:00Z" };
  const slate = { date: tomorrow, status: "ready" as const, fetchedAt: null, games: [scheduled] };
  const rows = todayMatchupPlayers(matchup, [player, { ...player, id: 9999, nbaTeam: "BOS" }], slate, tomorrow);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].stats, {});
  assert.match(matchupGameLabel(rows[0].game!, false), /7:00 PM PT/);
  assert.equal(matchupPlayerGroups(rows, true)[0].key, "inactive");
  assert.deepEqual(todayMatchupPlayers(matchup, [player], slate, "2026-12-31"), []);
});

test("a same-day drop keeps the dated lineup slot and stats until the scoring day changes", () => {
  const snapshot = snapshotSchema.parse(demo), matchup = snapshot.matchups[0];
  const dropped = { ...snapshot.players[0], teamId: null, slot: null, nbaTeam: "NYK" };
  const pickup = { ...dropped, id: dropped.id + 1, teamId: matchup.home.teamId, slot: "PF" };
  const players = [dropped, pickup];
  const lineup = { date, capturedAt: "2026-11-02T15:00:00Z", players,
    lineups: [{ teamId: matchup.home.teamId, entries: [{ playerId: dropped.id, slot: "PF" }] }] };
  const slate: TodayData = { date, fetchedAt: null, status: "ready", games: [game],
    performances: [{ playerId: dropped.id, gameId: game.id, minutes: 20, stats: { PTS: 11 } }] };
  for (const state of ["scheduled", "live", "final"] as const) {
    const rows = todayMatchupPlayers(matchup, players, { ...slate, games: [{ ...game, state }] }, date, lineup, date);
    assert.deepEqual(rows.map(r => [r.playerId, r.teamId, r.lineupSlot, r.stats.PTS]),
      [[dropped.id, matchup.home.teamId, "PF", state === "scheduled" ? undefined : 11]]);
  }
  const tomorrow = nextDate(date);
  const next = { ...slate, date: tomorrow, games: [{ ...game, startsAt: "2026-11-04T00:00:00Z" }] };
  assert.deepEqual(todayMatchupPlayers(matchup, players, next, tomorrow, lineup, date).map(r => r.playerId), [pickup.id]);
});
