"use client";
import { useEffect, useId, useMemo, useState } from "react";
import type { Player, Snapshot } from "@/lib/schema";
import type { TodayData } from "@/lib/nba";
import type { PlayerGames } from "@/lib/player-games";
import { CHART_METRICS, formatMetric, gameRange, metricLabel, metricValue, type ChartMetric } from "@/lib/player-distribution";
import { PlayerAnalysis } from "./player-analysis";
import { PlayerAvatar } from "./avatars";
import { AnalysisPlayerPicker } from "./analysis-player-picker";
import { Select } from "../ui/select";
import { Button, Empty, Tabs } from "../ui/primitives";

export function AnalysisExplorer({data,today}:{data:Snapshot;today?:TodayData}) {
  const [tab,setTab]=useState("player"),[playerId,setPlayerId]=useState<number|undefined>();
  return <div className="analysis-explorer">
    <Tabs label="Analysis views" value={tab} onChange={setTab} options={[{value:"player",label:"Players"},{value:"charts",label:"League charts"}]} />
    {tab==="player" ? <PlayerAnalysis key={playerId??"default"} data={data} today={today} initialPlayerId={playerId} /> :
      <LeagueCharts data={data} onOpen={id=>{setPlayerId(id);setTab("player");}} />}
  </div>;
}
const presets = {scoring:{label:"Scoring efficiency",x:"PTS",y:"FG%"},passing:{label:"Playmaking",x:"TO",y:"AST"},value:{label:"Under the radar",x:"% rostered",y:"Power"}} as const;
function LeagueCharts({data,onOpen}:{data:Snapshot;onOpen:(id:number)=>void}) {
  const clipPrefix = useId().replaceAll(":", "");
  const [preset,setPreset]=useState("scoring"),[x,setX]=useState<ChartMetric>("PTS"),[y,setY]=useState<ChartMetric>("FG%");
  const [scope,setScope]=useState("all"),[minGames,setMinGames]=useState("5"),[nba,setNba]=useState("all");
  const [selected,setSelected]=useState<number|undefined>(),[hover,setHover]=useState<number|undefined>(),[ranges,setRanges]=useState(false);
  const [history,setHistory]=useState<{id:number;log:PlayerGames}|null>(null),[failed,setFailed]=useState(false);
  const rows=useMemo(()=>data.players.filter(p=>p.gamesPlayed>=Number(minGames)&&
    (scope==="all"||(scope==="available"?p.teamId===null:p.teamId!==null))&&(nba==="all"||p.nbaTeam===nba))
    .flatMap(p=>{const xv=metricValue(p,x),yv=metricValue(p,y);return xv===null||yv===null?[]:[{p,x:xv,y:yv}];}),[data.players,minGames,scope,nba,x,y]);
  const active=rows.find(row=>row.p.id===(hover??selected)), player=rows.find(row=>row.p.id===selected)?.p;
  useEffect(()=>{
    if (!ranges||!player||data.mode!=="live") return;
    const controller=new AbortController(); setFailed(false);
    fetch(`/api/players/${player.id}/games?season=${data.league.season}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])})
      .then(async r=>{if(!r.ok)throw Error();return r.json() as Promise<PlayerGames>;})
      .then(log=>{if(!controller.signal.aborted)setHistory({id:player.id,log});})
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[ranges,player?.id,data.league.season,data.mode]);
  const log=history?.id===player?.id?history?.log:undefined;
  const xr=ranges&&log?gameRange(log.games,x):null, yr=ranges&&log?gameRange(log.games,y):null;
  const extent=(metric:ChartMetric,values:number[],range:typeof xr)=>{
    const lo=Math.min(0,...values,range?.low??0), hi=Math.max(1,...values,range?.high??0);
    return [lo, ["FG%","FT%"].includes(metric)?1:metric==="Power"||metric==="% rostered"?100:hi*1.06];
  };
  const xd=extent(x,rows.map(r=>r.x),xr),yd=extent(y,rows.map(r=>r.y),yr);
  const px=(v:number)=>72+(v-xd[0])/(xd[1]-xd[0])*856,py=(v:number)=>510-(v-yd[0])/(yd[1]-yd[0])*450;
  const avgX=rows.reduce((s,r)=>s+r.x,0)/rows.length,avgY=rows.reduce((s,r)=>s+r.y,0)/rows.length;
  const ordered=[...rows].sort((a,b)=>Number(a.p.id===(hover??selected))-Number(b.p.id===(hover??selected)));
  const changePreset=(v:string)=>{setPreset(v);const p=presets[v as keyof typeof presets];if(p){setX(p.x);setY(p.y);}};
  return <section className="league-charts">
    <div className="chart-toolbar">
      <Select label="Chart preset" value={preset} onChange={changePreset} options={[...Object.entries(presets).map(([value,p])=>({value,label:p.label})),{value:"custom",label:"Custom axes"}]} />
      <Select label="Player pool" value={scope} onChange={setScope} options={[{value:"all",label:"All players"},{value:"rostered",label:"Rostered in our league"},{value:"available",label:"Available in our league"}]} />
      <Select label="Minimum games" value={minGames} onChange={setMinGames} options={[1,5,10,20].map(n=>({value:String(n),label:`${n}+ games`}))} />
      <Select label="NBA team" value={nba} onChange={setNba} options={[{value:"all",label:"All NBA teams"},...[...new Set(data.players.map(p=>p.nbaTeam))].filter(Boolean).sort().map(t=>({value:t,label:t}))]} />
    </div>
    <div className="chart-workspace">
      <div className="chart-main">
        <div className="chart-heading"><h2>{presets[preset as keyof typeof presets]?.label??"Player comparison"}</h2><span>{rows.length} players · Season per game</span></div>
        <div className="chart-axes">
          <label>X axis<Select label="X axis" value={x} onChange={v=>{setX(v as ChartMetric);setPreset("custom");}} options={CHART_METRICS.map(v=>({value:v,label:metricLabel(v)}))} /></label>
          <label>Y axis<Select label="Y axis" value={y} onChange={v=>{setY(v as ChartMetric);setPreset("custom");}} options={CHART_METRICS.map(v=>({value:v,label:metricLabel(v)}))} /></label>
        </div>
        {!rows.length?<Empty>No players match these filters.</Empty>:<svg className="player-scatter" viewBox="0 0 1000 580" role="group" aria-label={`${metricLabel(y)} versus ${metricLabel(x)}. Select a player for details.`}>
          {Array.from({length:6},(_,i)=>{const xv=xd[0]+(xd[1]-xd[0])*i/5,yv=yd[0]+(yd[1]-yd[0])*i/5;return <g key={i} className="scatter-grid">
            <line x1={px(xv)} x2={px(xv)} y1="60" y2="510"/><line x1="72" x2="928" y1={py(yv)} y2={py(yv)}/>
            <text x={px(xv)} y="536" textAnchor="middle">{formatMetric(x,xv)}</text><text x="60" y={py(yv)+4} textAnchor="end">{formatMetric(y,yv)}</text>
          </g>;})}
          <line className="scatter-average" x1={px(avgX)} x2={px(avgX)} y1="60" y2="510"><title>Visible players’ mean {formatMetric(x,avgX)}</title></line>
          <line className="scatter-average" x1="72" x2="928" y1={py(avgY)} y2={py(avgY)}><title>Visible players’ mean {formatMetric(y,avgY)}</title></line>
          <text className="scatter-axis-label" x="72" y="30">{metricLabel(y)}</text><text className="scatter-axis-label" x="928" y="573" textAnchor="end">{metricLabel(x)}</text>
          {player && <g className="scatter-range">{xr&&<><line x1={px(xr.low)} x2={px(xr.high)} y1={py(metricValue(player,y)!)} y2={py(metricValue(player,y)!)} /><path d={`M${px(xr.low)},${py(metricValue(player,y)!)-7}v14 M${px(xr.high)},${py(metricValue(player,y)!)-7}v14`}/></>}{yr&&<><line x1={px(metricValue(player,x)!)} x2={px(metricValue(player,x)!)} y1={py(yr.low)} y2={py(yr.high)} /><path d={`M${px(metricValue(player,x)!)-7},${py(yr.low)}h14 M${px(metricValue(player,x)!)-7},${py(yr.high)}h14`}/></>}</g>}
          {ordered.map(({p,x:xv,y:yv})=>{
            const isActive=p.id===(hover??selected), r=isActive?20:13;
            return <g key={p.id} className={`scatter-player ${isActive?"selected":""}`} transform={`translate(${px(xv)},${py(yv)})`} role="button" tabIndex={0} aria-label={`${p.name}, ${x} ${formatMetric(x,xv)}, ${y} ${formatMetric(y,yv)}`} aria-pressed={p.id===selected}
              onClick={()=>setSelected(p.id)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelected(p.id);}}} onMouseEnter={()=>setHover(p.id)} onMouseLeave={()=>setHover(undefined)} onFocus={()=>setHover(p.id)} onBlur={()=>setHover(undefined)}>
              <title>{p.name} · {x}: {formatMetric(x,xv)} · {y}: {formatMetric(y,yv)}</title>
              <defs><clipPath id={`${clipPrefix}-${p.id}`}><circle r={r}/></clipPath></defs>
              <circle r={r} fill="var(--surface-raised)"/>
              <text y="5" textAnchor="middle" fill="var(--text)" fontSize="12">{p.name.split(" ").map(n=>n[0]).slice(0,2).join("")}</text>
              <image href={`https://a.espncdn.com/i/headshots/nba/players/full/${p.id}.png`} x={-r*1.35} y={-r} width={r*2.7} height={r*2} clipPath={`url(#${clipPrefix}-${p.id})`} onError={e=>{e.currentTarget.style.display="none";}}/>
              <circle r={r} fill="none" className="scatter-ring"/>
            </g>;
          })}
        </svg>}
        <div className="chart-bottom"><span>{rows.length>0?"Dashed lines: visible players’ averages":""}</span><label className="range-toggle"><input type="checkbox" checked={ranges} onChange={e=>setRanges(e.target.checked)}/>Show game ranges</label></div>
      </div>
      <aside className="chart-inspector">
        <AnalysisPlayerPicker players={rows.map(r=>r.p)} value={selected} onChange={setSelected}/>
        {active ? <><div className="chart-player-title"><PlayerAvatar player={active.p} large/><div><h3>{active.p.name}</h3><p>{active.p.nbaTeam} / {active.p.position}</p><small>{data.teams.find(t=>t.id===active.p.teamId)?.name??"Available in our league"}</small></div></div>
          <dl className="chart-player-values"><div><dt>{metricLabel(x)}</dt><dd>{formatMetric(x,active.x)}</dd></div><div><dt>{metricLabel(y)}</dt><dd>{formatMetric(y,active.y)}</dd></div><div><dt>Games</dt><dd>{active.p.gamesPlayed}</dd></div><div><dt>Power</dt><dd>{active.p.power??"—"}</dd></div></dl>
          <Button onClick={()=>onOpen(active.p.id)}>View player analysis</Button></> : <div className="chart-prompt"><h3>Find your outliers</h3><p>Select a headshot or search for a player.</p></div>}
        {ranges&&<div className="chart-range-detail" role="status"><h3>Typical game range</h3><p>Middle 80% of completed games.</p>{!player?<p>Select a player to see their range.</p>:data.mode!=="live"?<p>Game history requires live data.</p>:failed?<p>Game history unavailable. Toggle ranges to retry.</p>:!log?<p>Loading game history…</p>:<>{log.stale&&<p>History may be out of date.</p>}{([x,y] as ChartMetric[]).map((metric,i)=>{const range=i===0?xr:yr;return <p key={`${metric}:${i}`}><strong>{metric}</strong> {range?`${formatMetric(metric,range.low)} – ${formatMetric(metric,range.high)} (${range.games} games)`:["Power","% rostered"].includes(metric)?"No per-game range":"Needs 8 completed games with this stat"}</p>;})}</>}
          <small>Observed variation, not a confidence interval or forecast.</small></div>}
      </aside>
    </div>
  </section>;
}
