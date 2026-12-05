/** Small independent caches/breakers for public providers. Never share ESPN's denial state. */
export function createPublicJson(request: typeof fetch = fetch, clock = Date.now) {
  const cache = new Map<string, { payload?: unknown; fetchedAt: string; expires: number; pending?: Promise<PublicJson> }>();
  const blocked = new Map<string, number>();
  return async function load(url: string, ttl: number): Promise<PublicJson> {
    const host = new URL(url).hostname;
    if (!["cdn.nba.com", "stats.nba.com"].includes(host)) throw new Error("Invalid public NBA host");
    let entry = cache.get(url);
    if (entry?.pending) return entry.pending;
    const previous = (): PublicJson => {
      if (entry?.payload === undefined || clock() - Date.parse(entry.fetchedAt) >= 86_400_000) throw new Error("Public NBA feed unavailable");
      return { payload: entry.payload, fetchedAt: entry.fetchedAt, stale: clock() - Date.parse(entry.fetchedAt) >= ttl };
    };
    if ((entry?.expires ?? 0) > clock() || (blocked.get(host) ?? 0) > clock()) return previous();
    if (!entry) {
      if (cache.size >= 160) {
        const key = [...cache].find(([, row]) => !row.pending)?.[0];
        if (!key) throw new Error("Public NBA feed busy");
        cache.delete(key);
      }
      entry = { fetchedAt: "", expires: 0 }; cache.set(url, entry);
    }
    const current = entry;
    current.pending = (async () => {
      try {
        const response = await request(url, { cache: "no-store", signal: AbortSignal.timeout(6000),
          headers: { Accept: "application/json", Referer: "https://www.nba.com/", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:144.0) Gecko/20100101 Firefox/144.0" } });
        if (!response.ok) {
          const retry = response.headers.get("retry-after");
          const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - clock() : 0;
          blocked.set(host, clock() + Math.max([403,429].includes(response.status) ? 900_000 : 60_000, Number.isFinite(delay) ? delay : 0));
          throw new Error("Public NBA feed unavailable");
        }
        const payload: unknown = await response.json();
        current.payload = payload; current.fetchedAt = new Date(clock()).toISOString(); current.expires = clock() + ttl;
        return { payload, fetchedAt: current.fetchedAt, stale: false };
      } catch {
        current.expires = clock() + 60_000;
        blocked.set(host, Math.max(blocked.get(host) ?? 0, clock() + 60_000));
        const old = previous(); return { ...old, stale: true };
      } finally { current.pending = undefined; }
    })();
    return current.pending;
  };
}
export type PublicJson = { payload: unknown; fetchedAt: string; stale: boolean };
