export const playerNameKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const suffix = /(?:,\s*|\s+)(?:jr|sr|ii|iii|iv)\.?$/i;

export const hasPlayerNameSuffix = (name: string) => suffix.test(name.trim());

/** Prefer the exact name. Allow one omitted suffix only for an unambiguous full name. */
export function matchPlayerName<T extends { name: string }>(name: string, candidates: T[]): T | undefined {
  const full = playerNameKey(name);
  if (!full) return undefined;
  const exact = candidates.filter(player => playerNameKey(player.name) === full);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;

  const base = playerNameKey(name.trim().replace(suffix, ""));
  const matches = candidates.filter(player => playerNameKey(player.name.trim().replace(suffix, "")) === base);
  if (matches.length !== 1) return undefined;
  const candidate = matches[0];
  // Two different explicit suffixes can refer to different people.
  return base === full || playerNameKey(candidate.name) === base ? candidate : undefined;
}
