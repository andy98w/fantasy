import { performanceModel } from "./daily";
import { matchupLineupSlot } from "./matchup-players";
import { nbaDate, type TodayData } from "./nba";
import type { RecapRoster } from "./recap-roster";
import type { Player, Snapshot } from "./schema";

export type TeamResult = {
  period: number;
  date?: string;
  teamId: number;
  opponentId: number;
  final: boolean;
  games: number;
  excluded?: number;
  delta: number | null;
};

type Stats = Player["stats"];
type Production = { stats: Stats; appearances: { id: number; games: number }[] };

export function teamPerformance(data: Snapshot, today?: TodayData, recap?: RecapRoster) {
  const model = performanceModel(data);
  const players = new Map(data.players.map(p => [p.id, p]));
  const matches = new Map([...data.matchupHistory, ...data.matchups].map(m => [m.id, m]));
  const weeks: TeamResult[] = [], days: TeamResult[] = [];

  // All nine components are linear in counts (including volume-adjusted shooting).
  // Score the average line and scale back up to the number of credited games.
  function evaluate({ stats, appearances }: Production) {
    const games = appearances.reduce((sum, p) => sum + p.games, 0);
    const unknown = { games, delta: null };
    if (!model || !games || !model.complete(stats)) return unknown;
    const mean = Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, value == null ? null : value / games]));
    const actual = model.contributions(mean);
    let expected = 0;
    for (const { id, games: count } of appearances) {
      const player = players.get(id);
      if (!player || !model.complete(player.stats) || player.gamesPlayed < data.model.minimumGames) return unknown;
      expected += model.score(model.contributions(player.stats)) * count;
    }
    const delta = model.score(actual) * games - expected;
    return { games, delta: Math.abs(delta) < 1e-9 ? 0 : delta };
  }

  for (const m of matches.values()) {
    if (m.period > data.league.matchupPeriod) continue;
    for (const [side, opponent] of [[m.home, m.away], [m.away, m.home]]) {
      // Keep a low-sample player out of both actual and expected totals.
      // The full credited stat lines remain visible in Records.
      let games = 0, excluded = 0, delta = 0;
      if (side.performanceComplete) {
        for (const p of side.performers) {
          if (!p.stats.GP) continue;
          const score = evaluate({ stats: p.stats, appearances: [{ id: p.playerId, games: p.stats.GP }] });
          if (score.delta === null) excluded += p.stats.GP;
          else {
            games += score.games;
            delta += score.delta;
          }
        }
      }
      weeks.push({ period: m.period, teamId: side.teamId, opponentId: opponent.teamId, final: m.result !== "UNDECIDED",
        games, excluded, delta: games ? delta : null });
    }
  }

  const saved = new Map((data.teamDays ?? []).map(d => [d.date, d]));
  const slate = today?.performerDay ?? today;
  const hasSavedSlate = slate && saved.has(slate.date);
  const schedule = data.forecastSchedule;
  // Use only finished games and the lineup effective on the slate date.
  // Never assign a prior week's recap to today's opponent.
  if (slate && !hasSavedSlate && slate.status !== "error" && slate.boxscoreStatus !== "error") {
    const period = schedule?.windows.find(w => w.start <= slate.date && slate.date <= w.end)?.period;
    const lineups = schedule?.lineupDate === slate.date ? schedule.lineups : recap?.date === slate.date ? recap.lineups : undefined;
    const finals = new Set(slate.games.filter(g => g.state === "final" && nbaDate(new Date(g.startsAt)) === slate.date &&
      (slate.date === today?.date || (recap && Date.parse(recap.capturedAt) >= Date.parse(g.startsAt)))).map(g => g.id));
    if (period && lineups && finals.size) {
      const teams = lineups.flatMap(team => {
        const active = new Set(team.entries.filter(e => matchupLineupSlot(e.slot) === "active").map(e => e.playerId));
        const lines = (slate.performances ?? []).filter(l => active.has(l.playerId) && finals.has(l.gameId) && l.minutes > 0);
        if (!lines.length) return [];
        const stats = Object.fromEntries(Object.keys(lines[0].stats).map(k => [k, lines.reduce((sum, l) => sum + l.stats[k], 0)]));
        return [{ teamId: team.teamId, playerIds: lines.map(l => l.playerId), stats }];
      });
      if (teams.length) saved.set(slate.date, { date: slate.date, period, teams });
    }
  }
  for (const day of saved.values()) {
    for (const team of day.teams) {
      const week = weeks.find(w => w.period === day.period && w.teamId === team.teamId);
      if (!week) continue;
      days.push({ period: day.period, date: day.date, teamId: team.teamId, opponentId: week.opponentId,
        final: !!hasSavedSlate || day.date !== slate?.date || (slate.status === "ready" && slate.boxscoreStatus === "ready" &&
          slate.games.every(g => ["final", "cancelled", "postponed"].includes(g.state))),
        ...evaluate({ stats: team.stats, appearances: team.playerIds.map(id => ({ id, games: 1 })) }) });
    }
  }
  return { weeks: weeks.sort((a,b) => b.period - a.period), days: days.sort((a,b) => b.date!.localeCompare(a.date!)) };
}

export function performanceSummary(rows: TeamResult[]) {
  const completed = rows.filter(r => r.final && !r.excluded && r.delta !== null && r.games > 0);
  const games = completed.reduce((n, r) => n + r.games, 0);
  return {
    count: completed.length,
    above: completed.filter(r => r.delta! > 0).length,
    perGame: games ? completed.reduce((sum, r) => sum + r.delta!, 0) / games : null,
  };
}
