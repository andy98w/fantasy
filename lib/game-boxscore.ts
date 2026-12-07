import { espnCreditReader } from "./stream-credits";
import { normalizeShots, type ShotReport } from "./shots";
import { normalizePlayByPlay, type PlayByPlayReport } from "./play-by-play";
import { z } from "zod";
import { nbaDate, normalizeScoreboard, type NbaGame } from "./nba";

export const BOX_COLUMNS = [
  ["minutes", "MIN"], ["points", "PTS"],
  ["fieldGoalsMade-fieldGoalsAttempted", "FG"],
  ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"],
  ["freeThrowsMade-freeThrowsAttempted", "FT"],
  ["rebounds", "REB"], ["assists", "AST"], ["steals", "STL"],
  ["blocks", "BLK"], ["turnovers", "TO"], ["fouls", "PF"], ["plusMinus", "+/−"],
] as const;
export type BoxPlayer = { id: number; name: string; starter: boolean; starterKnown?: boolean; onCourt?: boolean; didNotPlay: boolean; reason: string; stats: Record<string, string> };
export type BoxTeam = { id: string; players: BoxPlayer[]; totals: Record<string, string> };
export type GameBoxscore = { game: NbaGame; teams: BoxTeam[]; fetchedAt: string; stale: boolean; source?: "api-nba" | "espn" | "nba"; shotReport?: ShotReport; playByPlay?: PlayByPlayReport };
export const validGameId = (id: string) => /^(?:\d{6,12}|apinba-[1-9]\d{0,11}|nba-\d{10})$/.test(id);

const summarySchema = z.object({
  header: z.object({
    id: z.string(),
    competitions: z.array(z.object({
      date: z.string(),
      competitors: z.array(z.object({
        team: z.object({ logos: z.array(z.object({ href: z.string() })).optional() }).passthrough(),
      }).passthrough()),
    }).passthrough()).min(1),
  }),
  boxscore: z.object({ players: z.array(z.object({
    team: z.object({ id: z.string() }),
    statistics: z.array(z.object({
      keys: z.array(z.string()), totals: z.array(z.string()).optional(),
      athletes: z.array(z.object({
        athlete: z.object({ id: z.string().regex(/^\d+$/), displayName: z.string().min(1) }),
        active: z.boolean().optional().catch(undefined), ejected: z.boolean().optional().catch(undefined),
        starter: z.boolean().optional(), didNotPlay: z.boolean().optional(),
        reason: z.string().optional(), stats: z.array(z.string()),
      })),
    })),
  })).optional() }).optional(),
});

export function normalizeGameBoxscore(payload: unknown, id: string, fetchedAt: string): GameBoxscore {
  const data = summarySchema.parse(payload);
  if (data.header.id !== id) throw new Error("Game identity mismatch");
  const competition = data.header.competitions[0];
  const start = new Date(competition.date);
  if (!Number.isFinite(start.getTime())) throw new Error("Invalid game date");
  const [game] = normalizeScoreboard({ events: [{ id, date: competition.date, competitions: [{
    ...competition,
    competitors: competition.competitors.map((entry) => ({ ...entry, team: {
      ...entry.team, logo: entry.team.logo ?? entry.team.logos?.[0]?.href,
    } })),
  }] }] }, nbaDate(start));
  if (game.home.id === game.away.id) throw new Error("Duplicate game teams");
  // ESPN's live active flag is distinct from the starting lineup. Do not infer
  // a current five during breaks or from incomplete/inconsistent flags.
  const status = z.object({ type: z.object({ name: z.string() }) }).safeParse(competition.status);
  const inProgress = game.state === "live" && status.success && status.data.type.name === "STATUS_IN_PROGRESS";
  const teamIds = new Set<string>();
  const playerIds = new Set<number>();
  const teams = (data.boxscore?.players ?? []).map((team): BoxTeam => {
    if (![game.home.id, game.away.id].includes(team.team.id) || teamIds.has(team.team.id)) throw new Error("Invalid box score team");
    teamIds.add(team.team.id);
    const lineup = team.statistics.flatMap(group => group.athletes);
    const knownLineup = inProgress && lineup.every(row => typeof row.active === "boolean")
      && lineup.filter(row => row.active).length === 5
      && lineup.every(row => !row.active || (!row.didNotPlay && !row.ejected));
    const totals: Record<string, string> = {};
    const players = team.statistics.flatMap((group) => {
      const values = (stats: string[]) => Object.fromEntries(group.keys.map((key, index) => [key, stats[index]?.trim() || "—"]));
      if (group.totals?.length) Object.assign(totals, values(group.totals));
      return group.athletes.map((row): BoxPlayer => {
        const playerId = Number(row.athlete.id);
        if (!Number.isSafeInteger(playerId) || playerIds.has(playerId)) throw new Error("Duplicate or invalid box score player");
        playerIds.add(playerId);
        return { id: playerId, name: row.athlete.displayName, starter: row.starter ?? false,
          onCourt: knownLineup ? row.active : undefined,
          didNotPlay: row.didNotPlay ?? false, reason: row.didNotPlay ? row.reason ?? "" : "",
          stats: values(row.stats) };
      });
    });
    return { id: team.team.id, players, totals };
  });
  return { game, teams, fetchedAt, stale: false, shotReport: normalizeShots(payload, id, teams), playByPlay: normalizePlayByPlay(payload, [game.away.id, game.home.id], espnCreditReader(teams.flatMap(team => team.players))) };
}
