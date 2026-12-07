"use client";
import { useEffect, useState } from "react";
import type { RecapRoster } from "@/lib/recap-roster";
import { matchupSchema, type Matchup, type Snapshot, type Team, type Player } from "@/lib/schema";
import type { TodayData } from "@/lib/nba";
import { TeamAvatar } from "./avatars";
import { CategoryComparison } from "./category-comparison";
import { Button, Empty } from "../ui/primitives";
import { PixelIcon } from "../ui/pixel-icon";
import { MatchupClash } from "./matchup-clash";
import { MatchupPlayers } from "./matchup-players";
import { MotionNumber } from "../ui/motion";
export function MatchupBoard({
  matchup: initial, currentPeriod, streamRoster, league, scoresFetchedAt,
  teams,
  onDetails,
  players,
  today,
  recapRoster,
  onPlayer,
}: {
  league: Pick<Snapshot["league"], "id" | "season">; scoresFetchedAt?: string;
  currentPeriod?: number; streamRoster?: RecapRoster;
  matchup?: Snapshot["matchups"][number];
  teams: Team[];
  onDetails?: () => void;
  players: Player[];
  today?: TodayData;
  recapRoster?: RecapRoster;
  onPlayer: (player: Player) => void;
}) {
  const [latest, setLatest] = useState<{ fetchedAt: string; matchup: Matchup }>();
  const [delayed, setDelayed] = useState(false);
  const id = initial?.id, period = initial?.period;
  const homeId = initial?.home.teamId, awayId = initial?.away.teamId;
  const newer = latest && scoresFetchedAt && Date.parse(latest.fetchedAt) > Date.parse(scoresFetchedAt);
  const matchup = newer ? latest.matchup : initial;
  const updatedAt = newer ? latest.fetchedAt : scoresFetchedAt;
  const polling = Boolean(scoresFetchedAt && period === currentPeriod && matchup?.result === "UNDECIDED");
  useEffect(() => {
    if (!polling || id === undefined) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(`/api/matchups/${id}`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok) throw new Error("Matchup unavailable");
        const value = await response.json();
        const next = matchupSchema.parse(value.matchup);
        const timestamp = Date.parse(value.fetchedAt);
        if (!Number.isFinite(timestamp) || value.leagueId !== league.id || value.season !== league.season ||
            next.id !== id || next.period !== period || next.home.teamId !== homeId || next.away.teamId !== awayId)
          throw new Error("Unexpected matchup");
        if (!controller.signal.aborted) {
          setLatest(previous => previous && Date.parse(previous.fetchedAt) >= timestamp ? previous : { fetchedAt: value.fetchedAt, matchup: next });
          setDelayed(false);
        }
      } catch {
        if (!controller.signal.aborted) setDelayed(true);
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [polling, id, period, homeId, awayId, league.id, league.season]);
  const home = teams.find((t) => t.id === matchup?.home.teamId),
    away = teams.find((t) => t.id === matchup?.away.teamId);
  if (!matchup || !home || !away)
    return (
      <section className="panel">
        <Empty>No matchup this week.</Empty>
      </section>
    );
  return (
    <section className="scoreboard">
      <div className="scoreboard-heading">
        <h2>Week {matchup.period}</h2>
        {updatedAt && <span>{polling && delayed ? "Reconnecting · " : ""}Scores updated <time dateTime={updatedAt}>{new Date(updatedAt).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", second: "2-digit" })} PT</time></span>}
        {onDetails && (
          <Button variant="quiet" onClick={onDetails}>
            All matchups →
          </Button>
        )}
      </div>
      <div className="scoreboard-matchup">
        <MatchupClash home={matchup.home.wins} away={matchup.away.wins} finished={matchup.result !== "UNDECIDED"} />
        <div className="contender home">
          <TeamAvatar team={home} large />
          <div>
            <span className="team-code">{home.abbrev}</span>
            <h3>{home.name}</h3>
            <small>
              {home.wins}–{home.losses}–{home.ties}
            </small>
          </div>
        </div>
        <div className="matchup-score">
          <div className="score-digits">
            <strong className="home-score"><MotionNumber>{matchup.home.wins ?? "—"}</MotionNumber></strong>
            <span>:</span>
            <strong className="away-score"><MotionNumber>{matchup.away.wins ?? "—"}</MotionNumber></strong>
          </div>
          <span className="score-label">
            {matchup.result !== "UNDECIDED" ? "Final" : matchup.home.ties ? `${matchup.home.ties} tied` : "Categories won"}
          </span>
          <PixelIcon name="ball" size={20} />
        </div>
        <div className="contender away">
          <TeamAvatar team={away} large />
          <div>
            <span className="team-code">{away.abbrev}</span>
            <h3>{away.name}</h3>
            <small>
              {away.wins}–{away.losses}–{away.ties}
            </small>
          </div>
        </div>
      </div>
      <CategoryComparison home={matchup.home} away={matchup.away} homeName={home.name} awayName={away.name} finished={matchup.result !== "UNDECIDED"} />
      <MatchupPlayers key={matchup.id} streamEnabled={matchup.period === currentPeriod} streamRoster={streamRoster} matchup={matchup} teams={[home, away]} players={players} today={today} recapRoster={recapRoster} onPlayer={onPlayer} />
    </section>
  );
}
