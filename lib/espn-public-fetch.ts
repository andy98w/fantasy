/** Circuit breaker for public NBA feeds only; fantasy league access is separate. */
export function createEspnPublicFetch(request: typeof fetch = fetch, clock = Date.now): typeof fetch {
  const states = new Map<string, { blockedUntil: number; failures: number; probing: boolean }>();
  return async (input, init) => {
    const origin = new URL(input instanceof Request ? input.url : String(input)).origin;
    let state = states.get(origin);
    if (!state) { state = { blockedUntil: 0, failures: 0, probing: false }; states.set(origin, state); }
    if (clock() < state.blockedUntil || state.probing) throw new Error("NBA feed cooling down");
    const probe = state.failures > 0;
    if (probe) state.probing = true;
    try {
      const response = await request(input, init);
      if (response.status === 403 || response.status === 429) {
        state.failures += 1;
        const retry = response.headers.get("retry-after");
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? "") - clock();
        const delay = Math.max(Math.min(3_600_000, 900_000 * 2 ** Math.min(state.failures - 1, 2)), Number.isFinite(seconds) ? seconds : 0);
        state.blockedUntil = Math.max(state.blockedUntil, clock() + delay);
        console.warn(JSON.stringify({ event: "nba_feed_backoff", status: response.status, retryAt: new Date(state.blockedUntil).toISOString() }));
      } else if (probe && response.ok) {
        state.failures = 0;
        state.blockedUntil = 0;
      } else if (probe) {
        state.blockedUntil = Math.max(state.blockedUntil, clock() + 900_000);
      }
      return response;
    } catch (error) {
      if (probe) state.blockedUntil = Math.max(state.blockedUntil, clock() + 900_000);
      throw error;
    } finally {
      if (probe) state.probing = false;
    }
  };
}

const shared = globalThis as typeof globalThis & { espnPublicFetch?: typeof fetch };
export const espnPublicFetch = shared.espnPublicFetch ??= createEspnPublicFetch();
