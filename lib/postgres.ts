import { Pool, type PoolConfig } from "pg";

export function createPool(config: PoolConfig) {
  const pool = new Pool(config);
  // pg removes failed idle connections. Handling its error event keeps a
  // temporary DB disconnect from becoming an uncaught process exception.
  pool.on("error", () => console.error("Idle database connection lost; the pool will reconnect."));
  return pool;
}

const retryCodes = new Set(["57014", "08000", "08003", "08006", "57P01", "57P02", "57P03", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"]);
export function safeDatabaseCode(error: unknown) {
  const code = (error as {code?: unknown})?.code;
  return typeof code === "string" && /^(?:[0-9A-Z]{5}|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE)$/.test(code) ? code : "UNKNOWN";
}
/** Read-only retries. Destroy the failed connection before the single retry. */
export async function readWithRetry(pool: Pool, sql: string, params: unknown[]): Promise<import("pg").QueryResult> {
  for (let attempt = 0; ; attempt++) {
    let client: import("pg").PoolClient | undefined;
    try {
      client = await pool.connect();
      const config: import("pg").QueryConfig & {query_timeout: number} = {text: sql, values: params, query_timeout: 6500};
      return await client.query(config);
    } catch (error) {
      if (client) { client.release(true); client = undefined; }
      const message = error instanceof Error ? error.message : "";
      const transient = retryCodes.has(safeDatabaseCode(error)) || /timeout|connection terminated|connection closed/i.test(message);
      if (attempt || !transient) throw error;
    } finally { client?.release(); }
  }
}
