import { nbaDate, type PerformanceDay } from "./nba";

// Server-side cadence, shared by visitors. Never sleep across the tip-off window.
export function nbaPollInterval(day: PerformanceDay | undefined, now: number): number {
  if (!day || day.status !== "ready" || day.boxscoreStatus === "error" || day.boxscoreStatus === "partial") return 60_000;
  if (day.games.some(game => game.state === "live" || game.state === "suspended")) return 30_000;
  let interval = day.date < nbaDate(new Date(now)) ? 3_600_000 : 900_000;
  for (const game of day.games) {
    if (!["scheduled", "delayed", "unknown"].includes(game.state)) continue;
    const untilWindow = Date.parse(game.startsAt) - now - 15 * 60_000;
    if (untilWindow <= 0 && now < Date.parse(game.startsAt) + 6 * 3_600_000) return 60_000;
    if (untilWindow > 0) interval = Math.min(interval, untilWindow);
  }
  return Math.max(1000, interval);
}
