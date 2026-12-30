import { z } from "zod";
export const CATEGORIES = [
  "PTS",
  "REB",
  "AST",
  "STL",
  "BLK",
  "3PM",
  "FG%",
  "FT%",
  "TO",
] as const;
export type Category = (typeof CATEGORIES)[number];
const numeric = z.number().finite();
const stats = z.record(z.string(), numeric.nullable());
export const playerSchema = z.object({
  id: numeric,
  name: z.string(),
  nbaTeam: z.string(),
  position: z.string(),
  eligibleSlots: z.array(z.string()),
  teamId: numeric.nullable(),
  slot: z.string().nullable(),
  status: z.string(),
  availability: z.string(),
  percentRostered: numeric.min(0).max(100).nullable().optional(),
  gamesPlayed: numeric,
  stats,
  previousSeason: z.object({ season: numeric, gamesPlayed: numeric, stats }).nullable().optional(),
  power: numeric.nullable(),
  powerChange7d: numeric.nullable().default(null),
  powerTrendStatus: z.enum(["measured", "new", "unavailable"]).default("unavailable"),
  zTotal: numeric.nullable(),
  rank: numeric.nullable(),
  contributions: z.record(z.string(), numeric),
});
export const teamSchema = z.object({
  id: numeric,
  name: z.string(),
  abbrev: z.string(),
  logoUrl: z
    .union([
      z.url().refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
      }),
      z
        .string()
        .max(350000)
        .regex(
          /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
        ),
    ])
    .nullable()
    .default(null),
  wins: numeric,
  losses: numeric,
  ties: numeric,
  standing: numeric.nullable(),
  talent: numeric.nullable(),
  talentRank: numeric.nullable(),
  rankedPlayers: numeric,
  rosterSize: numeric,
  categoryProfile: z.record(z.string(), numeric),
});
const performerSchema = z.object({ playerId: z.number().int(), name: z.string(), stats });
export type WeeklyPlayer = z.infer<typeof performerSchema>;
const side = z.object({
  teamId: numeric,
  wins: numeric.nullable(),
  ties: numeric.nullable(),
  stats,
  performers: z.array(performerSchema).default([]),
  performanceComplete: z.boolean().default(false),
  statCorrections: z.array(z.object({
    id: z.string(), date: z.string(), label: z.string(), stats: z.record(z.string(), numeric),
  })).optional(),
});
export const matchupSchema = z.object({ id: numeric, period: numeric, home: side, away: side, result: z.enum(["HOME", "AWAY", "TIE", "UNDECIDED"]).default("UNDECIDED") });
export type Matchup = z.infer<typeof matchupSchema>;
export const tradeSchema = z.object({
  id: z.string().min(1).max(200),
  completedAt: z.string().datetime({ offset: true }),
  moves: z.array(z.object({
    playerId: z.number().int().positive(),
    fromTeamId: z.number().int().positive(),
    toTeamId: z.number().int().positive(),
  })).min(1),
});
export type Trade = z.infer<typeof tradeSchema>;
const transactionMoveSchema = z.object({
  type: z.enum(["ADD", "DROP", "TRADE"]),
  playerId: z.number().int().positive(),
  fromTeamId: z.number().int().positive().nullable(),
  toTeamId: z.number().int().positive().nullable(),
  via: z.enum(["FREEAGENT", "WAIVERS"]).nullable(),
}).refine(move => move.type === "ADD" ? move.fromTeamId === null && move.toTeamId !== null
  : move.type === "DROP" ? move.fromTeamId !== null && move.toTeamId === null
  : move.fromTeamId !== null && move.toTeamId !== null && move.fromTeamId !== move.toTeamId);
export const transactionSchema = z.object({
  id: z.string().min(1),
  completedAt: z.iso.datetime({ offset: true }),
  moves: z.array(transactionMoveSchema).min(1),
});
export type LeagueTransaction = z.infer<typeof transactionSchema>;
const forecastScheduleSchema = z.object({
  lineupDate: z.iso.date(),
  // Optional for snapshots imported before separate daily-lineup coverage existed.
  lineups: z.array(z.object({
    teamId: numeric,
    entries: z.array(z.object({ playerId: numeric, slot: z.string().nullable() })),
  })).optional(),
  windows: z.array(z.object({ period: numeric, start: z.iso.date(), end: z.iso.date() })),
  games: z.array(z.object({ id: z.string(), startsAt: z.iso.datetime({ offset: true }), date: z.iso.date(), home: z.string(), away: z.string(), scoringPeriod: numeric })),
  pairs: z.array(z.object({ period: numeric, home: numeric, away: numeric })),
  slots: z.array(z.string()).min(1).max(12),
});
export type ForecastSchedule = z.infer<typeof forecastScheduleSchema>;
export const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  mode: z.enum(["demo", "live"]),
  syncedAt: z.string().datetime({ offset: true }),
  newsSyncedAt: z.string().optional(),
  matchupSyncedAt: z.string().datetime({ offset: true }).nullable().default(null),
  powerBaselineAt: z.string().datetime({ offset: true }).nullable().default(null),
  league: z.object({
    id: numeric,
    season: numeric,
    name: z.string(),
    myTeamId: numeric,
    scoringType: z.string(),
    matchupPeriod: numeric,
    scoringPeriod: numeric,
    categories: z.array(z.string()),
    rosterSlots: z.record(z.string(), numeric),
  }),
  teams: z.array(teamSchema),
  players: z.array(playerSchema),
  matchups: z.array(matchupSchema),
  forecastSchedule: forecastScheduleSchema.nullable().default(null).catch(null),
  recapRosters: z.array(z.object({
    date: z.iso.date(), capturedAt: z.iso.datetime({ offset: true }),
    lineups: forecastScheduleSchema.shape.lineups.unwrap(), players: z.array(playerSchema),
  })).max(7).optional().catch(undefined),
  dailyCalibration: z.object({
    version: z.literal("daily-history-v1"), from: z.iso.date(), to: z.iso.date(),
    sampleSize: z.number().int().min(300), gameCount: z.number().int().positive(),
    dayCount: z.number().int().min(7), percentile: z.literal(0.1), cutoff: numeric,
    scoredAt: z.iso.datetime({ offset: true }), source: z.enum(["ESPN final NBA box scores", "API-NBA final NBA game statistics", "NBA.com final NBA game statistics"]),
  }).nullable().optional(),
  matchupHistory: z.array(matchupSchema).default([]),
  teamDaysIncomplete: z.boolean().optional(),
  teamDays: z.array(z.object({
    date: z.iso.date(), period: numeric,
    teams: z.array(z.object({ teamId: numeric, playerIds: z.array(numeric), stats })),
  })).optional().catch(undefined),
  historySyncError: z.string().nullable().default(null),
  news: z.array(
    z.object({
      id: z.string(),
      source: z.string(),
      title: z.string(),
      url: z.url().refine((url) => /^https?:\/\//.test(url)),
      publishedAt: z.string().nullable(),
      playerIds: z.array(numeric),
    }),
  ),
  trades: z.array(tradeSchema).default([]),
  tradeSyncError: z.string().nullable().default(null),
  transactions: z.array(transactionSchema).default([]),
  activitySyncError: z.string().nullable().default(null),
  activitySyncedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  model: z.object({
    version: z.string(),
    basis: z.string(),
    poolSize: numeric,
    minimumGames: numeric,
    poolRule: z.string(),
    poolIds: z.array(numeric),
  }),
  coverage: z.object({
    playerCount: numeric,
    rosteredCount: numeric,
    teamCount: numeric,
  }),
  warnings: z.array(z.string()),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Player = z.infer<typeof playerSchema>;
export type Team = z.infer<typeof teamSchema>;
