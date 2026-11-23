import type { Player } from "./schema";
import type { PlayerGame } from "./player-games";

export const CHART_METRICS = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO", "FGM", "FGA", "FTM", "FTA", "FG%", "FT%", "MIN", "Power", "% rostered"] as const;
export type ChartMetric = typeof CHART_METRICS[number];
export function metricValue(player: Player, metric: ChartMetric): number | null {
  const n = metric === "Power" ? player.power : metric === "% rostered" ? player.percentRostered : player.stats[metric];
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}
export function metricLabel(metric: ChartMetric) {
  return ["FG%", "FT%", "Power", "% rostered"].includes(metric) ? metric : `${metric} per game`;
}
export function formatMetric(metric: ChartMetric, n: number) {
  return ["FG%", "FT%"].includes(metric) ? `${(n * 100).toFixed(1)}%` : `${Number(n.toFixed(1))}${metric === "% rostered" ? "%" : ""}`;
}
const keys: Record<string,string> = {PTS:"points", REB:"rebounds", AST:"assists", STL:"steals", BLK:"blocks", TO:"turnovers", MIN:"minutes"};
const parseNumber = (s?: string) => s?.trim() && /^\d+(?:\.\d+)?$/.test(s.trim()) ? Number(s) : null;
export function gameMetric(game: PlayerGame, metric: ChartMetric): number | null {
  if (game.game.state !== "final") return null;
  const minutes = game.stats.minutes;
  if (!minutes || !/^\d+(?::\d{2})?(?:\.\d+)?$/.test(minutes) || parseFloat(minutes) <= 0) return null;
  if (metric === "MIN") {
    const parts = minutes.split(":").map(Number); return parts[0] + (parts[1] ?? 0) / 60;
  }
  if (keys[metric]) return parseNumber(game.stats[keys[metric]]);
  const key = metric === "3PM" ? "threePointFieldGoalsMade-threePointFieldGoalsAttempted" : ["FG%","FGM","FGA"].includes(metric) ? "fieldGoalsMade-fieldGoalsAttempted" : ["FT%","FTM","FTA"].includes(metric) ? "freeThrowsMade-freeThrowsAttempted" : "";
  const pair = game.stats[key]?.match(/^(\d+)\s*[-/]\s*(\d+)$/);
  if (!pair) return null;
  const made=Number(pair[1]), attempted=Number(pair[2]);
  if (made > attempted) return null;
  return ["3PM","FGM","FTM"].includes(metric) ? made : ["FGA","FTA"].includes(metric) ? attempted : attempted > 0 ? made / attempted : null;
}
export function quantile(sorted: number[], p: number) {
  const i = (sorted.length - 1) * p, low=Math.floor(i), high=Math.ceil(i);
  return sorted[low] + (sorted[high] - sorted[low]) * (i-low);
}
/** Empirical central 50% of completed played games, not a confidence interval for a mean. */
export function gameRange(games: PlayerGame[], metric: ChartMetric) {
  const seen = new Set<string>();
  const values = games.flatMap(game => {
    if (seen.has(game.game.id)) return []; seen.add(game.game.id);
    const v=gameMetric(game,metric); return v===null?[]:[v];
  }).sort((a,b)=>a-b);
  return values.length < 8 ? null : {low:quantile(values,.25), high:quantile(values,.75), median:quantile(values,.5), games:values.length};
}
