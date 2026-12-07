import { officialCredits } from "./stream-credits";
import { z } from "zod";
import { nbaAbbrev, nbaDate, type NbaGame, type PerformanceDay } from "./nba";
import { type BoxPlayer, type GameBoxscore } from "./game-boxscore";
import { normalizePlayByPlay } from "./play-by-play";
import { normalizeShots } from "./shots";
import { createPublicJson, type PublicJson } from "./public-json";
import type { PlayerIdentity } from "./api-nba";

export const NBA_OFFICIAL_ID = /^nba-(\d{10})$/;
export const NBA_SCHEDULE_URL = "https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json";
const nameKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function officialPlayer(name: string, team: string, players: PlayerIdentity[]) {
  const matches = players.filter(p => nameKey(p.name) === nameKey(name) && nbaAbbrev(p.nbaTeam) === nbaAbbrev(team));
  return matches.length === 1 ? matches[0] : undefined;
}
const number = z.number().finite().nonnegative();
const teamSchema = z.object({ teamId: z.number().int().positive(), teamTricode: z.string().min(2), teamName: z.string(), teamCity: z.string().optional(), score: number.nullish() });
const gameSchema = z.object({ gameId: z.string().regex(/^\d{10}$/), gameTimeUTC: z.string().optional(), gameDateTimeUTC: z.string().optional(),
  gameStatus: z.number().int(), gameStatusText: z.string(), gameClock: z.string().optional(), period: z.number().optional(), homeTeam: teamSchema, awayTeam: teamSchema });
export function nbaClock(value?: string) {
  const parts = value?.match(/^PT(\d+)M(\d+(?:\.\d+)?)S$/);
  return parts && Number(parts[2]) < 60 ? `${Number(parts[1])}:${parts[2].padStart(2, "0")}` : null;
}
export function officialGame(value: unknown): NbaGame {
  const g = gameSchema.parse(value), start = g.gameDateTimeUTC ?? g.gameTimeUTC;
  if (!start || !Number.isFinite(Date.parse(start)) || g.homeTeam.teamId === g.awayTeam.teamId) throw new Error("Invalid NBA fixture");
  const state: NbaGame["state"] = /postpon/i.test(g.gameStatusText) ? "postponed" : /cancel/i.test(g.gameStatusText) ? "cancelled" : /suspend/i.test(g.gameStatusText) ? "suspended"
    : ({1:"scheduled",2:"live",3:"final"} as const)[g.gameStatus] ?? "unknown";
  const side = (t: z.infer<typeof teamSchema>) => ({ id: `nba-team-${t.teamId}`, abbrev: nbaAbbrev(t.teamTricode), name: [t.teamCity,t.teamName].filter(Boolean).join(" "),
    logo: `https://cdn.nba.com/logos/nba/${t.teamId}/primary/L/logo.svg`, score: ["live","final","suspended"].includes(state) ? t.score ?? null : null });
  const c = nbaClock(g.gameClock), seconds = c ? Number(c.split(":")[0])*60+Number(c.split(":")[1]) : null;
  const period = g.period ?? 0;
  return { id: `nba-${g.gameId}`, startsAt: new Date(start).toISOString(), state, detail: g.gameStatusText,
    remainingFraction: state === "final" ? 0 : state === "scheduled" ? 1 : state === "live" && period > 0 && seconds !== null && seconds <= (period > 4 ? 300 : 720)
      ? Math.min(1,(Math.max(0,4-period)*720+seconds)/2880) : null, home: side(g.homeTeam), away: side(g.awayTeam) };
}
export function officialSchedule(payload: unknown, clock = Date.now) {
  const data = z.object({ leagueSchedule: z.object({ seasonYear: z.string(), gameDates: z.array(z.object({ games: z.array(z.unknown()) })) }) }).parse(payload);
  if (!/^20\d{2}-\d{2}$/.test(data.leagueSchedule.seasonYear)) throw new Error("Invalid NBA season");
  const unresolvedDates: string[] = [];
  const placeholder = gameSchema.extend({
    homeTeam: teamSchema.extend({ teamId: z.number().int().nonnegative(), teamTricode: z.string() }),
    awayTeam: teamSchema.extend({ teamId: z.number().int().nonnegative(), teamTricode: z.string() }),
  });
  const games = data.leagueSchedule.gameDates.flatMap(d => d.games.flatMap(raw => {
    const candidate = placeholder.safeParse(raw);
    if (candidate.success) {
      const g = candidate.data, start = g.gameDateTimeUTC ?? g.gameTimeUTC;
      const unknown = [g.homeTeam,g.awayTeam].filter(t => t.teamId === 0);
      if (g.gameStatus === 1 && start && Date.parse(start) > clock() && unknown.length
        && unknown.every(t => !t.teamTricode || t.teamTricode === "TBD")) {
        unresolvedDates.push(nbaDate(new Date(start)));
        return [];
      }
    }
    return [officialGame(raw)];
  }));
  if (!games.length || new Set(games.map(g => g.id)).size !== games.length) throw new Error("Incomplete NBA schedule");
  return { season: Number(data.leagueSchedule.seasonYear.slice(0,4)) + 1, games, unresolvedDates };
}
const playerSchema = z.object({ personId: z.number().int().positive(), name: z.string(), starter: z.enum(["0","1"]).optional(), oncourt: z.enum(["0","1"]).optional(),
  played: z.enum(["0","1"]).optional(), notPlayingReason: z.string().optional(), notPlayingDescription: z.string().optional(), statistics: z.record(z.string(),z.unknown()) });
const boxSchema = z.object({ game: gameSchema.extend({ homeTeam: teamSchema.extend({ players: z.array(playerSchema) }), awayTeam: teamSchema.extend({ players: z.array(playerSchema) }) }) });
export function officialBox(payload: unknown, id: string, players: PlayerIdentity[], fetchedAt: string): { box: GameBoxscore; ids: Map<number,number> } {
  const data = boxSchema.parse(payload), game = officialGame(data.game), ids = new Map<number,number>();
  if (game.id !== id) throw new Error("Wrong NBA box score");
  const seen = new Set<number>();
  const teams = [data.game.awayTeam, data.game.homeTeam].map(t => {
    if (!t.players.length) throw new Error("Incomplete NBA box score");
    const onCourtKnown = game.state === "live" && !/half|end|break/i.test(game.detail) && t.players.every(p => p.oncourt !== undefined) && t.players.filter(p => p.oncourt === "1").length === 5;
    return { id: `nba-team-${t.teamId}`, totals: {}, players: t.players.map((p): BoxPlayer => {
      const identity = officialPlayer(p.name,t.teamTricode,players), playerId = identity?.id ?? -p.personId;
      if (seen.has(playerId) || ids.has(p.personId)) throw new Error("Duplicate NBA player");
      seen.add(playerId); ids.set(p.personId,playerId);
      const s = p.statistics;
      const val = (key: string) => typeof s[key] === "number" && Number.isFinite(s[key]) && (Number(s[key]) >= 0 || key === "plusMinusPoints") ? String(s[key]) : "—";
      const pair = (made: string, attempts: string) => {
        const a=val(made), b=val(attempts);
        if (a !== "—" && b !== "—" && Number(a)>Number(b)) throw new Error("Invalid NBA shooting line");
        return a === "—" || b === "—" ? "—" : `${a}-${b}`;
      };
      return { id: playerId, name: identity?.name ?? p.name, starter: p.starter === "1", starterKnown: p.starter !== undefined,
        onCourt: onCourtKnown ? p.oncourt === "1" : undefined, didNotPlay: game.state === "final" && p.played === "0", reason: p.notPlayingDescription ?? p.notPlayingReason ?? "",
        stats: { minutes: typeof s.minutes === "string" ? nbaClock(s.minutes) ?? "—" : "—", points: val("points"), rebounds: val("reboundsTotal"), assists: val("assists"), steals: val("steals"), blocks: val("blocks"), turnovers: val("turnovers"), fouls: val("foulsPersonal"), plusMinus: val("plusMinusPoints"),
          "fieldGoalsMade-fieldGoalsAttempted": pair("fieldGoalsMade","fieldGoalsAttempted"), "freeThrowsMade-freeThrowsAttempted": pair("freeThrowsMade","freeThrowsAttempted"), "threePointFieldGoalsMade-threePointFieldGoalsAttempted": pair("threePointersMade","threePointersAttempted") } };
    }) };
  });
  return { box: { game, teams, fetchedAt, stale: false, source: "nba" }, ids };
}
export function officialPlays(payload: unknown, box: GameBoxscore, ids: Map<number,number>) {
  const data = z.object({ game: z.object({ gameId: z.string(), actions: z.array(z.record(z.string(),z.unknown())) }) }).parse(payload);
  if (`nba-${data.game.gameId}` !== box.game.id) throw new Error("Wrong NBA play-by-play");
  const plays = data.game.actions.map(a => {
    const shooting = a.actionType === "2pt" || a.actionType === "3pt";
    // Legacy coordinates are tenths of feet relative to the basket. Missing
    // coordinates stay missing; no inference from shot distance/type.
    const located = typeof a.xLegacy === "number" && typeof a.yLegacy === "number" && Number.isFinite(a.xLegacy) && Number.isFinite(a.yLegacy);
    return { id: String(a.actionNumber), text: a.description, period: { number: a.period }, clock: { displayValue: typeof a.clock === "string" ? nbaClock(a.clock) ?? "" : "" },
      sequenceNumber: a.orderNumber, wallclock: a.timeActual, team: typeof a.teamId === "number" && a.teamId > 0 ? { id: `nba-team-${a.teamId}` } : undefined,
      scoringPlay: a.shotResult === "Made", awayScore: a.scoreAway === "" ? null : Number(a.scoreAway), homeScore: a.scoreHome === "" ? null : Number(a.scoreHome),
      shootingPlay: shooting, pointsAttempted: a.actionType === "3pt" ? 3 : 2,
      participants: [{ athlete: { id: String(ids.get(Number(a.personId)) ?? "") } }],
      coordinate: located ? { x: 25 + Number(a.xLegacy)/10, y: Number(a.yLegacy)/10 } : null };
  });
  return { shotReport: normalizeShots({plays},box.game.id,box.teams), playByPlay: normalizePlayByPlay({plays},[box.game.home.id,box.game.away.id], (_, index) => officialCredits(data.game.actions[index], ids)) };
}
export function createOfficialNba(players: () => Promise<PlayerIdentity[]>, json = createPublicJson()) {
  async function schedule() {
    const feed = await json(NBA_SCHEDULE_URL, 900_000);
    return { ...officialSchedule(feed.payload), fetchedAt: feed.fetchedAt, stale: feed.stale };
  }
  async function scoreboard(date: string): Promise<PerformanceDay> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T12:00:00Z`))) throw new Error("Invalid NBA date");
    const feed = await schedule();
    // The CDN publishes one season. Do not call an out-of-season query empty.
    if (date < `${feed.season-1}-09-01` || date > `${feed.season}-08-31`) throw new Error("NBA schedule season unavailable");
    if (feed.unresolvedDates.includes(date)) throw new Error("NBA schedule opponents unresolved");
    let games = feed.games.filter(g => nbaDate(new Date(g.startsAt)) === date);
    let fetchedAt = feed.fetchedAt, stale = feed.stale;
    if (date === nbaDate(new Date())) {
      try {
        const live = await json("https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json", 30_000);
        const parsed = z.object({scoreboard:z.object({games:z.array(z.unknown())})}).parse(live.payload);
        const latest = parsed.scoreboard.games.map(officialGame).filter(g => nbaDate(new Date(g.startsAt)) === date);
        const byId = new Map(games.map(g => [g.id,g])); latest.forEach(g => byId.set(g.id,g)); games = [...byId.values()];
        if (latest.length && games.every(g=>latest.some(l=>l.id===g.id))) { fetchedAt=live.fetchedAt; stale=live.stale; }
      } catch { stale = true; }
    }
    return {date,games,fetchedAt,status:stale?"stale":"ready"};
  }
  async function boxscore(id: string, details = true): Promise<GameBoxscore> {
    const match = NBA_OFFICIAL_ID.exec(id); if (!match) throw new Error("Invalid NBA game ID");
    const feed = await json(`https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${match[1]}.json`, 60_000);
    const {box,ids} = officialBox(feed.payload,id,await players(),feed.fetchedAt);
    box.stale=feed.stale;
    if (details) {
      try {
        const plays: PublicJson = await json(`https://cdn.nba.com/static/json/liveData/playbyplay/playbyplay_${match[1]}.json`,box.game.state==="final"?900_000:15_000);
        Object.assign(box,officialPlays(plays.payload,box,ids)); box.stale ||= plays.stale;
        box.fetchedAt=[box.fetchedAt,plays.fetchedAt].sort()[0];
      } catch { /* A play feed outage must not discard a usable box score. */ }
    }
    return box;
  }
  return {scoreboard,boxscore,schedule,json};
}
