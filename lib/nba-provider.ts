import { API_NBA_GAME, apiNbaBox, apiNbaGames, gameOnDay, type PlayerIdentity } from "./api-nba";
import type { CachedNba } from "./api-nba-store";
import { nbaDate, nextDate, type PerformanceDay, type TodayData } from "./nba";
import { BOX_COLUMNS, type GameBoxscore } from "./game-boxscore";
import { normalizeBoxscore, type DailyLine } from "./daily";
const HOUR = 3_600_000;
export function createNbaProvider(deps: {
  api: (path: string, ttl: number) => Promise<CachedNba>;
  players: () => Promise<PlayerIdentity[]>;
  espnDay: (date: string) => Promise<PerformanceDay>;
  espnBox: (id: string) => Promise<GameBoxscore>;
  espnToday: () => Promise<TodayData>;
  clock?: () => number;
}) {
  const clock = deps.clock ?? Date.now;
  // Source IDs must stay stable between scoreboard, daily lines and box scores.
  const known = new Map<string, { game: import("./nba").NbaGame; fetchedAt: string; stale: boolean }>();
  async function scoreboard(date: string): Promise<PerformanceDay> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T12:00:00Z`))) throw new Error("Invalid date");
    try {
      // API-NBA uses UTC dates; both feeds are required for a complete Pacific day.
      const batches = [];
      for (const day of [date, nextDate(date)]) batches.push(await deps.api(`/games?date=${day}`, 2 * HOUR));
      const games = [...new Map(batches.flatMap(b => apiNbaGames(b.rows)).filter(g => gameOnDay(g, date)).map(g => [g.id, g])).values()].sort((a,b) => a.startsAt.localeCompare(b.startsAt));
      if (!games.length) {
        const fallback = await deps.espnDay(date);
        // Empty free-tier responses can mean unsupported season coverage; don't erase a known schedule.
        if (fallback.status !== "error") return fallback;
        throw new Error("Unverified empty API-NBA schedule");
      }
      const fetchedAt = batches.map(b => b.fetchedAt).sort()[0], stale = batches.some(b => b.stale);
      for (const game of games) known.set(game.id, { game, fetchedAt, stale });
      while (known.size > 300) known.delete(known.keys().next().value!);
      return { date, fetchedAt, status: stale ? "stale" : "ready", games };
    } catch { return deps.espnDay(date); }
  }
  async function apiBox(id: string) {
    const match = API_NBA_GAME.exec(id);
    if (!match) throw new Error("Invalid API-NBA ID");
    let entry = known.get(id);
    if (!entry || clock() - Date.parse(entry.fetchedAt) >= 2 * HOUR) {
      const feed = await deps.api(`/games?id=${match[1]}`, HOUR);
      const game = apiNbaGames(feed.rows).find(g => g.id === id);
      if (!game) throw new Error("API-NBA game unavailable");
      entry = { game, fetchedAt: feed.fetchedAt, stale: feed.stale }; known.set(id, entry);
    }
    const [feed, players] = await Promise.all([deps.api(`/players/statistics?game=${match[1]}`, entry.game.state === "final" ? 12 * HOUR : HOUR), deps.players()]);
    return apiNbaBox(feed.rows, entry.game, players, [feed.fetchedAt, entry.fetchedAt].sort()[0], feed.stale || entry.stale);
  }
  async function boxscore(id: string): Promise<GameBoxscore> {
    if (!API_NBA_GAME.test(id)) return deps.espnBox(id);
    try { return (await apiBox(id)).box; } catch (error) {
      return fallbackBox(id, error);
    }
  }
  async function fallbackBox(id: string, error: unknown): Promise<GameBoxscore> {
      if (!API_NBA_GAME.test(id)) return deps.espnBox(id);
      const entry = known.get(id);
      if (!entry) throw error;
      const day = await deps.espnDay(nbaDate(new Date(entry.game.startsAt)));
      const matches = day.games.filter(g => g.home.abbrev === entry.game.home.abbrev && g.away.abbrev === entry.game.away.abbrev);
      if (matches.length !== 1) throw error;
      const box = await deps.espnBox(matches[0].id);
      const teamIds = new Map([[box.game.home.id, entry.game.home.id], [box.game.away.id, entry.game.away.id]]);
      // Preserve the public ID used by the caller; ESPN report team IDs are provider-specific.
      return { game: { ...box.game, id, home: { ...box.game.home, id: entry.game.home.id }, away: { ...box.game.away, id: entry.game.away.id } },
        teams: box.teams.map(t => ({ ...t, id: teamIds.get(t.id)! })), fetchedAt: box.fetchedAt, stale: box.stale, source: "espn",
        shotReport: box.shotReport && { ...box.shotReport,
          expected: Object.fromEntries(Object.entries(box.shotReport.expected).map(([team, count]) => [teamIds.get(team) ?? team, count])),
          shots: box.shotReport.shots.map(shot => ({ ...shot, gameId: id, teamId: teamIds.get(shot.teamId) ?? shot.teamId })) },
        playByPlay: box.playByPlay && { ...box.playByPlay, plays: box.playByPlay.plays.map(play => ({ ...play, teamId: play.teamId === null ? null : teamIds.get(play.teamId) ?? play.teamId })) } };
  }
  async function withStats(day: PerformanceDay): Promise<PerformanceDay> {
    const started = day.games.filter(g => ["live", "final"].includes(g.state));
    let failures = 0, partial = false, stale = day.status !== "ready";
    const lines: DailyLine[] = [], times = day.fetchedAt ? [day.fetchedAt] : [];
    // All calls share the same budget, including manual box-score requests and MCP.
    for (const game of started) {
      try {
        if (!API_NBA_GAME.test(game.id)) throw new Error("ESPN day");
        const result = await apiBox(game.id);
        lines.push(...result.lines); partial ||= result.partial; stale ||= result.box.stale; times.push(result.box.fetchedAt);
      } catch (error) {
        try {
          const box = await fallbackBox(game.id, error);
          const fallbackLines = normalizeBoxscore({ header: { id: game.id }, boxscore: { players: box.teams.map(team => ({
            team: { id: team.id }, statistics: [{ keys: BOX_COLUMNS.map(([key]) => key), athletes: team.players.map(player => ({
              athlete: { id: String(player.id) }, didNotPlay: player.didNotPlay, stats: BOX_COLUMNS.map(([key]) => player.stats[key] ?? "—"),
            })) }],
          })) } }, box.game);
          lines.push(...fallbackLines); stale ||= box.stale; times.push(box.fetchedAt);
        } catch { failures++; }
      }
    }
    return { ...day, fetchedAt: times.sort()[0] ?? null, status: stale && day.status !== "error" ? "stale" : day.status,
      performances: lines, boxscoreStatus: failures === started.length && started.length ? "error" : failures || partial ? "partial" : "ready" };
  }
  async function today(): Promise<TodayData> {
    const date = nbaDate(new Date(clock())), current = await scoreboard(date);
    if (current.status === "error" || current.games.some(g => !API_NBA_GAME.test(g.id))) return deps.espnToday();
    if (current.games.some(g => ["live", "final"].includes(g.state))) {
      const day = await withStats(current);
      if (day.boxscoreStatus === "error") {
        const fallback = await deps.espnToday();
        if (fallback.status !== "error" && fallback.boxscoreStatus === "ready") return fallback;
      }
      return day;
    }
    // Bound lookback to protect the free quota. ESPN retains its longer recap lookup.
    const yesterday = new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0,10);
    const prior = await scoreboard(yesterday);
    if (prior.games.some(g => API_NBA_GAME.test(g.id) && ["live", "final"].includes(g.state))) return { ...current, performerDay: await withStats(prior) };
    const fallback = await deps.espnToday();
    return { ...current, performerDay: fallback.performerDay };
  }
  return { scoreboard, boxscore, today };
}
