import test from "node:test";
import assert from "node:assert/strict";
import { createCbsInjuryLoader } from "../lib/cbs-injuries";

const now = Date.parse("2026-12-05T02:00:00Z");
const player = {id:11, name:"Example Player", nbaTeam:"GSW"};
const listing = `<title>NBA Injury Report and Status 2026-27 - CBS Sports</title>
<div class="TableBaseWrapper"><span class="TeamName"><a href="/nba/teams/GS/team/">Team</a></span>
<table><tr><th>Player</th><th>Position</th><th>Updated</th><th>Injury</th><th>Injury Status</th></tr><tbody>
<tr><td><span class="CellPlayerName--long"><a href="/nba/players/123/example-player/">Example Player</a></span></td><td>G</td><td>Fri, Dec 4</td><td>Shoulder</td><td>Expected to be out until at least Jan 2</td></tr></tbody></table></div>`;
const article = `<li class="NewsFeed-item" data-url="/fantasy/basketball/news/example-update/">
<time datetime="2026-12-04 12:00:00 EST"></time><div class="NewsFeedWire-content"><p><span data-type="SPORTS_OBJECT_PLAYER" data-id="123" data-team-abbreviation="GS">Player</span> is out with a shoulder injury.</p></div></li>`;

test("CBS matches the player and team, preserves lower bounds across New Year, and coalesces concurrent profiles", async () => {
  let calls = 0;
  const load = createCbsInjuryLoader(async url => {calls++;return new Response(String(url).includes("injuries") ? listing : article);},()=>now);
  const [a,b] = await Promise.all([load(player,2027,[player]),load(player,2027,[player])]);
  assert.equal(calls,2);
  assert.deepEqual(a,b);
  assert.equal(a?.report?.estimatedReturn,"2027-01-02");
  assert.equal(a?.report?.returnKind,"earliest");
  assert.match(a!.report!.summary,/shoulder/);
  assert.equal(await load({...player,nbaTeam:"ATL"},2027,[player]),null);
  assert.equal(await load(player,2026,[player]),null);
});
test("a reevaluation stays undated, unrelated player articles are omitted and expired data is dropped",async()=>{
  let clock = now, down = false;
  const load = createCbsInjuryLoader(async url => down ? new Response(null,{status:503}) :
    new Response(String(url).includes("injuries") ? listing.replace("Expected to be out until at least Jan 2","Reevaluation Jan 2") : article.replace('data-id="123"','data-id="456"')),()=>clock);
  const first = await load(player,2027,[player]);
  assert.equal(first?.report?.estimatedReturn,null);
  assert.equal(first?.report?.reevaluation,true);
  assert.equal(first?.report?.detailUrl,undefined);
  down=true;clock+=3_600_000;
  assert.equal((await load(player,2027,[player]))?.stale,true);
  clock+=86_400_000;
  assert.equal(await load(player,2027,[player]),null);
});

test("CBS suffix matches must be unique on both the injury list and the team's roster", async () => {
  const junior = { ...player, name: "Example Player Jr." };
  const senior = { ...player, id: 12, name: "Example Player Sr." };
  const loader = (index: string) => createCbsInjuryLoader(async url =>
    new Response(String(url).includes("injuries") ? index : article), () => now);
  const plain = loader(listing);
  assert.equal((await plain(junior, 2027, [junior]))?.report?.playerId, junior.id);
  assert.equal(await plain(junior, 2027, [junior, senior]), null);
  const named = loader(listing.replace('>Example Player<', '>Example Player Jr.<'));
  assert.equal((await named(player, 2027, [player]))?.report?.playerId, player.id);
  assert.equal(await named(senior, 2027, [senior]), null);
  const row = listing.split("<tbody>")[1].split("</tbody>")[0];
  const duplicate = loader(listing.replace('</tbody>', row + '</tbody>'));
  assert.equal(await duplicate(junior, 2027, [junior]), null);
});
