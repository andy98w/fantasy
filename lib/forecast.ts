import { CATEGORIES, type ForecastSchedule, type Matchup, type Player, type Snapshot } from "./schema";
import { sameNbaGame, nbaAbbrev, nbaDate, type TodayData } from "./nba";
import { compareCategories, weekSides } from "./season";
import { buildOutlook, OUTLOOK_MODEL, type Outlook, type OutlookContext } from "./outlook";
import { availabilityReason, isUncertain, type AvailabilityScenario } from "./availability";

const COUNTS = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO", "FGM", "FGA", "FTM", "FTA"] as const;
export type AvailabilityAssumption = { playerId: number; name: string; status: string; slot: string | null; reason: string };
export type ProjectionOptions = { scenario?: AvailabilityScenario; omittedPlayerIds?: number[]; activatedPlayerIds?: number[]; availabilityOverrides?: Readonly<Record<number, boolean>>; outlook?: OutlookContext };
export type ForecastWindow = ForecastSchedule["windows"][number];
export type Projection = {
  scenario: AvailabilityScenario;
  availabilityAsOf: string;
  assumptions: AvailabilityAssumption[];
  rosterExclusions: { playerId: number; name: string }[];
  pendingRosterPlayers: { playerId: number; name: string }[];
  activationPlayerIds: number[];
  activationSlotsNeeded: number;
  exclusions: { playerId: number; date: string; reason: string }[];
  side: Matchup["home"];
  games: number;
  liveGames: number;
  benched: number;
  excluded: Player[];
  missing: Player[];
  baselineEstimates: { playerId: number; name: string; season: number; gamesPlayed: number }[];
  outlookEstimates: Outlook[];
  issue: string | null;
  players: { player: Player; games: number }[];
  days: { date: string; lockedSlots: number; selectedPlayerIds: number[]; openSlots: string[]; benchedPlayerIds: number[] }[];
};

// Bipartite assignment, maximizing filled legal slots first, then player power.
// Greedy selection fails when a multi-position player takes a specialist's slot.
export function dailyLineupPlan(players: Player[], slots: string[], scoreFor = (p: Player) => p.zTotal ?? 0) {
  if (slots.length > 12) return { players: [] as Player[], openSlots: [] as string[] };
  type Choice = { score: number; players: Player[] };
  let states = new Map<number, Choice>([[0, { score: 0, players: [] }]]);
  for (const player of [...players].sort((a, b) => a.id - b.id)) {
    const next = new Map(states);
    for (const [mask, choice] of states) for (let i = 0; i < slots.length; i++) {
      if ((mask & (1 << i)) || !player.eligibleSlots.includes(slots[i])) continue;
      const target = mask | (1 << i), score = choice.score + scoreFor(player);
      if (!next.has(target) || score > next.get(target)!.score)
        next.set(target, { score, players: [...choice.players, player] });
    }
    states = next;
  }
  const [mask, choice] = [...states.entries()].sort((a, b) => b[1].players.length - a[1].players.length || b[1].score - a[1].score)[0];
  return { players: choice.players, openSlots: slots.filter((_, index) => !(mask & (1 << index))) };
}

export function dailyLineup(players: Player[], slots: string[]): Player[] {
  return dailyLineupPlan(players, slots).players;
}

export function scheduledOpponent(schedule: ForecastSchedule | null, period: number, team: number): number | undefined {
  const matches = schedule?.pairs.filter(p => p.period === period && (p.home === team || p.away === team)) ?? [];
  if (matches.length !== 1) return undefined;
  return matches[0].home === team ? matches[0].away : matches[0].home;
}

export function projectTeam(data: Snapshot, teamId: number, window: ForecastWindow, now: number, today?: TodayData, options: ProjectionOptions = {}): Projection {
  const outlook = options.outlook ?? buildOutlook(data);
  const outlookScores = new Map(outlook.players.map(p => [p.id, p.zTotal ?? 0]));
  const fullRoster = data.players.filter(p => p.teamId === teamId);
  const activeCapacity = Object.entries(data.league.rosterSlots).filter(([slot]) => slot !== "IR" && slot !== "13").reduce((sum, [, n]) => sum + n, 0);
  // A pickup can have current ownership before ESPN assigns it a roster slot.
  // If the roster overflows, project verified placements until the next sync.
  const overCapacity = fullRoster.filter(p => p.slot !== "IR").length > activeCapacity;
  const pending = fullRoster.filter(p => overCapacity && p.slot === null);
  const roster = fullRoster.filter(p => !pending.includes(p) && !options.omittedPlayerIds?.includes(p.id));
  const scenario = options.scenario ?? "conservative";
  const affected = roster.filter(p => p.slot === "IR" || p.status !== "ACTIVE");
  const excluded: Player[] = [];
  const date = nbaDate(new Date(now));
  const canPlay = (p: Player, day: string, locked = false) => {
    if (p.slot !== "IR" && p.status === "ACTIVE") return true;
    const override = options.availabilityOverrides?.[p.id];
    if (!locked && override !== undefined) return override && (p.slot !== "IR" || !!options.activatedPlayerIds?.includes(p.id));
    if (scenario === "conservative") return false;
    // An explicit selection leaves every other IR player inactive. Undefined
    // preserves the all-return scenario used by existing MCP/trade callers.
    if (p.slot === "IR" && options.activatedPlayerIds && !options.activatedPlayerIds.includes(p.id)) return false;
    // A hypothetical return never overrides today's OUT status or IR placement.
    return day > date || (p.slot !== "IR" && isUncertain(p));
  };
  const result: Projection = {
    side: { teamId, wins: null, ties: null, stats: {}, performers: [], performanceComplete: false },
    scenario, availabilityAsOf: data.syncedAt,
    assumptions: affected.map(p => ({ playerId: p.id, name: p.name, status: p.status, slot: p.slot, reason: availabilityReason(p) })),
    rosterExclusions: fullRoster.filter(p => options.omittedPlayerIds?.includes(p.id)).map(p => ({ playerId: p.id, name: p.name })),
    pendingRosterPlayers: pending.map(p => ({ playerId: p.id, name: p.name })),
    activationPlayerIds: [], activationSlotsNeeded: 0, exclusions: [],
    games: 0, liveGames: 0, benched: 0, excluded, missing: [], baselineEstimates: [], outlookEstimates: [], issue: null, players: [], days: [],
  };
  const fail = (issue: string) => {
    result.issue = issue;
    result.side.stats = {};
    result.games = result.liveGames = result.benched = 0;
    result.players = []; result.days = [];
    return result;
  };
  const schedule = data.forecastSchedule;
  if (!schedule) return fail("Schedule unavailable.");
  const current = window.period === data.league.matchupPeriod;
  if (date > window.end || (current && date < window.start) || (!current && date >= window.start)) return fail("Waiting for the next league sync.");
  if (current && Math.abs(now - Date.parse(data.matchupSyncedAt ?? data.syncedAt)) > 15 * 60_000) return fail("Waiting for fresh matchup totals.");
  if (current && schedule.lineupDate !== date) return fail("Waiting for today’s lineups.");
  const activeCount = roster.filter(p => p.slot !== "IR").length;
  if (activeCount > activeCapacity) return fail(`Roster needs ${activeCount - activeCapacity} non-IR roster slot(s) freed before projecting.`);
  const totals: Record<string, number | null> = Object.fromEntries(COUNTS.map(c => [c, 0]));
  if (current) {
    const actual = weekSides(data.matchups, window.period).get(teamId)?.stats;
    if (!actual || COUNTS.some(c => actual[c] == null || !Number.isFinite(actual[c]) || actual[c]! < 0))
      return fail("Current matchup totals unavailable.");
    for (const c of COUNTS) totals[c] = actual[c]!;
  }
  const dailyRoster = current ? schedule.lineups?.find(lineup => lineup.teamId === teamId) : undefined;
  const dailySlots = new Map(dailyRoster?.entries.map(entry => [entry.playerId, entry.slot]));
  if (dailyRoster && dailySlots.size !== dailyRoster.entries.length) return fail("Today’s lineup contains duplicate players.");
  const playerById = new Map(data.players.map(player => [player.id, player]));
  const dailyPlayers: Player[] = [];
  for (const entry of dailyRoster?.entries ?? []) {
    const player = playerById.get(entry.playerId);
    if (!player) return fail(`Today’s lineup player ${entry.playerId} is unavailable.`);
    dailyPlayers.push({ ...player, slot: entry.slot });
  }
  const counts = new Map<number, number>();
  const add = (player: Player, fraction: number) => {
    if (!(fraction > 0)) return;
    counts.set(player.id, (counts.get(player.id) ?? 0) + fraction);
    const estimate = outlook.estimates.get(player.id);
    const stats = estimate?.stats;
    if (!stats) { if (!result.missing.some(p => p.id === player.id)) result.missing.push(player); return; }
    if (!result.outlookEstimates.some(p => p.playerId === player.id)) result.outlookEstimates.push(estimate);
    if (estimate.source === "previous_only" && !result.baselineEstimates.some(p => p.playerId === player.id))
      result.baselineEstimates.push({ playerId: player.id, name: player.name, season: estimate.priorSeason!, gamesPlayed: estimate.priorGames });
    for (const c of COUNTS) totals[c]! += stats[c]! * fraction;
  };
  const days = [...new Set(schedule.games.filter(g => g.date >= window.start && g.date <= window.end && (!current || g.date >= date)).map(g => g.date))].sort();
  const gameState = (game: ForecastSchedule["games"][number]) =>
    game.date === date ? today?.games.find(g => sameNbaGame(g, game)) : undefined;
  const isLocked = (game: ForecastSchedule["games"][number], live: ReturnType<typeof gameState>) =>
    current && game.date === date && (Date.parse(game.startsAt) <= now || live?.state === "live" || live?.state === "final");
  const returning = roster.filter(p => p.slot === "IR" && schedule.games.some(game => {
    if (!days.includes(game.date) || ![nbaAbbrev(game.home), nbaAbbrev(game.away)].includes(nbaAbbrev(p.nbaTeam))) return false;
    if (game.date === date && dailyRoster && !dailySlots.has(p.id)) return false;
    const live = gameState(game);
    return !isLocked(game, live) && !["cancelled", "postponed", "suspended"].includes(live?.state ?? "") && canPlay(p, game.date);
  }));
  result.activationPlayerIds = returning.map(p => p.id);
  result.activationSlotsNeeded = Math.max(0, activeCount + returning.length - activeCapacity);
  if (result.activationSlotsNeeded) return fail(`IR return scenario needs ${result.activationSlotsNeeded} non-IR roster slot(s) freed. No drops assumed.`);
  for (const day of days) {
    const games = schedule.games.filter(g => g.date === day);
    const gameFor = (p: Player) => games.find(g => [nbaAbbrev(g.home), nbaAbbrev(g.away)].includes(nbaAbbrev(p.nbaTeam)));
    const slots = [...schedule.slots];
    const candidates: Player[] = [];
    // Today's scoring roster can differ from current ownership until tomorrow.
    const dated = current && day === date && dailyRoster;
    const pool = dated ? dailyPlayers : fullRoster;
    const lockedPregame: number[] = [];
    for (const player of pool) {
      const game = gameFor(player);
      if (!game) continue;
      const live = gameState(game);
      const locked = isLocked(game, live);
      if (!locked && (dated ? options.omittedPlayerIds?.includes(player.id) : !roster.includes(player))) continue;
      const available = canPlay(player, day, locked);
      if (!available) {
        if (!excluded.some(p => p.id === player.id)) excluded.push(player);
        result.exclusions.push({ playerId: player.id, date: day, reason: !locked && options.availabilityOverrides?.[player.id] === false ? "Excluded by your availability selection" : player.slot === "IR" && options.activatedPlayerIds && !options.activatedPlayerIds.includes(player.id) ? "IR: not selected for activation" : availabilityReason(player) });
      }
      if (player.slot === "IR" && !available) continue;
      if (live && ["postponed", "cancelled", "suspended"].includes(live.state)) continue;
      if (locked) {
        // A started player keeps their actual slot, even when their game is final.
        if (player.slot === null) return fail(`Today’s lineup slot is unavailable for ${player.name}.`);
        if (player.slot === "BE") continue;
        const slot = slots.indexOf(player.slot);
        if (slot < 0) return fail(`Today’s lineup slot could not be verified for ${player.name}.`);
        slots.splice(slot, 1);
        if (!live || today?.date !== date || today.status === "error") return fail("Live game status unavailable.");
        // A final game has no remaining production, however old its clock is.
        if (live.state === "final") continue;
        const clockTime = live.clockFetchedAt === undefined
          ? (today.status === "ready" ? today.fetchedAt : null)
          : live.clockFetchedAt;
        const freshClock = clockTime && Math.abs(now - Date.parse(clockTime)) < 90_000;
        if (!freshClock || live.remainingFraction == null)
          return fail("Live game status unavailable.");
        if (available && live.state === "scheduled" && live.remainingFraction === 1) {
          // Fantasy slots can lock at scheduled tip before the NBA game starts.
          lockedPregame.push(player.id);
          result.games++;
          add(player, 1);
        } else if (live.state === "live" && available) { result.liveGames++; add(player, live.remainingFraction); }
      } else if (available) {
        candidates.push(player);
      }
    }
    const plan = dailyLineupPlan(candidates, slots, p => outlookScores.get(p.id) ?? 0), selected = plan.players;
    result.days.push({ date: day, lockedSlots: schedule.slots.length - slots.length, selectedPlayerIds: [...lockedPregame, ...selected.map(p => p.id)], openSlots: plan.openSlots, benchedPlayerIds: candidates.filter(p => !selected.includes(p)).map(p => p.id) });
    result.games += selected.length;
    result.benched += candidates.length - selected.length;
    for (const player of selected) add(player, 1);
  }
  result.players = [...counts].map(([id, games]) => ({ player: playerById.get(id)!, games })).sort((a, b) => b.games - a.games || a.player.id - b.player.id);
  // Missing baselines must not look like zero production or a definitive winner.
  if (result.missing.length) return fail(`Missing season stats: ${result.missing.map(p => p.name).join(", ")}.`);
  totals["FG%"] = totals.FGA! > 0 ? totals.FGM! / totals.FGA! : null;
  totals["FT%"] = totals.FTA! > 0 ? totals.FTM! / totals.FTA! : null;
  // Compare the displayed precision, so visually identical projections tie.
  for (const c of Object.keys(totals)) if (totals[c] != null)
    totals[c] = Math.round(totals[c]! * (c.includes("%") ? 1000 : 10)) / (c.includes("%") ? 1000 : 10);
  result.side.stats = totals;
  return result;
}

/** A draft that exceeds IR capacity must not erase the usable roster forecast.
 * Keep its required space separate so the UI can clearly label the fallback.
 * Missing data and other projection failures remain failures.
 */
export function previewRosterForecast(data: Snapshot, teamId: number, window: ForecastWindow, now: number, today: TodayData | undefined, options: ProjectionOptions & { activatedPlayerIds: number[] }) {
  const requested = projectTeam(data, teamId, window, now, today, options);
  const pendingSlots = requested.activationSlotsNeeded;
  const projection = pendingSlots > 0
    ? projectTeam(data, teamId, window, now, today, { ...options, activatedPlayerIds: [], omittedPlayerIds: [] })
    : requested;
  return { projection, pendingSlots };
}

export function forecastScore(home: Projection, away: Projection) {
  return home.issue || away.issue ? null : compareCategories(home.side.stats, away.side.stats);
}
export function closeCategories(home: Projection, away: Projection) {
  return CATEGORIES.filter(c => {
    const a = home.side.stats[c], b = away.side.stats[c];
    return a != null && b != null && a !== b && (c.includes("%") ? Math.abs(a - b) <= .015 : Math.abs(a - b) / Math.max(a, b, 1) <= .05);
  });
}

/** Shared wire/UI summary: keep injury assumptions next to every projection. */
export function projectionSummary(p: Projection) {
  return { teamId: p.side.teamId, stats: p.side.stats, games: p.issue ? null : p.games,
    liveGames: p.issue ? null : p.liveGames, benchedGames: p.issue ? null : p.benched,
    outlookModel: OUTLOOK_MODEL, issue: p.issue, scenario: p.scenario, availabilityAsOf: p.availabilityAsOf,
    rosterExclusions: p.rosterExclusions, pendingRosterPlayers: p.pendingRosterPlayers, assumptions: p.assumptions, exclusions: p.exclusions, activationPlayerIds: p.activationPlayerIds,
    activationSlotsNeeded: p.activationSlotsNeeded, excludedPlayerIds: p.excluded.map(p => p.id),
    missingPlayerIds: p.missing.map(p => p.id), baselineEstimates: p.baselineEstimates, outlookEstimates: p.outlookEstimates,
    players: p.issue ? [] : p.players.map(row => ({ playerId: row.player.id, games: row.games })) };
}

export function tradeProduction(data: Snapshot, teamId: number, before: Player[], after: Player[], now: number, scenario: AvailabilityScenario) {
  const window = data.forecastSchedule?.windows.find(w => w.period === data.league.matchupPeriod + 1);
  if (!window) return { window: null, issue: "Next-week schedule unavailable.", before: null, after: null };
  const outlook = buildOutlook(data);
  const project = (roster: Player[]) => projectTeam({ ...data, players: roster.map(p => ({ ...p, teamId })) }, teamId, window, now, undefined, { scenario, outlook });
  return { window, issue: null, before: project(before), after: project(after) };
}
