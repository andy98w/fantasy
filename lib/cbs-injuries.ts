import { matchPlayerName } from "./player-name";
import type { PlayerIdentity } from "./api-nba";
import { parse } from "node-html-parser";
import { nbaAbbrev, nbaDate } from "./nba";
import type { InjuryReport, PlayerInjury } from "./player-injury";

const base = "https://www.cbssports.com";
const indexUrl = base + "/nba/injuries/";
const day = 86_400_000;
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
type Listing = Omit<InjuryReport, "playerId"> & { profile: string };
type Entry = { name: string; team: string; listing: Listing };

function isoDay(year: number, month: string, date: string) {
  const value = new Date(Date.UTC(year, months.indexOf(month), Number(date), 12));
  return value.getUTCMonth() === months.indexOf(month) && value.getUTCDate() === Number(date)
    ? value.toISOString().slice(0, 10) : null;
}

export function parseCbsInjuries(html: string, now: number) {
  const root = parse(html);
  const title = root.querySelector("title")?.text ?? "";
  const season = /NBA Injury Report and Status (20\d\d)-(\d\d)/.exec(title);
  if (!season || (Number(season[1]) + 1) % 100 !== Number(season[2])) throw Error("Unknown CBS injury season");
  const entries: Entry[] = [];
  const today = nbaDate(new Date(now));
  for (const section of root.querySelectorAll(".TableBaseWrapper")) {
    const teamLink = section.querySelector(".TeamName a")?.getAttribute("href") ?? "";
    const team = /^\/nba\/teams\/([A-Z]+)\//.exec(teamLink)?.[1];
    const headers = section.querySelectorAll("th").map(th => th.text.trim());
    if (!team || headers.join("|") !== "Player|Position|Updated|Injury|Injury Status") continue;
    for (const row of section.querySelectorAll("tbody tr")) {
      const cells = row.querySelectorAll("td");
      const anchor = cells[0]?.querySelector(".CellPlayerName--long a");
      const name = anchor?.text.trim(), path = anchor?.getAttribute("href") ?? "";
      if (!name || cells.length !== 5 || !/^\/nba\/players\/\d+\/[a-z0-9-]+\/$/.test(path)) continue;
      const [,weekday,month,date] = /^(\w{3}), (\w{3}) (\d{1,2})$/.exec(cells[2].text.trim()) ?? [];
      if (!date) continue;
      const updated = [Number(today.slice(0,4)),Number(today.slice(0,4))-1].map(y=>isoDay(y,month,date))
        .find(d=>d && d <= today && new Date(d + "T12:00:00Z").toUTCString().startsWith(weekday));
      if (!updated) continue;
      const injury = cells[3].text.trim(), outlook = cells[4].text.trim();
      if (!injury || !outlook) continue;
      const earliest = /^Expected to be out until at least (\w{3}) (\d{1,2})$/i.exec(outlook);
      const year = Number(updated.slice(0,4));
      const estimate = earliest ? [year, year+1].map(y=>isoDay(y,earliest[1],earliest[2])).find(d=>d && d >= updated) : null;
      entries.push({ name, team: nbaAbbrev(team), listing: { status: earliest ? "Out" : outlook, injury, estimatedReturn: estimate ?? null,
        returnKind: earliest ? "earliest" : undefined, reportedAt: updated + "T12:00:00Z", summary: "", report: "",
        reevaluation: /re[ -]?evaluat/i.test(outlook), source: "CBS Sports", url: indexUrl, profile: base + path } });
    }
  }
  if (!entries.length) throw Error("CBS injury table unavailable");
  return { season: Number(season[1])+1, entries };
}

export function cbsDetail(html: string, listing: Listing, team: string) {
  const story = parse(html).querySelector('.NewsFeed-item[data-url^="/fantasy/basketball/news/"]');
  const paragraph = story?.querySelector(".NewsFeedWire-content p");
  const athlete = paragraph?.querySelector('[data-type="SPORTS_OBJECT_PLAYER"]');
  const id = listing.profile.split("/")[5];
  const path = story?.getAttribute("data-url") ?? "";
  const stamp = story?.querySelector("time")?.getAttribute("datetime")?.slice(0,10);
  if (!stamp || !/^\d{4}-\d{2}-\d{2}$/.test(stamp) || stamp < listing.reportedAt!.slice(0,10)
    || athlete?.getAttribute("data-id") !== id || nbaAbbrev(athlete.getAttribute("data-team-abbreviation") ?? "") !== nbaAbbrev(team)
    || !/^\/fantasy\/basketball\/news\/[a-z0-9-]+\/$/.test(path)) return null;
  const text = paragraph!.text.trim().replace(/\s+/g," ");
  if (!text.toLowerCase().includes(listing.injury!.toLowerCase())) return null;
  const words = text.split(" ");
  return { summary: words.slice(0,25).join(" ") + (words.length > 25 ? "…" : ""), detailUrl: base + path };
}

export function createCbsInjuryLoader(request = fetch, clock = Date.now) {
  let saved: ReturnType<typeof parseCbsInjuries> | undefined, fetched = 0, retry = 0, pending: Promise<void> | undefined;
  const details = new Map<string, { expires: number; value: Promise<ReturnType<typeof cbsDetail>> }>();
  async function html(url: string) {
    const response = await request(url,{cache:"no-store",signal:AbortSignal.timeout(4500)});
    if (!response.ok) throw Error("CBS injuries unavailable");
    return response.text();
  }
  return async (player: PlayerIdentity, season: number, roster: PlayerIdentity[]): Promise<PlayerInjury | null> => {
    if (!pending && clock() >= retry) {
      pending = html(indexUrl).then(body => {
        saved = parseCbsInjuries(body,clock()); fetched = clock(); retry = fetched + 900_000; details.clear();
      }).catch(() => { retry = clock()+300_000; }).finally(() => {pending=undefined;});
    }
    await pending;
    if (saved?.season !== season || clock()-fetched >= day) return null;
    const team = nbaAbbrev(player.nbaTeam);
    const entry = matchPlayerName(player.name, saved.entries.filter(row => row.team === team));
    if (!entry || matchPlayerName(entry.name, roster.filter(p => nbaAbbrev(p.nbaTeam) === team))?.id !== player.id) return null;
    const { listing } = entry;
    const {profile, ...report} = listing;
    const stale = clock()-fetched >= 900_000;
    let cached = details.get(profile);
    if (!stale && (!cached || clock() >= cached.expires)) {
      cached = {expires: clock()+900_000,value:html(profile).then(body=>cbsDetail(body,listing,player.nbaTeam)).catch(()=>null)};
      details.set(profile,cached);
    }
    return { fetchedAt:new Date(fetched).toISOString(),stale,report:{...report,playerId:player.id,...await cached?.value} };
  };
}
