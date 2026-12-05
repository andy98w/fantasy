import { z } from "zod";
import { nbaAbbrev, nbaDate, type NbaGame } from "./nba";
import type { BoxPlayer, GameBoxscore } from "./game-boxscore";
import type { DailyLine } from "./daily";

export const API_NBA_GAME = /^apinba-([1-9]\d{0,11})$/;
export type PlayerIdentity = { id: number; name: string; nbaTeam: string };
const logoCodes: Record<string, string> = Object.fromEntries(
  "ATL BOS BKN CHA CHI CLE DAL DEN DET HOU IND LAC LAL MEM MIA MIL MIN OKC ORL PHI PHX POR SAC TOR".split(" ").map(code => [code, code.toLowerCase()]),
);
Object.assign(logoCodes, { GSW: "gs", NYK: "ny", NOP: "no", SAS: "sa", UTA: "utah", WAS: "wsh" });
const teamLogo = (code: string) => logoCodes[nbaAbbrev(code)]
  ? `https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/${logoCodes[nbaAbbrev(code)]}.png` : null;
export type ApiNbaResponse = { response: unknown[] };
export function apiNbaResponse(payload: unknown): ApiNbaResponse {
  const data = z.object({ errors: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]), results: z.number().int().nonnegative().optional(), response: z.array(z.unknown()) }).parse(payload);
  // API-Sports also returns quota/authentication errors with HTTP 200.
  if (Object.keys(data.errors).length) throw new Error("API-NBA returned an error");
  if (data.results !== undefined && data.results !== data.response.length) throw new Error("Truncated API-NBA response");
  return data;
}
const teamSchema = z.object({ id: z.number().int().positive(), name: z.string().min(1), code: z.string().min(1) });
const gameSchema = z.object({ id: z.number().int().positive(), league: z.string(),
  date: z.object({ start: z.string() }), status: z.object({ short: z.number(), long: z.string(), clock: z.string().nullable(), halftime: z.boolean().optional() }),
  periods: z.object({ current: z.number(), total: z.number() }),
  teams: z.object({ home: teamSchema, visitors: teamSchema }),
  scores: z.object({ home: z.object({ points: z.number().nullable() }), visitors: z.object({ points: z.number().nullable() }) }),
});
export function apiNbaGames(rows: unknown[]): NbaGame[] {
  return rows.flatMap(raw => {
    const g = gameSchema.parse(raw);
    if (g.league !== "standard") return [];
    if (!Number.isFinite(Date.parse(g.date.start)) || g.teams.home.id === g.teams.visitors.id) throw new Error("Invalid API-NBA game");
    const state: NbaGame["state"] = ({ 1: "scheduled", 2: "live", 3: "final", 4: "postponed", 5: "delayed", 6: "cancelled" } as const)[g.status.short] ?? "unknown";
    const side = (key: "home" | "visitors") => ({ id: `apinba-team-${g.teams[key].id}`, name: g.teams[key].name,
      abbrev: nbaAbbrev(g.teams[key].code), logo: teamLogo(g.teams[key].code), score: ["live", "final"].includes(state) ? g.scores[key].points : null });
    const clock = g.status.clock?.match(/^(\d{1,2}):(\d{2})$/);
    const seconds = clock ? Number(clock[1]) * 60 + Number(clock[2]) : null;
    const period = g.periods.current;
    const remainingFraction = state === "final" ? 0 : state === "scheduled" ? 1 : state === "live" && seconds !== null && seconds <= (period > 4 ? 300 : 720) && period > 0
      ? Math.min(1, (Math.max(0, 4 - period) * 720 + seconds) / 2880) : null;
    return [{ id: `apinba-${g.id}`, startsAt: g.date.start, state, remainingFraction,
      detail: state === "live" ? g.status.halftime ? "Halftime" : `${g.status.clock ?? ""} · ${period > 4 ? `OT${period - 4}` : `Q${period}`}` : g.status.long,
      home: side("home"), away: side("visitors") }];
  });
}
const count = z.number().int().nonnegative().nullable();
const statSchema = z.object({ player: z.object({ id: z.number().int().positive(), firstname: z.string(), lastname: z.string() }),
  team: teamSchema, game: z.object({ id: z.number().int().positive() }), min: z.string().nullable(),
  points: count, fgm: count, fga: count, ftm: count, fta: count, tpm: count, tpa: count,
  totReb: count, assists: count, pFouls: count, steals: count, turnovers: count, blocks: count,
  plusMinus: z.union([z.string(), z.number()]).nullable(), comment: z.string().nullable().optional(),
});
const nameKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function apiNbaBox(rows: unknown[], game: NbaGame, players: PlayerIdentity[], fetchedAt: string, stale = false): { box: GameBoxscore; lines: DailyLine[]; partial: boolean } {
  const id = Number(API_NBA_GAME.exec(game.id)?.[1]);
  if (!id) throw new Error("Invalid API-NBA game ID");
  const teams = [game.away, game.home].map(team => ({ id: team.id, players: [] as BoxPlayer[], totals: {} }));
  const seen = new Set<number>(), resolved = new Set<number>(), lines: DailyLine[] = [];
  let partial = false;
  for (const raw of rows) {
    const r = statSchema.parse(raw), teamId = `apinba-team-${r.team.id}`;
    if (r.game.id !== id || seen.has(r.player.id)) throw new Error("Wrong or duplicate API-NBA player row");
    seen.add(r.player.id);
    const team = teams.find(t => t.id === teamId);
    const side = [game.away, game.home].find(t => t.id === teamId);
    if (!team || !side || nbaAbbrev(r.team.code) !== side.abbrev) throw new Error("Wrong API-NBA team");
    const name = `${r.player.firstname} ${r.player.lastname}`.trim();
    const candidates = players.filter(p => nbaAbbrev(p.nbaTeam) === side.abbrev);
    let matches = candidates.filter(p => nameKey(p.name) === nameKey(name));
    // Some provider rows abbreviate only the first name. Require a unique
    // initial + full surname + team match, never a fuzzy or cross-team guess.
    if (!matches.length && /^[a-z]\.?$/i.test(r.player.firstname.trim())) {
      matches = candidates.filter(p => {
        const [first, ...surname] = p.name.trim().split(/\s+/);
        return nameKey(first).startsWith(nameKey(r.player.firstname)) && nameKey(surname.join(" ")) === nameKey(r.player.lastname);
      });
    }
    const identity = matches.length === 1 ? matches[0] : undefined;
    // Unmapped rows remain visible, but cannot be mistaken for ESPN identities.
    const playerId = identity?.id ?? -r.player.id;
    if (playerId > 0 && resolved.has(playerId)) throw new Error("Duplicate API-NBA player identity");
    if (playerId > 0) resolved.add(playerId);
    const minute = r.min?.match(/^(\d+)(?::([0-5]\d))?$/);
    const minutes = minute ? Number(minute[1]) + Number(minute[2] ?? 0) / 60 : 0;
    const stats = { PTS: r.points, REB: r.totReb, AST: r.assists, STL: r.steals, BLK: r.blocks, TO: r.turnovers,
      FGM: r.fgm, FGA: r.fga, FTM: r.ftm, FTA: r.fta, "3PM": r.tpm, "3PA": r.tpa, PF: r.pFouls };
    for (const [made, attempts] of [[r.fgm, r.fga], [r.ftm, r.fta], [r.tpm, r.tpa]]) if (made !== null && attempts !== null && made > attempts) throw new Error("Invalid API-NBA shooting stats");
    const complete = Object.values(stats).every(v => v !== null);
    if (minutes > 0 && playerId > 0 && complete) lines.push({ playerId, gameId: game.id, minutes, stats: stats as Record<string, number> });
    else if (minutes > 0) partial = true;
    const value = (v: unknown) => v === null || v === undefined ? "—" : String(v);
    const pair = (a: number | null, b: number | null) => a === null || b === null ? "—" : `${a}-${b}`;
    team.players.push({ id: playerId, name: identity?.name ?? name, starter: false, starterKnown: false, didNotPlay: game.state === "final" && minutes === 0 && !!r.comment, reason: r.comment ?? "",
      stats: { minutes: r.min ?? "—", points: value(r.points), rebounds: value(r.totReb), assists: value(r.assists), steals: value(r.steals), blocks: value(r.blocks), turnovers: value(r.turnovers), fouls: value(r.pFouls), plusMinus: value(r.plusMinus),
        "fieldGoalsMade-fieldGoalsAttempted": pair(r.fgm, r.fga), "freeThrowsMade-freeThrowsAttempted": pair(r.ftm, r.fta), "threePointFieldGoalsMade-threePointFieldGoalsAttempted": pair(r.tpm, r.tpa) } });
  }
  if (teams.some(t => !t.players.length)) throw new Error("Incomplete API-NBA box score");
  return { box: { game, teams, fetchedAt, stale, source: "api-nba" }, lines, partial };
}
export const gameOnDay = (g: NbaGame, date: string) => nbaDate(new Date(g.startsAt)) === date;
