"use client";
import { useState } from "react";
import type { PlayerGames } from "@/lib/player-games";
import { formatMetric, gameRange, type ChartMetric } from "@/lib/player-distribution";
const metrics: ChartMetric[] = ["PTS","REB","AST","STL","BLK","3PM","TO","FG%","FT%"];
export function GameRanges({log, error=false}:{log:PlayerGames|null;error?:boolean}) {
  const [show,setShow]=useState(false);
  return <div className="game-ranges">
    <label className="range-toggle"><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)} />Show game ranges</label>
    {show && <>
      <p className="chart-note">Middle 80% of completed games · Season history · 8+ games required{log?.stale ? " · History may be out of date" : ""}</p>
      {!log ? <p role="status">{error?"Game history unavailable.":"Loading game history…"}</p> : <div className="range-grid" title="Observed game-to-game variation, not a confidence interval or forecast.">{metrics.map(metric=>{
        const range=gameRange(log.games,metric);
        return <div key={metric}><span>{metric}</span><strong>{range?`${formatMetric(metric,range.low)} – ${formatMetric(metric,range.high)}`:"—"}</strong><small>{range?`${range.games} games`:"Not enough data"}</small></div>;
      })}</div>}
    </>}
  </div>;
}
