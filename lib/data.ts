import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { createPool, readWithRetry, safeDatabaseCode } from "./postgres";
import { createResilientCache } from "./resilient-cache";
import { snapshotSchema, type Snapshot } from "./schema";
import demo from "./demo.json";
import { mergeLiveScores } from "./live-scores";
import { applyResultCorrections } from "./result-corrections";
const globalDb = globalThis as unknown as {
  pool?: Pool;
  fantasyBase?: {key: string; id: string; snapshot: Snapshot};
  fantasyCache?: {key: string; load: ReturnType<typeof createResilientCache<DataResult>>};
};
export type DataResult = {
  snapshot: Snapshot | null;
  error: string | null;
  syncFailure: string | null;
  stale?: boolean;
};
async function readLeague(): Promise<DataResult> {
  if ((process.env.DATA_MODE ?? "demo") === "demo") {
    return {
      snapshot: snapshotSchema.parse(demo),
      error: null,
      syncFailure: null,
    };
  }
  let value: unknown;
  let latestSnapshotId = "";
  let liveScores: unknown;
  let syncFailure: string | null = null;
  if (process.env.DATABASE_URL) {
    const pool = (globalDb.pool ??= createPool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
    }));
    const params = [
      Number(process.env.ESPN_LEAGUE_ID ?? 1834203755),
      Number(process.env.ESPN_SEASON ?? 2027),
    ];
    const identity = `${process.env.DATABASE_URL}:${params.join(":")}`;
    const latest = await readWithRetry(pool,
      "SELECT id FROM league_snapshots WHERE league_id=$1 AND season=$2 ORDER BY captured_at DESC,id DESC LIMIT 1", params);
    const id = String(latest.rows[0]?.id ?? "");
    latestSnapshotId = id;
    if (globalDb.fantasyBase?.key === identity && globalDb.fantasyBase.id === id) value = globalDb.fantasyBase.snapshot;
    else {
      const result = await readWithRetry(pool,
        "SELECT payload FROM league_snapshots WHERE league_id=$1 AND season=$2 AND id=$3", [...params, id || null]);
      value = result.rows[0]?.payload;
    }
    try {
      liveScores = (await readWithRetry(pool,"SELECT payload FROM league_live_scores WHERE league_id=$1 AND season=$2", params)).rows[0]?.payload;
    } catch {
      syncFailure = "Live scores unavailable. Showing the saved import.";
      console.error(JSON.stringify({event:"league_live_scores_unavailable"}));
    }
    try {
      const status = await readWithRetry(pool,
        "SELECT succeeded,message FROM sync_runs WHERE league_id=$1 AND season=$2 ORDER BY finished_at DESC,id DESC LIMIT 1",
        params,
      );
      if (status.rows[0]?.succeeded === false)
        syncFailure = status.rows[0].message;
    } catch {
      // Optional diagnostics must not hide an already loaded valid snapshot.
      syncFailure = "Sync status unavailable. Showing the saved import.";
      console.error("Sync-status lookup failed; keeping the saved league snapshot.");
    }
  } else {
    const file = path.resolve(
      /* turbopackIgnore: true */ process.env.SNAPSHOT_PATH ??
        "data/league.json",
    );
    value = JSON.parse(
      await readFile(/* turbopackIgnore: true */ file, "utf8"),
    );
    try {
      const status = JSON.parse(
        await readFile(
          /* turbopackIgnore: true */ path.join(
            path.dirname(file),
            "sync-status.json",
          ),
          "utf8",
        ),
      );
      if (status.succeeded === false) syncFailure = status.message;
    } catch {
      /* missing optional status does not hide a validated snapshot */
    }
  }
  const snapshot = snapshotSchema.parse(value);
  if (
    snapshot.mode !== "live" ||
    snapshot.league.id !== Number(process.env.ESPN_LEAGUE_ID ?? 1834203755) ||
    snapshot.league.season !== Number(process.env.ESPN_SEASON ?? 2027)
  )
    throw new Error("Snapshot identity mismatch");
  if (process.env.DATABASE_URL) {
    // Only retain validated, identity-matched base data. Live overlays are fetched separately.
    const key = `${process.env.DATABASE_URL}:${snapshot.league.id}:${snapshot.league.season}`;
    globalDb.fantasyBase = {key, id: latestSnapshotId, snapshot};
  }
  return { snapshot: applyResultCorrections(mergeLiveScores(snapshot, liveScores)), error: null, syncFailure };
}

/** Coalesced 15-second refreshes, with a bounded last-good fallback during outages. */
export async function loadLeague(options: {fresh?: boolean} = {}): Promise<DataResult> {
  if ((process.env.DATA_MODE ?? "demo") === "demo") return readLeague();
  const key = [process.env.DATABASE_URL, process.env.SNAPSHOT_PATH, process.env.ESPN_LEAGUE_ID, process.env.ESPN_SEASON].join("|");
  if (globalDb.fantasyCache?.key !== key) {
    globalDb.fantasyBase = undefined;
    globalDb.fantasyCache = {key, load: createResilientCache({read: readLeague, ttlMs: 15_000, maxStaleMs: 86_400_000,
      onFailure: (error, failures) => console.error(JSON.stringify({
        event: failures >= 3 ? "league_refresh_alert" : "league_refresh_failed",
        code: safeDatabaseCode(error), consecutiveFailures: failures,
      })),
    })};
  }
  const result = await globalDb.fantasyCache.load(options.fresh);
  if (result.value) return {...result.value, stale: result.stale,
    syncFailure: result.stale ? "Database temporarily unavailable. Showing the last successful import." : result.value.syncFailure};
  return {snapshot: null, stale: true, syncFailure: null,
    error: "Your league has not been imported, or its latest snapshot could not be read. Check the connection setup and run a successful sync."};
}

/** Read retained daily captures without exposing raw ESPN payloads. */
export async function loadPowerHistory(current: Snapshot, request: import("./mcp/power-history").HistoryRequest) {
  const { extractPowerHistory } = await import("./mcp/power-history");
  if (current.mode === "demo") return extractPowerHistory([current], current, request, "demo");
  if (!process.env.DATABASE_URL) {
    const file = path.resolve(/* turbopackIgnore: true */ process.env.SNAPSHOT_PATH ?? "data/league.json");
    const raw = JSON.parse(await readFile(/* turbopackIgnore: true */ file, "utf8"));
    return extractPowerHistory([raw], current, request, "local");
  }
  const pool = globalDb.pool ??= createPool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
  const { retainedPowerSnapshots } = await import("./mcp/history-store");
  const rows = await retainedPowerSnapshots(pool, current.league.id, current.league.season, request.from, request.to);
  return extractPowerHistory(rows.rows.map(row => row.payload), current, request, "database");
}

const recapCache = new Map<string, { expires: number; pending: Promise<import("./recap-roster").RecapRoster | undefined> }>();
/** Small, dated roster for the last-played slate; never substitutes current slots. */
export async function loadRecapRoster(current: Snapshot, date: string) {
  const { recapRosterFromSnapshot } = await import("./recap-roster");
  const fromCurrent = recapRosterFromSnapshot(current, current, date);
  if (fromCurrent) return fromCurrent;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !process.env.DATABASE_URL || current.mode !== "live") return;
  const key = `${current.league.id}:${current.league.season}:${date}`, cached = recapCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.pending;
  if (recapCache.size >= 8) recapCache.delete(recapCache.keys().next().value!);
  const pending = (async () => {
    try {
      const pool = globalDb.pool ??= createPool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
      const { retainedRecapSnapshot } = await import("./recap-roster-store");
      const result = await retainedRecapSnapshot(pool, current.league.id, current.league.season, date);
      return recapRosterFromSnapshot(result.rows[0]?.payload, current, date);
    } catch { return undefined; } // An optional recap cannot take down the league.
  })();
  recapCache.set(key, { expires: Date.now() + 60_000, pending });
  return pending;
}
