"use client";
import { StickyTable } from "../ui/sticky-table";
import { SortableHeader, TableToolbar, TableEmpty, useTableControls } from "../ui/table-controls";
import { TeamSelect } from "./team-select";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "@/lib/schema";
import { chooseBattle, rankEntries, tradeEntries, type BattleRating, type BattleVote, type TradeEntry, type VoteResult } from "@/lib/trade-battles";
import { AnimatedRows, MotionNumber, useReducedMotion } from "../ui/motion";
import { Button, Empty, Panel } from "../ui/primitives";
import { TeamAvatar } from "./avatars";
import { PlayerStatus } from "./player-status";
import { PlayerPreview } from "./player-preview";

const date = (value: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" }).format(new Date(value));
function TradePlayers({ ids, data }: { ids: number[]; data: Snapshot }) {
  return <ul className="battle-players">{ids.map(id => {
    const player = data.players.find(p => p.id === id);
    return <li key={id}>{player ? <PlayerPreview player={player} /> : <span>Player #{id}</span>}<PlayerStatus status={player?.status} /></li>;
  })}</ul>;
}
export function TradeSide({ entry, data, children, className = "" }: { entry: TradeEntry; data: Snapshot; children?: React.ReactNode; className?: string }) {
  const team = data.teams.find(t => t.id === entry.teamId);
  const opponents = tradeEntries(data.trades.filter(t => t.id === entry.tradeId)).filter(e => e.teamId !== entry.teamId)
    .map(e => data.teams.find(t => t.id === e.teamId)?.name ?? `Team ${e.teamId}`);
  return <article className={`trade-side ${className}`}>
    <header>{team && <TeamAvatar team={team} large />}<div><h3>{team?.name ?? `Team ${entry.teamId}`}</h3><p>with {opponents.join(", ")}</p></div><time dateTime={entry.completedAt}>{date(entry.completedAt)}</time></header>
    <div className="trade-side-assets"><section><h4>Received</h4><TradePlayers ids={entry.received} data={data} /></section><section><h4>Gave up</h4><TradePlayers ids={entry.sent} data={data} /></section></div>
    {children}
  </article>;
}
export function TradeBattles({ data, active }: { data: Snapshot; active: boolean }) {
  const entries = useMemo(() => tradeEntries(data.trades), [data.trades]);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [ratings, setRatings] = useState<BattleRating[]>([]);
  const [ready, setReady] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rankError, setRankError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [verdict, setVerdict] = useState<{ winnerId: string; delta: number } | null>(null);
  const reduced = useReducedMotion();
  const advance = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (advance.current) clearTimeout(advance.current); }; }, []);
  const pending = useRef<BattleVote | null>(null);
  const submitting = useRef(false);
  const currentRatings = useRef<BattleRating[]>([]);
  const ratingRevision = useRef(0);
  const recentPairs = useRef<[string, string][]>([]);
  useEffect(() => {
    if (!ready) return;
    setPair(old => old && old.every(id => entries.some(e => e.id === id)) ? old : chooseBattle(entries, { ratings: currentRatings.current }));
  }, [entries, ready]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let running = false;
    const load = async () => {
      if (running || submitting.current) return;
      running = true;
      const revision = ratingRevision.current;
      try {
        const response = await fetch("/api/trade-battles", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error);
        if (!controller.signal.aborted && revision === ratingRevision.current) {
          currentRatings.current = value.ratings;
          setRatings(value.ratings); setReady(true); setRankError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setRankError("Rankings unavailable. Try again.");
          setPair(old => old ?? chooseBattle(entries, { ratings: currentRatings.current }));
        }
      } finally { running = false; }
    };
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [active, refresh, entries]);
  const advancePair = (previous: [string, string] | null) => {
    if (previous) recentPairs.current = [...recentPairs.current, previous].slice(-3);
    setPair(chooseBattle(entries, { ratings: currentRatings.current, previous: previous ?? undefined, recent: recentPairs.current }));
  };
  const next = () => {
    if (submitting.current) return;
    pending.current = null; setError(""); setFeedback("");
    advancePair(pair);
  };
  const vote = async (winnerId: string) => {
    if (!pair || submitting.current) return;
    submitting.current = true; setBusy(true); setError(""); setFeedback("");
    ratingRevision.current += 1;
    const old = pending.current;
    const body: BattleVote = old && old.leftId === pair[0] && old.rightId === pair[1] && old.winnerId === winnerId ? old : {
      requestId: crypto.randomUUID(), mode: "best", leftId: pair[0], rightId: pair[1], winnerId,
    };
    pending.current = body;
    try {
      const response = await fetch("/api/trade-battles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error ?? "Vote could not be saved.");
      if (!mounted.current) return;
      const result = value.result as VoteResult;
      // Apply the saved result before selecting again, including reduced-motion
      // mode. A GET begun before this vote must not overwrite it afterward.
      ratingRevision.current += 1;
      const updated = new Map(currentRatings.current.map(row => [row.entryId, row]));
      for (const id of pair) {
        const row = updated.get(id) ?? { entryId: id, rating: 1000, votes: 0, wins: 0 };
        const won = id === result.winnerId;
        updated.set(id, { ...row, rating: won ? result.winnerRating : result.loserRating, votes: row.votes + 1, wins: row.wins + Number(won) });
      }
      currentRatings.current = [...updated.values()];
      setRatings(currentRatings.current);
      setFeedback(`Vote saved · +${Math.round(result.delta)} MMR`);
      pending.current = null;
      if (reduced) { advancePair(pair); setRefresh(n => n + 1); }
      else {
        setVerdict({ winnerId, delta: Math.round(result.delta) });
        advance.current = setTimeout(() => {
          setVerdict(null); advancePair(pair);
          submitting.current = false; setBusy(false); advance.current = null;
          setRefresh(n => n + 1);
        }, 950);
      }
    } catch (err) { if (mounted.current) setError(err instanceof Error && err.name !== "TimeoutError" && err.name !== "TypeError" ? err.message : "Could not confirm your vote. Pick again to retry."); }
    finally { if (mounted.current && !advance.current) { submitting.current = false; setBusy(false); } }
  };
  const [rankTeam, setRankTeam] = useState("all");
  const control = useTableControls(rankEntries(entries, ratings).filter(row => rankTeam === "all" || String(row.entry.teamId) === rankTeam), {
    search: row => `${data.teams.find(t => t.id === row.entry.teamId)?.name ?? ""} ${date(row.entry.completedAt)} ${[...row.entry.received, ...row.entry.sent].map(id => data.players.find(p => p.id === id)?.name ?? "").join(" ")}`,
    value: (row, key) => key === "deal" ? data.teams.find(t => t.id === row.entry.teamId)?.name : key === "rating" ? row.rank !== null ? row.rating : null : key === "rank" ? row.rank : row.votes,
  });
  const contenders = pair?.map(id => entries.find(e => e.id === id));
  return <div className="trade-battles">
    {data.tradeSyncError && <p className="battle-error" role="status">{data.tradeSyncError} Showing the last import.</p>}
    {!contenders || contenders.some(e => !e) ? <Empty>{new Set(entries.map(entry => entry.tradeId)).size >= 2 && !ready && !rankError ? "Loading battles…" : "Two completed trades are needed for battles."}</Empty> : <>
      <div className="battle-heading"><h2>Which team made the better deal?</h2><Button variant="quiet" disabled={busy} onClick={next}>Skip</Button></div>
      <div className="battle-arena" aria-busy={busy}>
        {contenders.map((entry, i) => <TradeSide key={`${entry!.id}:${i}`} entry={entry!} data={data} className={verdict ? verdict.winnerId === entry!.id ? "battle-picked" : "battle-passed" : ""}>
          {verdict?.winnerId === entry!.id && <span className="battle-mmr-gain" aria-hidden="true">+{verdict.delta} MMR</span>}
          <Button variant="accent" disabled={busy} onClick={() => void vote(entry!.id)} aria-label={`Vote for ${data.teams.find(t => t.id === entry!.teamId)?.name ?? "team"}'s better deal`}>
            Better deal
          </Button>
        </TradeSide>)}
        <span className="battle-versus" aria-hidden="true">VS</span>
      </div>
      <div className="battle-feedback" aria-live="polite">{error || feedback}</div>
    </>}
    <Panel title="Trade rankings">
      <TableToolbar label="Search trades" query={control.query} onQuery={control.setQuery}>
        <TeamSelect label="Filter trade rankings team" teams={data.teams} value={rankTeam} onChange={setRankTeam} allLabel="All teams" />
      </TableToolbar>
      {rankError ? <div className="battle-error" role="status">{rankError} <Button variant="quiet" onClick={() => setRefresh(n => n + 1)}>Retry</Button></div> : !ready ? <Empty>Loading rankings…</Empty> : !entries.length ? <Empty>No completed trades yet.</Empty> : <div className="battle-ranking-scroll"><StickyTable className="battle-rankings">
        <thead><tr>{[["rank", "Rank"], ["deal", "Deal"], ["rating", "MMR"], ["votes", "Votes"]].map(([key, label]) => <SortableHeader key={key} column={key} sort={control.sort} onSort={control.onSort} descending={!["rank", "deal"].includes(key)} title={key === "rating" ? "Votes plus weekly post-trade performance adjustments" : undefined}>{label}</SortableHeader>)}</tr></thead>
        <AnimatedRows revision={JSON.stringify(ratings)}>{control.rows.map(row => {
          const team = data.teams.find(t => t.id === row.entry.teamId);
          return <tr key={row.entry.id} data-motion-key={row.entry.id}><td>{row.rank === null ? "—" : `#${row.rank}`}</td><td><details><summary>{team && <TeamAvatar team={team} />}<span>{team?.name ?? `Team ${row.entry.teamId}`}<small>{date(row.entry.completedAt)}</small></span></summary><div className="ranked-deal"><TradeSide entry={row.entry} data={data} /></div></details></td><td><MotionNumber>{row.rank !== null ? Math.round(row.rating).toLocaleString("en-US") : "—"}</MotionNumber></td><td><MotionNumber>{row.votes}</MotionNumber></td></tr>;
        })}{!control.rows.length && <TableEmpty columns={4} />}</AnimatedRows>
      </StickyTable></div>}
    </Panel>
  </div>;
}
