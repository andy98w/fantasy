/** One refresh per process; warm reads stay available while the source recovers. */
export function createResilientCache<T>(options: {
  read: () => Promise<T>; ttlMs: number; maxStaleMs: number;
  clock?: () => number; onFailure?: (error: unknown, failures: number) => void;
}) {
  const clock = options.clock ?? Date.now;
  let value: T | undefined, savedAt = 0, retryAt = 0, failures = 0;
  let pending: Promise<void> | undefined;
  const usable = () => value !== undefined && clock() - savedAt <= options.maxStaleMs;
  const refresh = () => pending ??= (async () => {
    try { value = await options.read(); savedAt = clock(); failures = 0; }
    catch (error) { failures++; options.onFailure?.(error, failures); }
    finally { retryAt = clock() + options.ttlMs; pending = undefined; }
  })();
  return async (fresh = false) => {
    if (pending) { if (fresh || !usable()) await pending; }
    else if (clock() >= retryAt) {
      const work = refresh();
      if (fresh || !usable()) await work;
    }
    return { value: usable() ? value : undefined, stale: failures > 0, failures };
  };
}
