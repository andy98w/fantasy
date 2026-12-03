"use client";
import { StickyTable } from "../ui/sticky-table";

import type { RecapRoster } from "@/lib/recap-roster";
import { useEffect, useState } from "react";
import { CATEGORIES, type Player, type Snapshot, type Team } from "@/lib/schema";
import { matchupPlayers, todayMatchupPlayers, matchupGameLabel, matchupPlayerGroups, matchupRowSlot, matchupPlayerDay } from "@/lib/matchup-players";
import { gameLabel, nbaDate, nextDate, type PerformanceDay, type TodayData } from "@/lib/nba";
import { PlayerAvatar } from "./avatars";
import { RosteredPercent, ROSTERED_TITLE } from "./rostered-percent";
import { PlayerStatus } from "./player-status";
import { stat, statusText } from "./format";
import { TeamSelect } from "./team-select";
import { Select } from "../ui/select";
import { SortableHeader, useTableControls } from "../ui/table-controls";
import { SearchField } from "../ui/search-field";
import { Empty, Toolbar, Tabs } from "../ui/primitives";

export function MatchupPlayers({ matchup, teams, players, today, recapRoster, onPlayer }: {
  matchup: Snapshot["matchups"][number]; teams: Team[]; players: Player[]; today?: TodayData; recapRoster?: RecapRoster; onPlayer: (player: Player) => void;
}) {
  const [period, setPeriod] = useState<"week" | "today" | "tomorrow">("today");
  const date = nbaDate(new Date());
  const tomorrow = period === "tomorrow";
  const daily = period !== "week";
  const [upcoming, setUpcoming] = useState<PerformanceDay>();
  useEffect(() => {
    if (!tomorrow) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const refresh = async () => {
      try {
        const response = await fetch("/api/schedule/tomorrow", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Schedule unavailable");
        const value: PerformanceDay = await response.json();
        if (value.status === "error" || value.date !== nextDate(date)) throw new Error("Schedule unavailable");
        failures = 0;
        if (!controller.signal.aborted) setUpcoming(value);
      } catch {
        failures++;
        if (!controller.signal.aborted) setUpcoming(previous =>
          previous?.date === nextDate(date) && previous.status !== "error" && previous.fetchedAt && Date.now() - Date.parse(previous.fetchedAt) < 86_400_000
            ? { ...previous, status: "stale" }
            : { date: nextDate(date), status: "error", fetchedAt: null, games: [] });
      } finally {
        // A cold API-NBA schedule needs two UTC feeds, fetched across the
        // shared request gap. Retry briefly without overlapping requests.
        if (!controller.signal.aborted) timer = setTimeout(() => void refresh(), failures > 0 && failures <= 3 ? 8_000 : 60_000);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [tomorrow, date]);
  const slate = tomorrow ? upcoming?.date === nextDate(date) ? upcoming : undefined : matchupPlayerDay(today, date);
  const slateDate = slate?.date ?? (tomorrow ? nextDate(date) : date);
  const recap = !tomorrow && slateDate !== date;
  const yesterday = new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const dayLabel = tomorrow ? "Tomorrow" : recap ? slateDate === yesterday ? "Yesterday" : "Last game day" : "Today";
  const displayDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${slateDate}T12:00:00Z`));
  const unavailable = !slate || slate.status === "error";
  const stale = slate?.status === "stale";
  const source = daily ? todayMatchupPlayers(matchup, players, slate, slateDate, recap ? recapRoster : undefined) : matchupPlayers(matchup, players);
  const [team, setTeam] = useState("all");
  const [category, setCategory] = useState("all");
  const control = useTableControls(source.filter(row => team === "all" || String(row.teamId) === team), {
    initialSort: { key: "PTS", descending: true },
    search: row => `${row.name} ${daily ? tomorrow ? matchupRowSlot(row) === "ir" ? "IR now" : "" : matchupRowSlot(row, recap) : ""} ${row.game ? matchupGameLabel(row.game, stale) : ""} ${statusText(row.player?.status ?? "UNKNOWN")} ${teams.find(t => t.id === row.teamId)?.name ?? ""}`,
    value: (row, key) => key === "percentRostered" ? players.find(p => p.id === row.playerId)?.percentRostered : key === "name" ? row.name : key === "status" ? statusText(row.player?.status ?? "UNKNOWN") : key === "game" ? row.game ? matchupGameLabel(row.game, stale) : null : key === "team" ? teams.find(t => t.id === row.teamId)?.name : row.stats[key],
  });
  const rows = control.rows;
  const groups = tomorrow ? [{ key: "schedule", label: null, rows }] : matchupPlayerGroups(rows, daily, recap);
  const columns = tomorrow ? [] : [daily ? "MIN" : "GP", ...(category === "all" ? CATEGORIES : [category])];
  return <section className="matchup-players" aria-label="Matchup player statistics">
    <div className="section-heading"><h2>Players</h2><span>{daily ? `${tomorrow ? `Tomorrow · ${displayDate}` : recap ? displayDate : "Today"} · ${tomorrow ? "Schedule" : "NBA stats"} · PT` : `Week ${matchup.period} · Lineup totals`}</span></div>
    <div className="matchup-period"><Tabs label="Player stats period" value={period} onChange={value => { setPeriod(value); if (control.sort?.key === "MIN" || control.sort?.key === "GP" || control.sort?.key === "game") control.onSort("PTS", true); }} options={[{ value: "week", label: "Week" }, { value: "today", label: tomorrow ? "Today" : dayLabel }, { value: "tomorrow", label: "Tomorrow" }]} /></div>
    {daily && !unavailable && (stale || slate?.boxscoreStatus === "partial" || slate?.boxscoreStatus === "error") && <p className="today-stale" role="status">{stale ? tomorrow ? "Showing saved schedule." : "Showing saved game stats." : "Some game stats are unavailable."}</p>}
    <Toolbar filters>
      <SearchField label="Search matchup players" value={control.query} onChange={control.setQuery} />
      <TeamSelect label="Filter matchup team" teams={teams} value={team} onChange={setTeam} allLabel="Both teams" />
      {!tomorrow && <Select label="Filter category" value={category} onChange={value => {
        setCategory(value);
        if (value !== "all") control.onSort(value, value !== "TO");
      }} options={[{ value: "all", label: "All categories" }, ...CATEGORIES.map(value => ({ value, label: value }))]} />}
    </Toolbar>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={daily ? `${dayLabel} player table` : "Weekly player table"}>
      <StickyTable className="data-table weekly-players-table">
        <thead><tr><SortableHeader column="name" sort={control.sort} onSort={control.onSort} descending={false} className="identity-col">Player</SortableHeader><SortableHeader column="status" sort={control.sort} onSort={control.onSort} descending={false}>Current status</SortableHeader><SortableHeader column="percentRostered" sort={control.sort} onSort={control.onSort} title={ROSTERED_TITLE}>% rostered</SortableHeader><SortableHeader column="team" sort={control.sort} onSort={control.onSort} descending={false}>Team</SortableHeader>{daily && <SortableHeader column="game" sort={control.sort} onSort={control.onSort} descending={false}>Game</SortableHeader>}{columns.map(key => <SortableHeader key={key} column={key} sort={control.sort} onSort={control.onSort} descending={key !== "TO"}>{key}</SortableHeader>)}</tr></thead>
        {groups.map(group => <tbody key={group.key}>
          {group.label && <tr className="matchup-lineup-divider"><th scope="rowgroup" colSpan={columns.length + 4 + Number(daily)} title={recap ? "Saved fantasy lineup for the displayed date." : "Based on current fantasy roster slots. Bench and IR NBA stats are shown for reference."}>{group.label}</th></tr>}
          {group.rows.map(row => <tr key={`${row.teamId}:${row.playerId}:${row.game?.id ?? "week"}`}>
          <td className="identity-col"><button className="identity" disabled={!row.player} onClick={() => row.player && onPlayer(row.player)}>
            <PlayerAvatar player={{ id: row.playerId, name: row.name }} /><span><strong>{row.name}</strong><small>{row.player ? `${row.player.nbaTeam} / ${row.player.position}` : ""}{daily && (tomorrow ? matchupRowSlot(row) === "ir" : ["bench", "ir"].includes(matchupRowSlot(row, recap))) && <span className="matchup-slot-label"> · {tomorrow ? "IR now" : matchupRowSlot(row, recap) === "bench" ? "Bench" : "IR"}</span>}</small></span>
          </button></td>
          <td><PlayerStatus status={row.player?.status} /></td>
          <td><RosteredPercent value={players.find(p => p.id === row.playerId)?.percentRostered} /></td>
          <td title={teams.find(t => t.id === row.teamId)?.name}>{teams.find(t => t.id === row.teamId)?.abbrev}</td>
          {daily && <td>{row.game && <span className={`matchup-game-state ${row.game.state === "live" && !stale ? "live" : ""}`} title="NBA game status"><span>{matchupGameLabel(row.game, stale)}</span>{tomorrow && <small>{row.game.away.abbrev} at {row.game.home.abbrev}</small>}{row.game.state === "live" && <small>{gameLabel(row.game)}</small>}</span>}</td>}
          {columns.map(key => <td key={key}>{stat(row.stats[key], key)}{(key === "FG%" || key === "FT%") && row.stats[key === "FG%" ? "FGA" : "FTA"] != null && <small className="weekly-shooting">{stat(row.stats[key === "FG%" ? "FGM" : "FTM"], "")}/{stat(row.stats[key === "FG%" ? "FGA" : "FTA"], "")}</small>}</td>)}
        </tr>)}</tbody>)}
      </StickyTable>
      {!rows.length && <Empty>{daily ? unavailable ? tomorrow ? upcoming ? "Schedule unavailable. Retrying automatically." : "Loading tomorrow’s schedule…" : "Game stats are unavailable. Retrying automatically." : source.length ? "No players match these filters." : `No players from these teams have a game ${tomorrow ? "tomorrow" : recap ? `on ${displayDate}` : "today"}.` : "No players for this matchup."}</Empty>}
    </div>
  </section>;
}
