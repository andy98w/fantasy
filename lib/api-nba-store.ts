import { createHash } from "node:crypto";
import { createPool } from "./postgres";
import { apiNbaGames, apiNbaResponse } from "./api-nba";

export type CachedNba = { rows: unknown[]; fetchedAt: string; stale: boolean };
export type NbaCache = { payload: unknown; fetchedAt: number };
export interface NbaBudgetStore {
  read(key: string): Promise<NbaCache | null>;
  claim(key: string, ttl: number, limit: number): Promise<boolean>;
  save(key: string, payload: unknown): Promise<void>;
  cooldown(milliseconds: number, key?: string): Promise<void>;
}
/** Shared quota reservations are committed before HTTP, so failures and crashes count too. */
export class PostgresNbaBudget implements NbaBudgetStore {
  private pool: ReturnType<typeof createPool>;
  private ready?: Promise<unknown>;
  constructor(url: string | ReturnType<typeof createPool>, private account: string) {
    this.pool = typeof url === "string" ? createPool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000, statement_timeout: 5000 }) : url;
  }
  private init() {
    return this.ready ??= (async () => {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('nba-api-schema'))");
        await client.query(`CREATE TABLE IF NOT EXISTS nba_api_cache (account text NOT NULL, key text NOT NULL, payload jsonb, fetched_at timestamptz, lease_until timestamptz, PRIMARY KEY(account,key));
          CREATE TABLE IF NOT EXISTS nba_api_budget (account text PRIMARY KEY, day date NOT NULL, used integer NOT NULL, last_request timestamptz NOT NULL, blocked_until timestamptz);`);
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    })().catch(e => { this.ready = undefined; throw e; });
  }
  async read(key: string) {
    await this.init();
    const result = await this.pool.query("SELECT payload, fetched_at FROM nba_api_cache WHERE account=$1 AND key=$2", [this.account, key]);
    const row = result.rows[0];
    return row?.payload && row.fetched_at ? { payload: row.payload, fetchedAt: new Date(row.fetched_at).getTime() } : null;
  }
  async readMany(keys: string[]): Promise<Map<string, NbaCache>> {
    if (!keys.length) return new Map();
    await this.init();
    const result = await this.pool.query("SELECT key, payload, fetched_at FROM nba_api_cache WHERE account=$1 AND key=ANY($2::text[]) AND payload IS NOT NULL AND fetched_at IS NOT NULL", [this.account, keys]);
    return new Map(result.rows.map(row => [row.key, { payload: row.payload, fetchedAt: new Date(row.fetched_at).getTime() }]));
  }
  async claim(key: string, ttl: number, limit: number) {
    await this.init();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`nba-api:${this.account}`]);
      const cached = await client.query(`SELECT 1 FROM nba_api_cache WHERE account=$1 AND key=$2 AND
        (fetched_at > now() - $3 * interval '1 millisecond' OR lease_until > now())`, [this.account, key, ttl]);
      if (cached.rowCount) { await client.query("COMMIT"); return false; }
      // A shared six-second gap stays within the provider's ten requests/minute.
      const quota = await client.query(`INSERT INTO nba_api_budget(account,day,used,last_request) VALUES($1,(now() AT TIME ZONE 'UTC')::date,1,now())
        ON CONFLICT(account) DO UPDATE SET day=EXCLUDED.day, used=CASE WHEN nba_api_budget.day=EXCLUDED.day THEN nba_api_budget.used+1 ELSE 1 END,last_request=now()
        WHERE (nba_api_budget.day<>EXCLUDED.day OR nba_api_budget.used<$2) AND nba_api_budget.last_request <= now()-interval '6.1 seconds' AND (nba_api_budget.blocked_until IS NULL OR nba_api_budget.blocked_until<=now()) RETURNING used`, [this.account, limit]);
      if (!quota.rowCount) { await client.query("COMMIT"); return false; }
      await client.query(`INSERT INTO nba_api_cache(account,key,lease_until) VALUES($1,$2,now()+interval '1 minute')
        ON CONFLICT(account,key) DO UPDATE SET lease_until=EXCLUDED.lease_until`, [this.account, key]);
      await client.query("COMMIT"); return true;
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
  }
  async cooldown(milliseconds: number, key?: string) {
    if (key) {
      await this.pool.query("UPDATE nba_api_cache SET lease_until=GREATEST(COALESCE(lease_until,now()),now()+$3*interval '1 millisecond') WHERE account=$1 AND key=$2", [this.account, key, milliseconds]);
      return;
    }
    await this.pool.query("UPDATE nba_api_budget SET blocked_until=GREATEST(COALESCE(blocked_until,now()),now()+$2*interval '1 millisecond') WHERE account=$1", [this.account, milliseconds]);
  }
  async save(key: string, payload: unknown) {
    await this.pool.query("UPDATE nba_api_cache SET payload=$3::jsonb, fetched_at=now(), lease_until=NULL WHERE account=$1 AND key=$2", [this.account, key, JSON.stringify(payload)]);
    await this.pool.query("DELETE FROM nba_api_cache WHERE account=$1 AND COALESCE(fetched_at,lease_until)<now()-interval '30 days'", [this.account]);
  }
}
export function apiNbaAccount(key: string) { return createHash("sha256").update(key).digest("hex").slice(0, 24); }
/** Extend only verified schedules; never infer that an empty/error feed means no games. */
function scheduleCacheTtl(path: string, cached: NbaCache, base: number) {
  if (!path.startsWith("/games?") || base < 3_600_000) return base;
  try {
    const games = apiNbaGames(apiNbaResponse(cached.payload).response);
    if (!games.length) return base;
    if (games.every(g => g.state === "final")) return 86_400_000;
    const unfinished = games.filter(g => g.state !== "final");
    if (unfinished.some(g => g.state !== "scheduled")) return base;
    const untilTip = Math.min(...unfinished.map(g => Date.parse(g.startsAt))) - cached.fetchedAt;
    if (untilTip > 15 * 60_000) return Math.min(6 * 3_600_000, untilTip - 15 * 60_000);
    // Wake around tip-off instead of retaining the scheduled state for two hours.
    if (untilTip > -6 * 3_600_000) return untilTip > 0 ? Math.min(15 * 60_000, untilTip) : 15 * 60_000;
    return base;
  } catch { return base; }
}
/** Cross-worker cache reconciliation, with no HTTP requests or quota reservations. */
export async function readCachedNbaGames(store: Pick<PostgresNbaBudget, "readMany">, paths: string[], clock = Date.now): Promise<CachedNba[]> {
  const keys = paths.filter(path => /^\/games\?(date=\d{4}-\d{2}-\d{2}|id=\d+)$/.test(path));
  const cached = await store.readMany(keys);
  return [...cached.entries()].flatMap(([path, entry]) => {
    const age = clock() - entry.fetchedAt;
    if (age > 86_400_000) return [];
    try {
      return [{ rows: apiNbaResponse(entry.payload).response, fetchedAt: new Date(entry.fetchedAt).toISOString(),
        stale: age >= scheduleCacheTtl(path, entry, path.includes("date=") ? 2 * 3_600_000 : 3_600_000) }];
    } catch { return []; }
  });
}
export function createApiNbaRequest(key: string, store: NbaBudgetStore, request: typeof fetch = fetch, clock = Date.now) {
  const pending = new Map<string, Promise<CachedNba>>();
  return (path: string, ttl: number): Promise<CachedNba> => {
    if (!/^\/(games\?(date=\d{4}-\d{2}-\d{2}|id=\d+|season=20\d{2})|players\/statistics\?(game=\d+|season=20\d{2}))$/.test(path)) return Promise.reject(new Error("Invalid API-NBA request"));
    const running = pending.get(path); if (running) return running;
    const job = (async () => {
      const cached = await store.read(path);
      const cacheTtl = cached ? scheduleCacheTtl(path, cached, ttl) : ttl;
      const previous = (stale: boolean): CachedNba => {
        if (!cached || clock() - cached.fetchedAt > 86_400_000) throw new Error("API-NBA waiting for quota or refresh");
        return { rows: apiNbaResponse(cached.payload).response, fetchedAt: new Date(cached.fetchedAt).toISOString(), stale };
      };
      if (cached && clock() - cached.fetchedAt < cacheTtl) return previous(false);
      try {
        // Leave ten requests for diagnostics/other account consumers. All app instances share this reservation.
        if (!await store.claim(path, cacheTtl, 90)) return previous(true);
        const response = await request(`https://v2.nba.api-sports.io${path}`, { headers: { "x-apisports-key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
        if (!response.ok) {
          const retry = Number(response.headers.get("retry-after"));
          await store.cooldown(Math.max(3_600_000, Number.isFinite(retry) ? retry * 1000 : 0));
          throw new Error("API-NBA request unavailable");
        }
        const payload: unknown = await response.json();
        let data;
        try { data = apiNbaResponse(payload); } catch {
          // A season entitlement denial is specific to this query, not a
          // rate limit on otherwise available date/game endpoints.
          const errors = (payload as { errors?: Record<string, unknown> } | null)?.errors;
          const seasonDenied = path.includes("?season=") && errors && Object.keys(errors).length === 1
            && typeof errors.plan === "string" && /not have access to this season/i.test(errors.plan);
          await store.cooldown(seasonDenied ? 86_400_000 : 3_600_000, seasonDenied ? path : undefined);
          throw new Error("API-NBA returned an error");
        }
        await store.save(path, payload);
        return { rows: data.response, fetchedAt: new Date(clock()).toISOString(), stale: false };
      } catch { return previous(true); }
    })();
    pending.set(path, job);
    void job.finally(() => pending.delete(path)).catch(() => {});
    return job;
  };
}
