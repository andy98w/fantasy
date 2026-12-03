/** Circuit breaker for public NBA feeds only; fantasy league access is separate. */
export function createEspnPublicFetch(request: typeof fetch = fetch, clock = Date.now): typeof fetch {
  let blockedUntil = 0;
  let failures = 0;
  let probing = false;
  return async (input, init) => {
    if (clock() < blockedUntil || probing) throw new Error("NBA feed cooling down");
    const probe = failures > 0;
    if (probe) probing = true;
    try {
      const response = await request(input, init);
      if (response.status === 403 || response.status === 429) {
        failures += 1;
        const retry = response.headers.get("retry-after");
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? "") - clock();
        const delay = Math.max(Math.min(3_600_000, 900_000 * 2 ** Math.min(failures - 1, 2)), Number.isFinite(seconds) ? seconds : 0);
        blockedUntil = Math.max(blockedUntil, clock() + delay);
        console.warn(JSON.stringify({ event: "nba_feed_backoff", status: response.status, retryAt: new Date(blockedUntil).toISOString() }));
      } else if (probe && response.ok) {
        failures = 0;
        blockedUntil = 0;
      } else if (probe) {
        blockedUntil = Math.max(blockedUntil, clock() + 900_000);
      }
      return response;
    } catch (error) {
      if (probe) blockedUntil = Math.max(blockedUntil, clock() + 900_000);
      throw error;
    } finally {
      if (probe) probing = false;
    }
  };
}

const shared = globalThis as typeof globalThis & { espnPublicFetch?: typeof fetch };
export const espnPublicFetch = shared.espnPublicFetch ??= createEspnPublicFetch();
