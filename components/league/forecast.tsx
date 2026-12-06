"use client";
import { Disclosure } from "../ui/disclosure";
import { useMemo, useState } from "react";
import type { Snapshot } from "@/lib/schema";
import type { TodayData } from "@/lib/nba";
import { closeCategories, forecastScore, previewRosterForecast, scheduledOpponent, type Projection } from "@/lib/forecast";
import type { AvailabilityScenario } from "@/lib/availability";
import { Select } from "../ui/select";
import { Empty, Tabs } from "../ui/primitives";
import { TeamAvatar } from "./avatars";
import { teamOptions } from "./team-select";
import { CategoryComparison } from "./category-comparison";
import { Rivalries } from "./rivalries";
import { MatchupClash } from "./matchup-clash";

import { buildOutlook } from "@/lib/outlook";
import { ForecastDetails } from "./forecast-details";

const dayLabel = (date: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
function Coverage({ projection, pendingSlots }: { projection: Projection; pendingSlots: number }) {
  return <span className="forecast-games">{projection.issue ? projection.issue : `${projection.games} games${projection.liveGames ? ` + ${projection.liveGames} live` : ""}`}{pendingSlots > 0 && <small className="forecast-pending" role="status">IR changes pending · Free {pendingSlots} roster {pendingSlots === 1 ? "slot" : "slots"}.{!projection.issue && " Showing current roster without IR returns."}</small>}{projection.baselineEstimates.map(p => <small className="forecast-baseline" key={p.playerId}>{p.name}: estimated from {p.season - 1}–{String(p.season).slice(-2)} ({p.gamesPlayed} games)</small>)}</span>;
}
export function Forecast({ data, today }: { data: Snapshot; today?: TodayData }) {
  const [horizon, setHorizon] = useState<"next" | "remaining" | "whatif">("next");
  const [scenario, setScenario] = useState<AvailabilityScenario>("conservative");
  const [omitted, setOmitted] = useState<number[]>([]);
  const [choices, setChoices] = useState<Record<number, boolean>>({});
  const resetChoices = () => { setChoices({}); setOmitted([]); };
  const isIncluded = (id: number, ir: boolean) => choices[id] ?? (scenario === "if_available" && !ir);
  const [a, setA] = useState(data.teams[0]?.id);
  const [b, setB] = useState<number | null>(null);
  const schedule = data.forecastSchedule;
  const period = data.league.matchupPeriod + (horizon === "next" ? 1 : 0);
  const window = schedule?.windows.find(w => w.period === period);
  const home = data.teams.find(t => t.id === a) ?? data.teams[0];
  const opponent = b ?? scheduledOpponent(schedule, period, home?.id);
  const away = data.teams.find(t => t.id === opponent && t.id !== home?.id) ?? data.teams.find(t => t.id !== home?.id);
  // The page refreshes automatically; tie projections to the same render instant.
  const outlook = useMemo(() => buildOutlook(data), [data]);
  const previews = useMemo(() => {
    const now = Date.now();
    const affected = data.players.filter(p => (p.teamId === home?.id || p.teamId === away?.id) && (p.slot === "IR" || p.status !== "ACTIVE"));
    const availabilityOverrides = Object.fromEntries(affected.map(p => [p.id, choices[p.id] ?? (scenario === "if_available" && p.slot !== "IR")]));
    const activatedPlayerIds = affected.filter(p => p.slot === "IR" && availabilityOverrides[p.id]).map(p => p.id);
    const options = { scenario, outlook, activatedPlayerIds, omittedPlayerIds: omitted, availabilityOverrides };
    return window && home && away ? [previewRosterForecast(data, home.id, window, now, today, options), previewRosterForecast(data, away.id, window, now, today, options)] as const : null;
  }, [data, today, window, home, away, scenario, omitted, choices, outlook]);
  const projections = previews ? [previews[0].projection, previews[1].projection] as const : null;
  const views = <Tabs label="Forecast view" value={horizon} onChange={value => { setHorizon(value); setB(null); resetChoices(); }} options={[{ value: "next", label: "Next week" }, { value: "remaining", label: "Rest of this week" }, { value: "whatif", label: "What if" }]} />;
  if (horizon === "whatif") return <div className="forecast-room"><div className="rivalry-toolbar">{views}</div><Rivalries data={data} mode="whatif" /></div>;
  if (!home || !away) return <Empty>Two teams are needed for a forecast.</Empty>;
  const score = projections ? forecastScore(...projections) : null;
  const ready = score && !score.missing;
  const close = projections ? closeCategories(...projections) : [];
  return <div className="forecast-room">
    <div className="rivalry-toolbar">
      {views}
      <Select label="Availability scenario" value={Object.keys(choices).length ? "custom" : scenario} onChange={value => {
        if (value !== "custom") { setScenario(value as AvailabilityScenario); resetChoices(); }
      }} options={[{value:"conservative",label:"Conservative availability"},{value:"if_available",label:"Assume injured players available"}, ...(Object.keys(choices).length ? [{value:"custom",label:"Custom availability"}] : [])]} />
      {window && <span className="forecast-dates">Week {period} · {dayLabel(window.start)}–{dayLabel(window.end)}</span>}
    </div>
    <div className="rivalry-selectors">
      <Select label="First team" value={String(home.id)} onChange={value => { setA(Number(value)); setB(null); resetChoices(); }} options={teamOptions(data.teams)} />
      <Select label="Second team" value={String(away.id)} onChange={value => { setB(Number(value)); resetChoices(); }} options={teamOptions(data.teams.filter(t => t.id !== home.id))} />
    </div>
    <Disclosure className="forecast-details" title="Player availability">
      <p className="forecast-quiet">Check players on either team to assume they play in unstarted games. IR returns need an open roster spot.</p>
      <div className="forecast-team-panels">{[home, away].map((team, index) => {
        const roster = data.players.filter(p => p.teamId === team.id);
        const affected = roster.filter(p => p.status !== "ACTIVE" || p.slot === "IR");
        const pending = previews?.[index].pendingSlots ?? 0;
        const hasExclusions = roster.some(p => omitted.includes(p.id));
        return <section className={`forecast-team-panel ${index ? "away" : "home"}`} key={team.id}>
          <div className="forecast-team-heading"><TeamAvatar team={team} /><h3>{team.name}</h3></div>
          <div className="forecast-team-section">
            {affected.length ? affected.map(p => <label className="forecast-roster-option" key={p.id}><input type="checkbox" checked={isIncluded(p.id, p.slot === "IR")} onChange={event => {
              const checked = event.currentTarget.checked;
              setChoices(previous => ({ ...previous, [p.id]: checked }));
              if (p.slot === "IR" && !checked && !affected.some(other => other.slot === "IR" && other.id !== p.id && choices[other.id])) {
                setOmitted(ids => ids.filter(id => !roster.some(player => player.id === id)));
              }
            }} />{p.slot === "IR" ? "Activate" : "Include"} {p.name} · {p.slot === "IR" ? "IR" : p.status.replaceAll("_", " ")}</label>) : <p className="forecast-quiet">No injured or IR players.</p>}
            {(pending > 0 || hasExclusions) && <div className="forecast-roster-space">
              <h4>{pending > 0 ? `Free ${pending} more roster ${pending === 1 ? "slot" : "slots"}` : "Roster space ready"}</h4>
              {roster.filter(p => p.slot !== "IR" && !previews?.[index].projection.pendingRosterPlayers.some(row => row.playerId === p.id)).map(p => <label className="forecast-roster-option" key={p.id}><input type="checkbox" checked={omitted.includes(p.id)} onChange={event => { const checked = event.currentTarget.checked; setOmitted(ids => checked ? [...ids, p.id] : ids.filter(id => id !== p.id)); }} />Exclude {p.name}</label>)}
            </div>}
          </div>
        </section>;
      })}</div>
    </Disclosure>
    {!projections ? <Empty>{schedule ? "Forecast unavailable for this matchup period." : "Forecast available after the next schedule import."}</Empty> : <>
      <section className="rivalry-duel forecast-duel" aria-label={`Projected matchup: ${home.name} versus ${away.name}`}>
        <div className="rivalry-stage">
          <MatchupClash home={ready ? score.home : null} away={ready ? score.away : null} />
          <div className="rivalry-fighter home"><TeamAvatar team={home} large /><h2>{home.name}</h2><strong className="home-score">{ready ? score.home : "—"}</strong><Coverage projection={projections[0]} pendingSlots={previews![0].pendingSlots} /></div>
          <div className="rivalry-vs forecast-vs"><span>Projected</span>{ready && score.ties > 0 && <small>{score.ties} tied</small>}</div>
          <div className="rivalry-fighter away"><TeamAvatar team={away} large /><h2>{away.name}</h2><strong className="away-score">{ready ? score.away : "—"}</strong><Coverage projection={projections[1]} pendingSlots={previews![1].pendingSlots} /></div>
        </div>
        <CategoryComparison home={projections[0].side} away={projections[1].side} homeName={home.name} awayName={away.name} close={close} />
      </section>
      <ForecastDetails data={data} teams={[home, away]} projections={projections} remaining={horizon === "remaining"} />
    </>}
  </div>;
}
