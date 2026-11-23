"use client";
import { useTableGameRanges } from "./use-table-game-ranges";
import { formatMetric } from "@/lib/player-distribution";
import { StickyTable } from "../ui/sticky-table";
import { Fragment, useRef, useState } from "react";
import { matchesSearch } from "@/lib/table";
import { SortableHeader, TableToolbar } from "../ui/table-controls";
import { CATEGORIES, type Player, type Team } from "@/lib/schema";
import { PlayerAvatar, PowerBadge } from "./avatars";
import { ratingReason, stat, statusText, type Sort } from "./format";
import { sneakyScore } from "@/lib/sneaky-picks";
import { RosteredPercent, ROSTERED_TITLE } from "./rostered-percent";
import { PlayerStatus } from "./player-status";
import { PowerChange } from "./power-movers";
import { Button, Empty } from "../ui/primitives";
export function PlayerTable({
  players,
  teams,
  minimumGames,
  sort,
  onSort,
  onSelect,
  compact = false,
  ownership = false,
  trends = false,
  baselineAt,
  searchable = true,
  pinning,
  sneaky = false,
  rangeSeason,
}: {
  players: Player[];
  teams: Team[];
  minimumGames: number;
  sort: Sort;
  onSort: (key: string) => void;
  onSelect: (player: Player) => void;
  compact?: boolean;
  ownership?: boolean;
  trends?: boolean;
  baselineAt?: string | null;
  searchable?: boolean;
  sneaky?: boolean;
  rangeSeason?: number;
  pinning?: {
    players: Player[];
    onToggle: (id: Player["id"]) => void;
    onClear: () => void;
  };
}) {
  const [showRanges, setShowRanges] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const pinned = pinning?.players ?? [];
  const pinnedIds = new Set(pinned.map(player => player.id));
  const visible = players.filter(player => !pinnedIds.has(player.id) && (!searchable || matchesSearch(`${player.name} ${player.nbaTeam} ${player.position} ${statusText(player.status)}`, query)));
  const rows = [...pinned, ...visible];
  const gameRanges = useTableGameRanges(region, showRanges, rangeSeason, rows.map(p=>p.id).join(","));
  const categories: readonly (typeof CATEGORIES[number])[] = compact ? ["PTS", "REB", "AST"] : CATEGORIES;
  return (
    <>
    {searchable && <TableToolbar label="Search roster" query={query} onQuery={setQuery} />}
    {!!pinned.length && <div className="player-pins-toolbar">
      <span>{pinned.length} pinned <span className="muted">· Kept through filters</span></span>
      <Button variant="quiet" onClick={pinning?.onClear}>Clear pins</Button>
    </div>}
    {rangeSeason && <div className="player-range-toolbar">
      <label className="range-toggle" title="Middle 80% of completed games; at least 8 valid games. Observed variability, not a forecast or confidence interval for the average."><input type="checkbox" checked={showRanges} onChange={e=>setShowRanges(e.target.checked)} />Show stat ranges</label>
      {showRanges && <span>Typical game · middle 80%</span>}
    </div>}
    <div ref={region}
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Player statistics"
    >
      <StickyTable className={`data-table players-table ${compact ? "compact" : ""} ${pinning ? "pinnable" : ""}`}>
        <thead>
          <tr>
            <SortableHeader column="name" sort={sort} onSort={onSort} descending={false} className="identity-col">Player</SortableHeader>
            <SortableHeader column="status" sort={sort} onSort={onSort} descending={false}>Status</SortableHeader>
            <SortableHeader column="rank" sort={sort} onSort={onSort} descending={false}>Rank</SortableHeader>
            {["power", "percentRostered", ...(sneaky ? ["sneakyScore"] : []), ...(trends ? ["powerChange7d"] : []), ...categories].map(key => <SortableHeader key={key} column={key} sort={sort} onSort={onSort} descending={key !== "TO"} title={key === "percentRostered" ? ROSTERED_TITLE : key === "sneakyScore" ? "Power × (1 − rostered% / 100). A discovery score, not projected production." : undefined}>{key === "percentRostered" ? "% rostered" : key === "sneakyScore" ? "Sneaky score" : key === "power" ? "Power" : key === "powerChange7d" ? "7d change" : key}</SortableHeader>)}
            {ownership && <SortableHeader column="team" sort={sort} onSort={onSort} descending={false}>Team</SortableHeader>}
          </tr>
        </thead>
        <tbody>
          {rows.map((player, index) => (
            <Fragment key={player.id}>
            {!!pinned.length && index === pinned.length && <tr className="player-pins-divider">
              <th colSpan={5 + categories.length + Number(trends) + Number(ownership) + Number(sneaky)}>Search results</th>
            </tr>}
            <tr data-range-player={player.gamesPlayed >= 8 ? player.id : undefined} className={pinnedIds.has(player.id) ? "player-pinned" : undefined}>
              <td className="identity-col">
                <div className="player-row-identity">
                {pinning && <button type="button" className="player-pin"
                  aria-label={`${pinnedIds.has(player.id) ? "Unpin" : "Pin"} ${player.name}`}
                  title={`${pinnedIds.has(player.id) ? "Unpin" : "Pin"} ${player.name}`}
                  aria-pressed={pinnedIds.has(player.id)} onClick={() => pinning.onToggle(player.id)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M8 3h8M9 3v7l-3 3v3h12v-3l-3-3V3M12 16v6" />
                  </svg>
                </button>}
                <button className="identity" onClick={() => onSelect(player)}>
                  <PlayerAvatar player={player} />
                  <span>
                    <strong>{player.name}</strong>
                    <small>
                      {player.nbaTeam} / {player.position}
                      {player.slot === "BE"
                        ? " · Bench"
                        : player.slot === "IR"
                          ? " · IR"
                          : ""}
                    </small>
                  </span>
                </button>
                </div>
              </td>
              <td><PlayerStatus status={player.status} /></td>
              <td
                className="rank-cell"
                title={
                  player.rank === null
                    ? ratingReason(player, minimumGames)
                    : "Overall player rank"
                }
              >
                {player.rank === null ? "—" : `#${player.rank}`}
              </td>
              <td>
                <PowerBadge
                  value={player.power}
                  reason={ratingReason(player, minimumGames)}
                />
              </td>
              <td><RosteredPercent value={player.percentRostered} /></td>
              {sneaky && <td className="sneaky-score">{sneakyScore(player)?.toFixed(1) ?? "—"}</td>}
              {trends && <td><PowerChange player={player} baselineAt={baselineAt} /></td>}
              {categories.map((category) => (
                <td key={category}>{stat(player.stats[category], category)}
                  {showRanges && rangeSeason && (()=>{
                    const result = gameRanges[player.id], range = result?.ranges?.[category];
                    return <small className="player-stat-range" title={range ? `${range.games} completed games${result?.stale ? " · History may be out of date" : ""}` : result?.error ? "Game history unavailable. Toggle stat ranges to retry." : player.gamesPlayed < 8 || result ? "Needs 8 completed games with this stat" : "Loading game history"}>
                      {range ? `${formatMetric(category,range.low)}–${formatMetric(category,range.high)}${result?.stale ? "*" : ""}` : player.gamesPlayed < 8 ? "<8 games" : result?.error ? "Unavailable" : result ? "<8 games" : "…"}
                    </small>;
                  })()}
                </td>
              ))}
              {ownership && <td>
                <span className={player.teamId === null ? "available-label" : "muted"}>
                  {teams.find((t) => t.id === player.teamId)?.abbrev ??
                    (player.availability === "WAIVERS" ? "Waivers" : player.availability === "FREEAGENT" ? "FA" : "—")}
                </span>
              </td>}
            </tr>
            </Fragment>
          ))}
        </tbody>
      </StickyTable>
      {!visible.length && (
        <Empty>{pinned.length ? "No other matching players." : "No matching players."}</Empty>
      )}
    </div>
    </>
  );
}
