"use client";
import { MatchupStream } from "./matchup-stream";
import { StickyTable } from "../ui/sticky-table";

import type { RecapRoster } from "@/lib/recap-roster";
import { useEffect, useState } from "react";
import { CATEGORIES, type Player, type Snapshot, type Team } from "@/lib/schema";
import { matchupPlayers, todayMatchupPlayers, matchupGameLabel, matchupPlayerGroups, matchupRowSlot, matchupPlayerPeriods } from "@/lib/matchup-players";
import { gameLabel, nbaDate, type PerformanceDay, type TodayData } from "@/lib/nba";
import { PlayerAvatar } from "./avatars";
import { RosteredPercent, ROSTERED_TITLE } from "./rostered-percent";
import { PlayerStatus } from "./player-status";
import { stat, statusText } from "./format";
import { TeamSelect } from "./team-select";
import { Select } from "../ui/select";
import { SortableHeader, useTableControls } from "../ui/table-controls";
import { SearchField } from "../ui/search-field";
import { Empty, Toolbar, Tabs } from "../ui/primitives";

export function MatchupPlayers({ matchup, teams, players, today, recapRoster, onPlayer, streamEnabled, todayRoster, archive = false }: {
  archive?: boolean;
  streamEnabled?: boolean; todayRoster?: RecapRoster;
  matchup: Snapshot["matchups"][number]; teams: Team[]; players: Player[]; today?: TodayData; recapRoster?: RecapRoster; onPlayer: (player: Player) => void;
}) {
  const [selection, setPeriod] = useState<string>();
  const date = nbaDate(new Date());
  const { stats, statsDate, statsLabel, scheduleDate, scheduleLabel } = matchupPlayerPeriods(today, date);
  const schedule = selection === scheduleDate;
  const daily = !archive && selection !== "week";
  const stream = streamEnabled && selection === "stream";
  const period = stream ? "stream" : daily ? (schedule ? scheduleDate : statsDate) : "week";
  const fetchTomorrow = schedule && scheduleDate !== date;
  const [upcoming, setUpcoming] = useState<PerformanceDay>();
  useEffect(() => {
    if (!fetchTomorrow) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const refresh = async () => {
      try {
        const response = await fetch("/api/schedule/tomorrow", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Schedule unavailable");
        const value: PerformanceDay = await response.json();
        if (value.status === "error" || value.date !== scheduleDate) throw new Error("Schedule unavailable");
        failures = 0;
        if (!controller.signal.aborted) setUpcoming(value);
      } catch {
        failures++;
        if (!controller.signal.aborted) setUpcoming(previous =>
          previous?.date === scheduleDate && previous.status !== "error" && previous.fetchedAt && Date.now() - Date.parse(previous.fetchedAt) < 86_400_000
            ? { ...previous, status: "stale" }
            : { date: scheduleDate, status: "error", fetchedAt: null, games: [] });
      } finally {
        // A cold API-NBA schedule needs two UTC feeds, fetched across the
        // shared request gap. Retry briefly without overlapping requests.
        if (!controller.signal.aborted) timer = setTimeout(() => void refresh(), failures > 0 && failures <= 3 ? 8_000 : 60_000);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [fetchTomorrow, scheduleDate]);
  const scheduleDay = scheduleDate === date ? today : upcoming;
  const slate = schedule ? (scheduleDay?.date === scheduleDate ? scheduleDay : undefined) : stats;
  const slateDate = schedule ? scheduleDate : statsDate;
  const recap = !schedule && statsDate < date;
  const dayLabel = schedule ? scheduleLabel : statsLabel;
  const displayDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${slateDate}T12:00:00Z`));
  const unavailable = !slate || slate.status === "error";
  const stale = slate?.status === "stale";
  const roster = slateDate === date ? todayRoster : recap ? recapRoster : undefined;
  const source = archive ? matchupPlayers(matchup, players).filter(row => (row.stats.GP ?? 0) > 0) : daily ? todayMatchupPlayers(matchup, players, slate, slateDate, roster, date) : matchupPlayers(matchup, players);
  const [team, setTeam] = useState("all");
  const [category, setCategory] = useState("all");
  const control = useTableControls(source.filter(row => team === "all" || String(row.teamId) === team), {
    initialSort: { key: "PTS", descending: true },
    search: row => `${row.name} ${daily ? schedule ? matchupRowSlot(row) === "ir" ? "IR now" : "" : matchupRowSlot(row, recap) : ""} ${row.game ? matchupGameLabel(row.game, stale) : ""} ${statusText(row.player?.status ?? "UNKNOWN")} ${teams.find(t => t.id === row.teamId)?.name ?? ""}`,
    value: (row, key) => key === "percentRostered" ? players.find(p => p.id === row.playerId)?.percentRostered : key === "name" ? row.name : key === "status" ? statusText(row.player?.status ?? "UNKNOWN") : key === "game" ? row.game ? matchupGameLabel(row.game, stale) : null : key === "team" ? teams.find(t => t.id === row.teamId)?.name : row.stats[key],
  });
  const rows = control.rows;
  const groups = schedule ? [{ key: "schedule", label: null, rows }] : matchupPlayerGroups(rows, daily, recap);
  const columns = schedule ? [] : [daily ? "MIN" : "GP", ...(category === "all" ? CATEGORIES : [category])];
  return <section className="matchup-players" aria-label="Matchup player statistics">
    <div className="section-heading"><h2>{archive ? "Scoring lineup" : "Players"}</h2><span>{stream ? "Today · NBA play-by-play · PT" : daily ? `${schedule ? `${scheduleLabel} · ${displayDate}` : recap ? displayDate : "Today"} · ${schedule ? "Schedule" : "NBA stats"} · PT` : `Week ${matchup.period} · Lineup totals`}</span></div>
    {archive && [matchup.home, matchup.away].map(side => !side.performanceComplete &&
      <p key={side.teamId} className="history-warning">{teams.find(t => t.id === side.teamId)?.name ?? "Team"} · {side.statCorrections?.length ? "Restored totals have no player breakdown." : side.performers.length ? "Some player totals could not be verified." : "Player totals unavailable."}</p>)}
    {!archive && <div className="matchup-period"><Tabs label="Player stats period" value={period} onChange={value => { setPeriod(value); if (control.sort?.key === "MIN" || control.sort?.key === "GP" || control.sort?.key === "game") control.onSort("PTS", true); }} options={[{ value: "week", label: "Week" }, { value: statsDate, label: statsLabel }, { value: scheduleDate, label: scheduleLabel }, ...(streamEnabled ? [{ value: "stream", label: "Stream" }] : [])]} /></div>}
    {stream ? <MatchupStream key={date} teams={teams} unavailable={!today || today.date !== date || today.status === "error"}
      rows={todayMatchupPlayers(matchup, players, today, date, todayRoster, date)} /> : <>
    {daily && !unavailable && (stale || slate?.boxscoreStatus === "partial" || slate?.boxscoreStatus === "error") && <p className="today-stale" role="status">{stale ? schedule ? "Showing saved schedule." : "Showing saved game stats." : "Some game stats are unavailable."}</p>}
    <Toolbar filters>
      <SearchField label="Search matchup players" value={control.query} onChange={control.setQuery} />
      <TeamSelect label="Filter matchup team" teams={teams} value={team} onChange={setTeam} allLabel="Both teams" />
      {!schedule && <Select label="Filter category" value={category} onChange={value => {
        setCategory(value);
        if (value !== "all") control.onSort(value, value !== "TO");
      }} options={[{ value: "all", label: "All categories" }, ...CATEGORIES.map(value => ({ value, label: value }))]} />}
    </Toolbar>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={daily ? `${dayLabel} player table` : "Weekly player table"}>
      <StickyTable className="data-table weekly-players-table">
        <thead><tr><SortableHeader column="name" sort={control.sort} onSort={control.onSort} descending={false} className="identity-col">Player</SortableHeader>{!archive && <><SortableHeader column="status" sort={control.sort} onSort={control.onSort} descending={false}>Current status</SortableHeader><SortableHeader column="percentRostered" sort={control.sort} onSort={control.onSort} title={ROSTERED_TITLE}>% rostered</SortableHeader></>}<SortableHeader column="team" sort={control.sort} onSort={control.onSort} descending={false}>Team</SortableHeader>{daily && <SortableHeader column="game" sort={control.sort} onSort={control.onSort} descending={false}>Game</SortableHeader>}{columns.map(key => <SortableHeader key={key} column={key} sort={control.sort} onSort={control.onSort} descending={key !== "TO"}>{key}</SortableHeader>)}</tr></thead>
        {groups.map(group => <tbody key={group.key}>
          {group.label && <tr className="matchup-lineup-divider"><th scope="rowgroup" colSpan={columns.length + 4 + Number(daily)} title={roster?.date === slateDate ? "Fantasy lineup for the displayed date." : "Based on current fantasy roster slots. Bench and IR NBA stats are shown for reference."}>{group.label}</th></tr>}
          {group.rows.map(row => <tr key={`${row.teamId}:${row.playerId}:${row.game?.id ?? "week"}`}>
          <td className="identity-col"><button className="identity" disabled={!row.player} onClick={() => row.player && onPlayer(row.player)}>
            <PlayerAvatar player={{ id: row.playerId, name: row.name }} /><span><strong>{row.name}</strong><small>{!archive && row.player ? `${row.player.nbaTeam} / ${row.player.position}` : ""}{daily && (schedule ? matchupRowSlot(row) === "ir" : ["bench", "ir"].includes(matchupRowSlot(row, recap))) && <span className="matchup-slot-label"> · {schedule ? "IR now" : matchupRowSlot(row, recap) === "bench" ? "Bench" : "IR"}</span>}</small></span>
          </button></td>
          {!archive && <><td><PlayerStatus status={row.player?.status} /></td>
          <td><RosteredPercent value={players.find(p => p.id === row.playerId)?.percentRostered} /></td></>}
          <td title={teams.find(t => t.id === row.teamId)?.name}>{teams.find(t => t.id === row.teamId)?.abbrev}</td>
          {daily && <td>{row.game && <span className={`matchup-game-state ${row.game.state === "live" && !stale ? "live" : ""}`} title="NBA game status"><span>{matchupGameLabel(row.game, stale)}</span>{schedule && <small>{row.game.away.abbrev} at {row.game.home.abbrev}</small>}{row.game.state === "live" && <small>{gameLabel(row.game)}</small>}</span>}</td>}
          {columns.map(key => <td key={key}>{stat(row.stats[key], key)}{(key === "FG%" || key === "FT%") && row.stats[key === "FG%" ? "FGA" : "FTA"] != null && <small className="weekly-shooting">{stat(row.stats[key === "FG%" ? "FGM" : "FTM"], "")}/{stat(row.stats[key === "FG%" ? "FGA" : "FTA"], "")}</small>}</td>)}
        </tr>)}</tbody>)}
      </StickyTable>
      {!rows.length && <Empty>{daily ? unavailable ? schedule ? slate?.status === "error" ? "Schedule unavailable. Retrying automatically." : `Loading ${scheduleLabel.toLowerCase()}’s schedule…` : "Game stats are unavailable. Retrying automatically." : source.length ? "No players match these filters." : `No players from these teams have a game ${schedule ? scheduleLabel.toLowerCase() : recap ? `on ${displayDate}` : "today"}.` : archive ? "No credited player games available." : "No players for this matchup."}</Empty>}
    </div></>}
  </section>;
}
