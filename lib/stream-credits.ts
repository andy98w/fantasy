import { hasPlayerNameSuffix, matchPlayerName } from "./player-name";

// Per-play counts. Shooting percentages use the underlying makes and attempts.
export type StreamStat = "PTS" | "REB" | "AST" | "STL" | "BLK" | "TO" | "3PM" | "FGM" | "FGA" | "FTM" | "FTA";
export type StatCredit = { playerId: number; changes: Partial<Record<StreamStat, number>> };
export function shotChanges(points: number, made: boolean): StatCredit["changes"] {
  if (points === 1) return made ? { PTS: 1, FTM: 1, FTA: 1 } : { FTA: 1 };
  return made ? { PTS: points, ...(points === 3 ? { "3PM": 1 } : {}), FGM: 1, FGA: 1 } : { FGA: 1 };
}

export function officialCredits(action: Record<string, unknown>, ids: Map<number, number>): StatCredit[] {
  const credits: StatCredit[] = [];
  function add(person: unknown, changes: StatCredit["changes"]) {
    const playerId = ids.get(Number(person));
    if (playerId && playerId > 0) credits.push({ playerId, changes });
  }
  const kind = String(action.actionType);
  if (["2pt", "3pt", "freethrow"].includes(kind) && ["Made", "Missed"].includes(String(action.shotResult))) {
    const made = action.shotResult === "Made";
    add(action.personId, shotChanges(kind === "3pt" ? 3 : kind === "2pt" ? 2 : 1, made));
    if (made && kind !== "freethrow") add(action.assistPersonId, { AST: 1 });
  } else {
    // NBA supplies steals and blocks as separate actions linked to the missed shot or turnover.
    const stats: Record<string, StreamStat> = { rebound: "REB", turnover: "TO", steal: "STL", block: "BLK" };
    if (Object.hasOwn(stats, kind)) add(action.personId, { [stats[kind]]: 1 });
  }
  return credits;
}

// ESPN describes the shooter's, assister's and defender's roles in the play text.
export function espnCreditReader(players: {id: number; name: string}[]) {
  const ids = new Map<string, number | undefined>();
  function resolve(name: string) {
    if (!ids.has(name)) ids.set(name, matchPlayerName(name, players)?.id);
    return ids.get(name);
  }
  return (play: { text: string; scoringPlay?: boolean; scoreValue?: number }) => {
    const credits: StatCredit[] = [];
    function add(name: string | undefined, changes: StatCredit["changes"]) {
      const playerId = name && resolve(name);
      if (playerId) credits.push({ playerId, changes });
    }
    const text = play.text, shot = text.match(/^(.+?) (makes|misses) (.+)/i);
    if (shot) {
      const made = shot[2].toLowerCase() === "makes";
      const points = /free throw/i.test(shot[3]) ? 1 : /three point|three-point|3-point/i.test(shot[3]) ? 3 : 2;
      add(shot[1], shotChanges(made && [1,2,3].includes(play.scoreValue ?? 0) ? play.scoreValue! : points, made));
      if (made) add(text.match(/\(([^()]+) assists?\)/i)?.[1], { AST: 1 });
    } else if (/ blocks /i.test(text)) {
      const block = text.match(/^(.+?) blocks (.+?)['’]s /i);
      add(block?.[1], { BLK: 1 }); add(block?.[2], { FGA: 1 });
    } else if (/rebound/i.test(text)) {
      add(text.match(/^(.+?) (?:offensive|defensive) rebound/i)?.[1], { REB: 1 });
    } else if (/turnover/i.test(text)) {
      // The turnover type follows the player's name ("bad pass turnover", etc.).
      const words = text.split(" (")[0].trim().split(/\s+/);
      words.pop(); // turnover
      while (words.length) {
        const prefix = words.join(" ");
        const playerId = resolve(prefix);
        if (playerId) credits.push({ playerId, changes: { TO: 1 } });
        if (playerId || hasPlayerNameSuffix(prefix)) break;
        words.pop();
      }
      add(text.match(/\(([^()]+) steals?\)/i)?.[1], { STL: 1 });
    }
    return credits;
  };
}
