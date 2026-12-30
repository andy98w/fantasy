"use client";
import { useState } from "react";
import type { Player, Snapshot } from "@/lib/schema";
import { Tabs } from "../ui/primitives";
import { LeagueAwards } from "./weekly-highlights";
import { TransactionLedger } from "./transaction-ledger";
import { Standings } from "./team-views";
import { MatchupArchive } from "./matchup-archive";

export function Records({ data, onPlayer, onTeam = () => {} }: { data: Snapshot; onPlayer?: (player: Player) => void; onTeam?: (id: number) => void }) {
  const [tab, setTab] = useState<"matchups" | "week" | "standings" | "ledger">("matchups");
  return <div className="records-room">
    <div className="rivalry-toolbar"><Tabs label="Record book" value={tab} onChange={setTab} options={[{value:"matchups",label:"Matchups"},{value:"standings",label:"Standings"},{value:"week",label:"This week"},{value:"ledger",label:"Ledger"}]} /><span className="records-period">{tab === "week" ? `Week ${data.league.matchupPeriod}${data.matchups.some(m => m.result === "UNDECIDED") ? " · In progress" : " · Final"}` : `${data.league.season - 1}–${String(data.league.season).slice(2)}`}</span></div>
    {data.historySyncError && tab !== "ledger" && <p className="history-warning" role="status">{data.historySyncError} Showing saved records.</p>}
    {tab === "matchups" ? <MatchupArchive data={data} onPlayer={onPlayer} /> : tab === "ledger" ? <TransactionLedger data={data} /> : tab === "standings" ? <Standings title="Standings" teams={data.teams} onTeam={onTeam} /> : <LeagueAwards matchups={data.matchups} teams={data.teams} onTeam={onTeam} />}
  </div>;
}
