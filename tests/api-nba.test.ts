import test from "node:test";
import assert from "node:assert/strict";
import { apiNbaGames, apiNbaBox, apiNbaResponse, gameOnDay } from "../lib/api-nba";
import { createApiNbaRequest, type NbaBudgetStore } from "../lib/api-nba-store";
import { createNbaProvider } from "../lib/nba-provider";
import { validGameId } from "../lib/game-boxscore";
import type { PerformanceDay } from "../lib/nba";
const rawGame = { id: 42, league: "standard", date: { start: "2026-12-03T03:00:00Z" }, status: { short: 2, long: "In Play", clock: "06:00" }, periods: { current: 3, total: 4 }, teams: { home: { id: 1, name: "Boston Celtics", code: "BOS" }, visitors: { id: 2, name: "New York Knicks", code: "NYK" } }, scores: { home: { points: 60 }, visitors: { points: 58 } } };
const game = apiNbaGames([rawGame])[0];
const row = { player: { id: 8, firstname: "Jalen", lastname: "Brunson" }, team: rawGame.teams.visitors, game: { id: 42 }, min: "21:30", points: 14, fgm: 5, fga: 10, ftm: 2, fta: 2, tpm: 2, tpa: 3, totReb: 3, assists: 4, pFouls: 2, steals: 1, turnovers: 2, blocks: 0, plusMinus: "-2", comment: null };
const homeRow = { ...row, player: { id: 9, firstname: "Jayson", lastname: "Tatum" }, team: rawGame.teams.home };
const identities = [{ id: 3934672, name: "Jalen Brunson", nbaTeam: "NYK" }, { id: 4065648, name: "Jayson Tatum", nbaTeam: "BOS" }];
const at = "2026-12-03T04:00:00.000Z";
test("API-NBA validates envelopes, maps states and keeps source IDs separate", () => {
  assert.throws(() => apiNbaResponse({ errors: { requests: "limit" }, response: [] }));
  assert.throws(() => apiNbaResponse({ response: [] }));
  assert.equal(game.id, "apinba-42"); assert.equal(validGameId(game.id), true);
  assert.equal(validGameId("42"), false); assert.equal(validGameId("apinba-0"), false);
  assert.equal(game.remainingFraction, 0.375);
  assert.equal(gameOnDay(game, "2026-12-02"), true);
  assert.equal(gameOnDay(game, "2026-12-03"), false);
  assert.equal(apiNbaGames([{ ...rawGame, status: { ...rawGame.status, short: 4 } }])[0].state, "postponed");
  assert.throws(() => apiNbaGames([{ ...rawGame, date: { start: "bad" } }]));
});
test("API-NBA joins only unique names AND teams, preserving unmatched box rows without fake identities", () => {
  const result = apiNbaBox([row, homeRow], game, identities, at);
  assert.equal(result.partial, false); assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].playerId, 3934672); assert.equal(result.lines[0].minutes, 21.5);
  assert.equal(result.lines[0].stats.FGA, 10); assert.equal(result.lines[0].stats.PF, 2);
  assert.equal(result.box.teams[0].players[0].starterKnown, false);
  assert.equal(result.box.teams[0].players[0].onCourt, undefined);
  const ambiguous = apiNbaBox([row, homeRow], game, [...identities, { ...identities[0], id: 55 }], at);
  assert.equal(ambiguous.partial, true); assert.equal(ambiguous.box.teams[0].players[0].id, -8); assert.equal(ambiguous.lines.length, 1);
  assert.equal(apiNbaBox([row, homeRow], game, identities.map(p => ({ ...p, nbaTeam: "LAL" })), at).lines.length, 0);
  assert.throws(() => apiNbaBox([row, { ...homeRow, game: { id: 43 } }], game, identities, at));
  assert.throws(() => apiNbaBox([row, { ...homeRow, fgm: 99 }], game, identities, at));
  assert.throws(() => apiNbaBox([row], game, identities, at));
});
test("missing stats aren't zeros, and live nonparticipants aren't labeled DNP", () => {
  const result = apiNbaBox([{ ...row, min: null, comment: "Coach's decision" }, { ...homeRow, points: null }], game, identities, at);
  assert.equal(result.lines.length, 0); assert.equal(result.partial, true);
  assert.equal(result.box.teams[0].players[0].didNotPlay, false);
  assert.equal(result.box.teams[1].players[0].stats.points, "—");
});
test("request client coalesces callers, uses stored timestamps, counts failed attempts and fails closed", async () => {
  let calls = 0, claims = 0, now = Date.parse(at), allow = true;
  let saved: { payload: unknown; fetchedAt: number } | null = null;
  const store: NbaBudgetStore = { cooldown: async () => {}, read: async () => saved, claim: async () => { claims++; return allow; }, save: async (_, payload) => { saved = { payload, fetchedAt: now }; } };
  let fail = false;
  const request = createApiNbaRequest("private", store, (async () => { calls++; return Response.json({ errors: fail ? { requests: "quota" } : [], response: [rawGame] }); }) as typeof fetch, () => now);
  await Promise.all([request("/games?id=42", 1000), request("/games?id=42", 1000)]);
  assert.equal(calls, 1); assert.equal(claims, 1);
  now += 500; assert.equal((await request("/games?id=42", 1000)).fetchedAt, at);
  now += 1000; fail = true;
  assert.equal((await request("/games?id=42", 1000)).stale, true); assert.equal(claims, 2);
  allow = false; now += 1000;
  assert.equal((await request("/games?id=42", 1000)).stale, true); assert.equal(calls, 2);
  now += 86_400_000; await assert.rejects(request("/games?id=42", 1000));
  await assert.rejects(request("/other?secret=1", 1000));
  const unavailable = createApiNbaRequest("private", { ...store, read: async () => { throw new Error("db down"); } }, (async () => { throw new Error("must not fetch"); }) as typeof fetch);
  await assert.rejects(unavailable("/games?id=42", 1000), /db down/);
});
test("provider combines UTC feeds, aligns daily stats, and preserves ESPN fallback", async () => {
  const errorDay: PerformanceDay = { date: "2026-12-02", fetchedAt: null, status: "error", games: [] };
  let down = false, espnCalls = 0;
  const provider = createNbaProvider({ clock: () => Date.parse(at), players: async () => identities,
    api: async path => { if (down) throw new Error("quota"); return { rows: path.includes("statistics") ? [row, homeRow] : path.includes("2026-12-02") ? [] : [rawGame], fetchedAt: at, stale: false }; },
    espnDay: async () => { espnCalls++; return errorDay; }, espnToday: async () => errorDay, espnBox: async () => { throw new Error("espn blocked"); } });
  const today = await provider.today();
  assert.equal(today.games.length, 1); assert.equal(today.performances?.length, 2); assert.equal(today.boxscoreStatus, "ready");
  assert.equal(today.performances?.[0].gameId, today.games[0].id);
  assert.equal((await provider.boxscore(game.id)).teams.length, 2);
  assert.equal(espnCalls, 0); down = true;
  assert.equal((await provider.scoreboard("2026-12-02")).status, "error"); assert.equal(espnCalls, 1);
});

test("individual game failures fall back to ESPN with consistent game/team IDs", async () => {
  let statRequests = 0;
  const espnGame = { ...game, id: "401234567", home: { ...game.home, id: "2" }, away: { ...game.away, id: "18" } };
  const original = apiNbaBox([row, homeRow], game, identities, at).box;
  const provider = createNbaProvider({ clock: () => Date.parse(at), players: async () => identities,
    api: async path => { if (path.includes("statistics")) { statRequests++; throw new Error("quota"); } return { rows: [rawGame], fetchedAt: at, stale: false }; },
    espnDay: async date => ({ date, games: [espnGame], fetchedAt: at, status: "ready" }),
    espnToday: async () => { throw new Error("whole-slate fallback should not be needed"); },
    espnBox: async id => { assert.equal(id, espnGame.id); return { ...original, game: espnGame,
      teams: original.teams.map(t => ({ ...t, id: t.id === game.home.id ? "2" : "18" })),
      shotReport: { available: true, shots: [], duration: 2880, expected: { "2": 10, "18": 10 }, skipped: 0 },
      playByPlay: { available: true, skipped: 0, plays: [{ id: "1", period: 1, clock: "11:00", elapsed: 60, sequence: 1, text: "Shot", teamId: "18", scoring: true, awayScore: 2, homeScore: 0 }] },
    }; },
  });
  const day = await provider.today();
  assert.equal(statRequests, 1, "failed stats should go straight to fallback, not repeat API-NBA");
  assert.equal(day.boxscoreStatus, "ready");
  assert.equal(day.performances?.length, 2);
  assert.equal(day.performances?.[0].gameId, game.id);
  const box = await provider.boxscore(game.id);
  assert.equal(box.source, "espn");
  assert.equal(box.game.id, game.id);
  assert.equal(box.teams[0].id, game.away.id);
  assert.equal(box.shotReport?.expected[game.home.id], 10);
  assert.equal(box.playByPlay?.plays[0].teamId, game.away.id);
});

test("cross-provider fixtures match only the same teams on the same Pacific day", async () => {
  const { sameNbaGame } = await import('../lib/nba');
  const { playerGameHistory } = await import('../lib/current-player-game');
  const other = { ...game, id: "401234567" };
  assert.equal(sameNbaGame(game, other), true);
  assert.equal(sameNbaGame(game, { ...other, startsAt: "2026-12-04T03:00:00Z" }), false);
  assert.equal(sameNbaGame(game, { ...other, home: other.away, away: other.home }), false);
  assert.equal(sameNbaGame(game, { ...other, home: "BOS", away: "NY" }), true);
  const history = [{ game: { ...other, state: "final" as const }, opponent: "@ BOS", result: "L", stats: { points: "14" } }];
  const result = playerGameHistory(identities[0], history, { date: "2026-12-02", games: [{ ...game, state: "final" }], fetchedAt: at, status: "ready" });
  assert.equal(result.current?.stats.points, "14");
  assert.equal(result.history.length, 0);
});

test("API-NBA restores known NBA logos, including abbreviation aliases", () => {
  assert.match(game.home.logo!, /\/bos\.png$/);
  assert.match(game.away.logo!, /\/ny\.png$/);
  for (const [code, file] of [["MEM", "mem"], ["DET", "det"], ["GS", "gs"], ["NOP", "no"], ["UTAH", "utah"], ["WAS", "wsh"], ["SAS", "sa"]]) {
    const mapped = apiNbaGames([{ ...rawGame, teams: { ...rawGame.teams, home: { ...rawGame.teams.home, code } } }])[0];
    assert.equal(mapped.home.logo, `https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/${file}.png`);
  }
  assert.equal(apiNbaGames([{ ...rawGame, teams: { ...rawGame.teams, home: { ...rawGame.teams.home, code: "UNKNOWN" } } }])[0].home.logo, null);
});

test("abbreviated first names resolve only with a unique surname and NBA team", () => {
  const abbreviated = { ...row, player: { ...row.player, firstname: "C.", lastname: "Coward" } };
  const cedric = { id: 4903027, name: "Cedric Coward", nbaTeam: "NYK" };
  const result = apiNbaBox([abbreviated, homeRow], game, [...identities, cedric], at);
  assert.equal(result.box.teams[0].players[0].id, cedric.id);
  assert.equal(result.box.teams[0].players[0].name, cedric.name);
  assert.equal(result.lines[0].playerId, cedric.id);
  for (const candidates of [[{ ...cedric, nbaTeam: "MEM" }], [cedric, { ...cedric, id: 123, name: "Chris Coward" }]]) {
    const unmatched = apiNbaBox([abbreviated, homeRow], game, [...identities, ...candidates], at);
    assert.equal(unmatched.box.teams[0].players[0].id, -8);
    assert.equal(unmatched.partial, true);
  }
  const partialName = { ...abbreviated, player: { ...abbreviated.player, firstname: "Ce" } };
  assert.equal(apiNbaBox([partialName, homeRow], game, [cedric], at).box.teams[0].players[0].id, -8);
  const accent = { ...abbreviated, player: { ...abbreviated.player, firstname: "Cédric" } };
  assert.equal(apiNbaBox([accent, homeRow], game, [cedric], at).box.teams[0].players[0].id, cedric.id);
  assert.throws(() => apiNbaBox([abbreviated, { ...accent, player: { ...accent.player, id: 99 } }, homeRow], game, [cedric], at), /Duplicate.*identity/);
});

test("schedule requests reuse idle/final feeds but wake before tip-off", async () => {
  const hour = 3_600_000, start = Date.parse(at);
  let now = start, calls = 0;
  const cache = new Map<string, { payload: unknown; fetchedAt: number }>();
  const path = '/games?date=2026-12-03';
  let current = { ...rawGame, date: { start: new Date(start + 10 * hour).toISOString() }, status: { ...rawGame.status, short: 1 } };
  const store: NbaBudgetStore = {
    read: async key => cache.get(key) ?? null,
    claim: async (_, ttl, limit) => { assert.ok(ttl > 0); assert.equal(limit, 90); return true; },
    save: async (key, payload) => { cache.set(key, { payload, fetchedAt: now }); }, cooldown: async () => {},
  };
  const request = createApiNbaRequest('private', store, (async () => {
    calls++; return Response.json({ errors: [], response: [current] });
  }) as typeof fetch, () => now);
  await request(path, 2 * hour);
  now += 5 * hour; await request(path, 2 * hour); assert.equal(calls, 1);
  now += hour; await request(path, 2 * hour); assert.equal(calls, 2);
  now = start + 9.75 * hour; await request(path, 2 * hour); assert.equal(calls, 3);
  now = start + 10 * hour;
  current = { ...current, status: { ...current.status, short: 2 } };
  await request(path, 2 * hour); assert.equal(calls, 4);
  now += hour; await request(path, 2 * hour); assert.equal(calls, 4);
  now += hour;
  current = { ...current, status: { ...current.status, short: 3 } };
  await request(path, 2 * hour); assert.equal(calls, 5);
  now += 23 * hour; await request(path, 2 * hour); assert.equal(calls, 5);
  now += hour; await request(path, 2 * hour); assert.equal(calls, 6);
  // Cold empty feeds and box stats must not inherit the schedule's long lifetime.
  cache.set(path, { payload: { errors: [], response: [] }, fetchedAt: now - 3 * hour });
  await request(path, 2 * hour); assert.equal(calls, 7);
  const statsPath = '/players/statistics?game=42';
  cache.set(statsPath, { payload: { errors: [], response: [row, homeRow] }, fetchedAt: now - 2 * hour });
  await request(statsPath, hour); assert.equal(calls, 8);
});

test("newer box metadata survives older day feeds across workers without extra API calls", async () => {
  const old = "2026-12-03T03:00:00.000Z";
  const fresh = { ...rawGame, scores: { home: { points: 90 }, visitors: { points: 88 } } };
  const calls: string[] = [];
  const errorDay: PerformanceDay = { date: "2026-12-02", fetchedAt: null, status: "error", games: [] };
  let shared = true;
  const provider = createNbaProvider({ clock: () => Date.parse(at), players: async () => identities,
    api: async path => { calls.push(path); return { rows: path.includes("statistics") ? [row, homeRow] : path.includes("2026-12-02") ? [] : [rawGame], fetchedAt: old, stale: false }; },
    cachedGames: async paths => shared && paths.includes("/games?id=42") ? [{ rows: [fresh], fetchedAt: at, stale: false }] : [],
    espnDay: async () => errorDay, espnToday: async () => errorDay, espnBox: async () => { throw new Error("blocked"); } });
  const day = await provider.scoreboard("2026-12-02");
  assert.equal(day.games[0].home.score, 90);
  assert.equal(day.fetchedAt, at, "empty older UTC feed must not age the game's timestamp");
  assert.equal((await provider.boxscore(game.id)).game.home.score, 90);
  shared = false;
  assert.equal((await provider.scoreboard("2026-12-02")).games[0].home.score, 90, "older feed must not overwrite newer metadata");
  assert.equal(calls.filter(path => path.startsWith("/games?id=")).length, 0);
});

test("box scores reuse newer shared day metadata and daily fallback updates sidebar scores", async () => {
  const old = "2026-12-03T03:00:00.000Z";
  const fresh = { ...rawGame, scores: { home: { points: 90 }, visitors: { points: 88 } } };
  const errorDay: PerformanceDay = { date: "2026-12-02", fetchedAt: null, status: "error", games: [] };
  const provider = createNbaProvider({ clock: () => Date.parse(at), players: async () => identities,
    api: async path => { assert.ok(path.includes("statistics")); return { rows: [row, homeRow], fetchedAt: at, stale: false }; },
    cachedGames: async paths => [{ rows: [paths[0].includes("id=") ? rawGame : fresh], fetchedAt: paths[0].includes("id=") ? old : at, stale: false }],
    espnDay: async () => errorDay, espnToday: async () => errorDay, espnBox: async () => { throw new Error("blocked"); } });
  assert.equal((await provider.boxscore(game.id)).game.home.score, 90);
  const espnGame = { ...apiNbaGames([fresh])[0], id: "401234567" };
  const fallback = createNbaProvider({ clock: () => Date.parse(at), players: async () => identities,
    api: async path => { if (path.includes("statistics")) throw new Error("quota"); return { rows: [rawGame], fetchedAt: old, stale: false }; },
    espnDay: async date => ({ date, games: [espnGame], fetchedAt: at, status: "ready" }),
    espnToday: async () => errorDay, espnBox: async () => ({ ...apiNbaBox([row, homeRow], game, identities, at).box, game: espnGame }) });
  assert.equal((await fallback.today()).games[0].home.score, 90);
});

test("shared metadata reads exclude expired and malformed caches without reserving API quota", async () => {
  const { readCachedNbaGames } = await import("../lib/api-nba-store");
  const now = Date.parse(at);
  const result = await readCachedNbaGames({ readMany: async keys => {
    assert.deepEqual(keys, ["/games?id=42", "/games?date=2026-12-02", "/games?id=43"]);
    return new Map([
      [keys[0], { payload: { errors: [], response: [rawGame] }, fetchedAt: now - 30 * 60_000 }],
      [keys[1], { payload: { errors: [], response: [rawGame] }, fetchedAt: now - 25 * 3_600_000 }],
      [keys[2], { payload: { errors: { requests: "quota" }, response: [] }, fetchedAt: now }],
    ]);
  } }, ["/games?id=42", "/games?date=2026-12-02", "/games?id=43", "/players/statistics?game=42"], () => now);
  assert.equal(result.length, 1);
  assert.equal(result[0].stale, false);
  assert.equal(result[0].fetchedAt, new Date(now - 30 * 60_000).toISOString());
});

test("season access denial cools only that query; quota denial still pauses the account", async () => {
  const denied = new Set<string>();
  let global = false, calls = 0;
  const store: NbaBudgetStore = {
    read: async () => null, save: async () => {},
    claim: async key => !global && !denied.has(key),
    cooldown: async (ms,key) => { if (key) {assert.equal(ms,86_400_000);denied.add(key);} else global = true; },
  };
  const request = createApiNbaRequest('private',store,async input => {
    calls++;
    if (String(input).includes('season=')) return Response.json({errors:{plan:'Free plans do not have access to this season, try from 2022 to 2024.'},response:[],results:0});
    if (String(input).includes('id=42')) return Response.json({errors:[],response:[rawGame]});
    return Response.json({errors:{requests:'daily quota'},response:[]});
  });
  await assert.rejects(request('/games?season=2026',1));
  await assert.rejects(request('/games?season=2026',1));
  assert.equal(calls,1);
  assert.equal((await request('/games?id=42',1)).rows.length,1);
  await assert.rejects(request('/games?id=43',1));
  await assert.rejects(request('/games?id=44',1));
  assert.equal(calls,3);
});

test("an initial plus a suffixed surname must identify one teammate", () => {
  const bobby = { id: 3064482, name: "Bobby Portis", nbaTeam: "NYK" };
  function resolve(lastname: string, candidates: typeof bobby[]) {
    const incoming = { ...row, player: { ...row.player, firstname: "B.", lastname } };
    return apiNbaBox([incoming, homeRow], game, [...candidates, ...identities], at).box.teams[0].players[0].id;
  }
  const junior = { ...bobby, name: "Bobby Portis Jr." };
  assert.equal(resolve("Portis Jr.", [bobby]), bobby.id);
  assert.equal(resolve("Portis", [junior]), bobby.id);
  assert.equal(resolve("Portis Sr.", [junior]), -row.player.id);
  assert.equal(resolve("Portis", [junior, { ...bobby, id: 2, name: "Brian Portis" }]), -row.player.id);
});
