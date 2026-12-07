import type { GameBoxscore } from "./game-boxscore";
import { playPeriodLabel } from "./play-by-play";
import type { StatCredit } from "./stream-credits";

export type StreamEvent = { id: string; time: number; sequence: number; clock: string; text: string; credits: StatCredit[] };
type Totals = { playerId: number; stats: Record<string, number> };
export type StreamSnapshot = {
  gameId: string; fetchedAt: string; stale: boolean; final: boolean;
  plays: StreamEvent[] | null; totals: Totals[];
};
export type GameStream = { snapshot: StreamSnapshot; events: StreamEvent[] };

export function streamSnapshot(box: GameBoxscore, totals: Totals[]): StreamSnapshot {
  const report = box.playByPlay;
  const plays = report?.available && report.plays.some(play => play.credits?.length)
    ? report.plays.flatMap(play => play.credits?.length ? [{
        id: play.id, time: play.occurredAt ?? 0, sequence: play.sequence,
        clock: `${playPeriodLabel(play.period)} ${play.clock}`, text: play.text, credits: play.credits,
      }] : [])
    : null;
  return {gameId: box.game.id, fetchedAt: box.fetchedAt, stale: box.stale, final: box.game.state === "final", plays, totals: plays ? [] : totals};
}

const tracked = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO", "FGM", "FGA", "FTM", "FTA"] as const;

export function updateGameStream(previous: GameStream | undefined, snapshot: StreamSnapshot): GameStream {
  if (previous && Date.parse(snapshot.fetchedAt) < Date.parse(previous.snapshot.fetchedAt)) return previous;
  // Provider snapshots contain the complete play list, including corrections.
  if (snapshot.plays) return {snapshot, events: snapshot.plays};
  const events = previous?.events ?? [];
  if (!previous || snapshot.stale || snapshot.fetchedAt === previous.snapshot.fetchedAt)
    return previous && snapshot.stale ? previous : {snapshot, events};
  const prior = new Map(previous.snapshot.totals.map(row => [row.playerId, row.stats]));
  const credits: StatCredit[] = [];
  for (const row of snapshot.totals) {
    const before = prior.get(row.playerId);
    if (!before) continue;
    const changes: StatCredit["changes"] = {};
    for (const stat of tracked) {
      if (Number.isFinite(before[stat]) && Number.isFinite(row.stats[stat]) && row.stats[stat] !== before[stat])
        changes[stat] = row.stats[stat] - before[stat];
    }
    if (Object.keys(changes).length) credits.push({playerId: row.playerId, changes});
  }
  if (!credits.length) return {snapshot, events};
  return {snapshot, events: [...events, { id: "box-" + snapshot.fetchedAt, time: Date.parse(snapshot.fetchedAt), sequence: 0,
    clock: "Box score update", text: "Net change since the previous box score.", credits }]};
}
