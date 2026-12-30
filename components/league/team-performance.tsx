"use client";
import { useMemo, useState } from "react";
import type { Snapshot } from "@/lib/schema";
import type { TodayData } from "@/lib/nba";
import type { RecapRoster } from "@/lib/recap-roster";
import { performanceSummary, teamPerformance, type TeamResult } from "@/lib/team-performance";
import { Disclosure } from "../ui/disclosure";
import { Empty, Tabs } from "../ui/primitives";
import { Select } from "../ui/select";
import { TeamSelect } from "./team-select";
import { TeamAvatar } from "./avatars";
import { dateLabel, signedZ } from "./format";

const keyFor = (row: TeamResult) => row.date ?? String(row.period);
const periodLabel = (key: string) => key.includes("-") ? dateLabel(key + "T12:00:00Z") : "Week " + key;
const rate = (value: number | null) => value === null ? "—" : (value > 0 ? "+" : "") + value.toFixed(2);

function Summary({ label, rows, daily }: { label: string; rows: TeamResult[]; daily: boolean }) {
  const { count, above, perGame } = performanceSummary(rows);
  return <div className="performance-summary">
    <strong>{label}</strong>
    {count ? <><span>Above average in {above} of {count} {daily ? "day" : "week"}{count === 1 ? "" : "s"}</span>
      <b>{rate(perGame)} / game</b></> : <span>No complete {daily ? "days" : "weeks"}</span>}
  </div>;
}

export function TeamPerformance({ data, today, recap }: { data: Snapshot; today?: TodayData; recap?: RecapRoster }) {
  const [mode, setMode] = useState<"weeks" | "days">("weeks");
  const [team, setTeam] = useState("all");
  const [opponent, setOpponent] = useState("all");
  const [selected, setSelected] = useState("");
  const results = useMemo(() => teamPerformance(data, today, recap), [data, today, recap]);
  const daily = mode === "days", history = team !== "all";
  const all = results[mode];
  const periods = [...new Set(all.map(keyFor))];
  const period = periods.includes(selected) ? selected : periods[0];
  const teamRows = all.filter(r => String(r.teamId) === team);
  const rows = history ? teamRows.filter(r => opponent === "all" || String(r.opponentId) === opponent)
    : all.filter(r => keyFor(r) === period).sort((a,b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity));
  const other = teamRows.filter(r => String(r.opponentId) !== opponent);
  const max = Math.max(1, ...rows.map(r => Math.abs(r.delta ?? 0)));
  const chooseTeam = (value: string) => { setTeam(value); setOpponent("all"); };
  const teamById = (id: number) => data.teams.find(t => t.id === id);
  const options = periods.map(key => ({ value: key, label: periodLabel(key) + (daily ? " · PT" : "") }));
  return <section className="team-performance" aria-label="Team performance">
    <div className="section-heading"><h2>Team performance</h2>
      <Tabs label="Team performance period" value={mode} onChange={value => { setMode(value); setSelected(""); }}
        options={[{ value: "weeks", label: "Weekly" }, { value: "days", label: "Daily" }]} />
    </div>
    <div className="performance-board">
      <div className="performance-controls">
        <TeamSelect teams={data.teams} label="Performance team" value={team} onChange={chooseTeam} />
        {history ? <TeamSelect teams={data.teams.filter(t => String(t.id) !== team)} label="Opponent" allLabel="All opponents" value={opponent} onChange={setOpponent} />
          : options.length > 0 && <Select label={daily ? "Game day" : "Performance week"} value={period} options={options} onChange={setSelected} />}
      </div>
      {history && <>
        <Summary label={opponent === "all" ? "All opponents" : "Head-to-head"} rows={rows} daily={daily} />
        {opponent !== "all" && <Summary label="Everyone else" rows={other} daily={daily} />}
      </>}
      {history && opponent !== "all" && new Set(rows.filter(r => r.final && !r.excluded && r.delta !== null).map(r => r.period)).size === 1 &&
        <p className="performance-caution">Only one matchup with comparable data. More meetings are needed to spot a pattern.</p>}
      {rows.length ? <>
        <div className="performance-grid performance-key">
          <span>{history ? daily ? "Day · PT" : "Week" : "Team"}</span><span>Opponent</span>
          <span title="Credited player games">GP</span><span className="performance-axis">Below <i>0</i> Above</span>
          <span>9-cat Δ</span><span>Δ / GP</span>
        </div>
        <div className="performance-list" key={mode + team + ":" + opponent} role="region" tabIndex={0} aria-label={history ? "Performance history" : "Team rankings"}>
          {rows.map(r => {
            const source = teamById(r.teamId), against = teamById(r.opponentId);
            const key = keyFor(r), name = source?.name ?? "Team " + r.teamId;
            const rival = against?.name ?? "Team " + r.opponentId;
            const value = r.delta;
            return <div key={key + "-" + r.teamId} className="performance-grid performance-line" data-direction={value === null || !value ? "" : value > 0 ? "up" : "down"}>
              {history ? <span>{periodLabel(key)}{!r.final && <small>In progress</small>}</span>
                : <button type="button" title={name} onClick={() => chooseTeam(String(r.teamId))} aria-label={name + " performance history"}>
                  {source && <TeamAvatar team={source} />}<span>{name}</span></button>}
              <button type="button" title={rival} aria-label={name + " against " + rival} onClick={() => { setTeam(String(r.teamId)); setOpponent(String(r.opponentId)); }}>
                {history && against && <TeamAvatar team={against} />}<span>{rival}</span></button>
              <span title={r.excluded ? r.excluded + " player games without a baseline" : undefined}>{r.games || "—"}{r.excluded ? "*" : ""}</span>
              <span className="performance-bar" aria-hidden="true">{value !== null &&
                <i style={{ width: Math.abs(value) * 50 / max + "%" }} />}</span>
              <b>{value === null ? "—" : signedZ(value)}</b><span>{rate(value === null ? null : value / r.games)}</span>
            </div>;
          })}
        </div>
      </> : <Empty>{history ? "No recorded games for this matchup." : daily ? "No finished games with dated lineups yet." : "No weekly results available."}</Empty>}
      {!history && rows.some(r => !r.final) && <p className="performance-note">{daily ? "In progress · Finished games only" : "Week in progress · Totals so far"}</p>}
      {daily && data.teamDaysIncomplete && <p className="performance-note">Daily history is still filling in. Comparisons use imported days only.</p>}
      {rows.some(r => r.excluded) && <p className="performance-note">* Only games with season averages count. Partial weeks are excluded from comparisons.</p>}
      {rows.some(r => r.delta === null) && <p className="performance-note">— Missing verified player totals or season averages</p>}
      {data.historySyncError && <p className="performance-note">{data.historySyncError} Showing saved records.</p>}
      <Disclosure title="How team performance works">
        <p>9-cat Δ adds up each scoring player’s difference from their current season average across all nine categories, using the same z-scores as Surprises. Zero means on average. Fewer turnovers help, and shooting volume matters.</p>
        <p>GP counts player games. Δ / GP divides the total by those games. The comparison above the history uses only completed periods with full data and weights each player game equally.</p>
        <p>Weekly totals use ESPN’s credited players. Daily results use finished games in dated active lineups. History fills in as lineups are imported and changes as season averages update.</p>
      </Disclosure>
    </div>
  </section>;
}
