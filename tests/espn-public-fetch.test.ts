import { test } from "node:test";
import assert from "node:assert/strict";
import { createEspnPublicFetch } from "../lib/espn-public-fetch";

test("public feed pauses all endpoints on denial and recovers with one probe", async () => {
  let now = 0, calls = 0;
  let release!: (r: Response) => void;
  const get = createEspnPublicFetch((async () => {
    calls++;
    if (calls === 1) return new Response(null, { status: 403 });
    return new Promise<Response>(resolve => { release = resolve; });
  }) as typeof fetch, () => now);
  assert.equal((await get("https://example.com/scoreboard")).status, 403);
  await assert.rejects(get("https://example.com/gamelog"), /cooling down/);
  now = 900_000;
  const probe = get("https://example.com/scoreboard");
  await assert.rejects(get("https://example.com/summary"), /cooling down/);
  release(new Response("{}"));
  await probe;
  const recovered = get("https://example.com/summary");
  release(new Response("{}"));
  assert.equal((await recovered).status, 200);
  assert.equal(calls, 3);
});

test("rate limits honor Retry-After and repeat denials extend backoff", async () => {
  let now = 0, calls = 0;
  const get = createEspnPublicFetch((async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "retry-after": "3600" } });
  }) as typeof fetch, () => now);
  await get("https://example.com");
  now = 900_000;
  await assert.rejects(get("https://example.com"));
  now = 3_600_000;
  await get("https://example.com");
  now += 1_800_000;
  await assert.rejects(get("https://example.com"));
  assert.equal(calls, 2);
});

test("a scoreboard host denial does not suppress the independent player-history host", async () => {
  const calls: string[] = [];
  const get = createEspnPublicFetch(async input => {
    calls.push(String(input));
    return new Response(null, {status: String(input).includes("site.api.") ? 403 : 200});
  });
  await get("https://site.api.espn.com/scoreboard");
  assert.equal((await get(new Request("https://site.web.api.espn.com/gamelog"))).status, 200);
  await assert.rejects(get("https://site.api.espn.com/summary"), /cooling down/);
  assert.equal(calls.length, 2);
});
