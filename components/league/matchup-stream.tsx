"use client";
import { useEffect, useState } from "react";
import { updateGameStream, type GameStream, type StreamSnapshot } from "@/lib/matchup-stream";
import { matchupRowSlot, type MatchupPlayer } from "@/lib/matchup-players";
import type { Team } from "@/lib/schema";
import type { StreamStat } from "@/lib/stream-credits";
import { Disclosure } from "../ui/disclosure";
import { Empty } from "../ui/primitives";

const statLabels: Record<StreamStat, string> = {
  PTS: "Points", REB: "Rebounds", AST: "Assists", STL: "Steals", BLK: "Blocks",
  "3PM": "Three-pointers made", TO: "Turnovers", FGM: "Field goals made",
  FGA: "Field goal attempts", FTM: "Free throws made", FTA: "Free throw attempts",
};
const statTypes = Object.keys(statLabels) as StreamStat[];
const filterStorageKey = "fantasy.matchupStream.statTypes";

export function MatchupStream({ rows, teams, unavailable }: { rows: MatchupPlayer[]; teams: Team[]; unavailable: boolean }) {
  const games = [...new Map(rows.flatMap(row => row.game ? [[row.game.id, row.game] as const] : [])).values()];
  const started = games.filter(game => ["live", "final", "suspended"].includes(game.state));
  const gameIds = started.map(game => game.id).sort().join(",");
  const [feeds, setFeeds] = useState<Record<string, GameStream>>({});
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!gameIds) return;
    const controller = new AbortController();
    const settled = new Set<string>(), pending = new Set<string>();
    const refresh = () => {
      if (document.hidden) return;
      for (const id of gameIds.split(",")) {
        if (settled.has(id) || pending.has(id)) continue;
        pending.add(id);
        void (async () => {
          try {
            const response = await fetch(`/api/games/${encodeURIComponent(id)}?view=stream`, {
              cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
            });
            if (!response.ok) throw new Error("Game feed unavailable");
            const snapshot: StreamSnapshot = await response.json();
            if (snapshot.gameId !== id || !Array.isArray(snapshot.totals)) throw new Error("Unexpected game feed");
            if (controller.signal.aborted) return;
            setFeeds(prev => ({...prev, [id]: updateGameStream(prev[id], snapshot)}));
            setErrors(prev => ({...prev, [id]: snapshot.stale}));
            if (snapshot.final && !snapshot.stale && snapshot.plays?.length) settled.add(id);
          } catch {
            if (!controller.signal.aborted) setErrors(prev => ({...prev, [id]: true}));
          } finally { pending.delete(id); }
        })();
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [gameIds]);

  const [selectedStats, setSelectedStats] = useState<StreamStat[]>([]);
  const [limit, setLimit] = useState(50);
  useEffect(() => {
    function restoreFilters() {
      try {
        const saved: unknown = JSON.parse(window.localStorage.getItem(filterStorageKey) ?? "[]");
        setSelectedStats(Array.isArray(saved) ? [...new Set(saved.filter((value): value is StreamStat =>
          typeof value === "string" && Object.hasOwn(statLabels, value)))] : []);
      } catch {
        // Storage can be disabled or contain an older, unreadable preference.
        setSelectedStats([]);
      }
    }
    restoreFilters();
    const onStorage = (event: StorageEvent) => {
      if (event.key === filterStorageKey || event.key === null) restoreFilters();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function changeFilters(next: StreamStat[]) {
    setSelectedStats(next);
    setLimit(50);
    try {
      if (next.length) window.localStorage.setItem(filterStorageKey, JSON.stringify(next));
      else window.localStorage.removeItem(filterStorageKey);
    } catch { /* The selection still applies while this stream is open. */ }
  }

  const roster = new Map(rows.map(row => [row.game?.id + ":" + row.playerId, row]));
  const items = started.flatMap(game => (feeds[game.id]?.events ?? []).flatMap(event => {
    const credits = event.credits.flatMap(credit => {
      const row = roster.get(game.id + ":" + credit.playerId);
      if (!row) return [];
      const changes = selectedStats.length ? selectedStats.flatMap(stat => {
        const change = credit.changes[stat];
        return change === undefined ? [] : [[stat, change] as const];
      }) : Object.entries(credit.changes);
      return changes.length ? [{row, changes}] : [];
    });
    return credits.length ? [{game, event, credits}] : [];
  })).sort((a,b) => b.event.time - a.event.time || b.game.startsAt.localeCompare(a.game.startsAt) || b.event.sequence - a.event.sequence);
  const delayed = started.filter(game => errors[game.id]);
  const grouped = started.filter(game => feeds[game.id]?.snapshot.plays === null);
  const loading = started.some(game => !feeds[game.id] && !errors[game.id]);
  let emptyMessage = "Waiting for a reported stat change from a matchup player.";
  if (selectedStats.length) emptyMessage = "No matchup plays match the selected stat types yet.";
  if (loading) emptyMessage = "Loading matchup plays…";
  if (!started.length) {
    emptyMessage = "No matchup players have a game in progress or completed today.";
    if (games.some(game => game.state === "scheduled")) emptyMessage = "The stream starts when a matchup player’s game tips off.";
    if (unavailable) emptyMessage = "Today’s game feed is unavailable. Retrying automatically.";
  }
  const labels = (list: typeof games) => list.map(game => game.away.abbrev + "–" + game.home.abbrev).join(", ");
  return <section aria-label="Matchup stat stream" className="matchup-stream">
    <Disclosure className="stream-filter" title={selectedStats.length ? `Stat types · ${selectedStats.join(", ")}` : "All stat types"}>
      <div role="group" aria-label="Filter stream by stat type" className="stream-stat-options">
        <label><input type="checkbox" checked={!selectedStats.length} onChange={() => changeFilters([])} />All stat types</label>
        {statTypes.map(stat => <label key={stat}><input type="checkbox" checked={selectedStats.includes(stat)} onChange={event => {
          const checked = event.currentTarget.checked;
          changeFilters(checked ? [...selectedStats, stat] : selectedStats.filter(value => value !== stat));
        }} />{statLabels[stat]}</label>)}
      </div>
    </Disclosure>
    {delayed.length > 0 && <p role="status" className="today-stale">Updates delayed for {labels(delayed)}. Retrying automatically.</p>}
    {grouped.length > 0 && <p className="today-stale">Box score changes for {labels(grouped)} appear together when a new total arrives.</p>}
    {!items.length ? <Empty>{emptyMessage}</Empty> :
      <ol>{items.slice(0,limit).map(({game, event, credits}) => <li key={game.id + ":" + event.id}>
        <div className="stream-clock"><strong>{event.clock}</strong><small>{game.away.abbrev} at {game.home.abbrev}</small></div>
        <div>{credits.map(({row, changes}) => <div className="stream-credit" key={row.playerId}>
          <strong>{row.name}</strong><small>{teams.find(t => t.id === row.teamId)?.abbrev}{matchupRowSlot(row) !== "active" && " · " + matchupRowSlot(row)}</small>
          {changes.map(([stat, amount]) => <b key={stat}>{amount > 0 ? "+" : ""}{amount} {stat}</b>)}
        </div>)}<small>{event.text}</small></div>
      </li>)}</ol>}
    {items.length > limit && <button type="button" className="button quiet" onClick={() => setLimit(value => value + 50)}>Show earlier plays</button>}
  </section>;
}
