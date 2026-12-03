import test from "node:test";
import assert from "node:assert/strict";
import { nbaPollInterval } from "../lib/nba-polling";
import { type NbaGame, type PerformanceDay } from "../lib/nba";
const now = Date.parse("2026-12-02T18:00:00Z");
const day = (state?: NbaGame["state"], startsAt = "2026-12-03T02:00:00Z"): PerformanceDay => ({
  date: "2026-12-02", fetchedAt: new Date(now).toISOString(), status: "ready",
  games: state ? [{ state, startsAt } as NbaGame] : [],
});
test("NBA cadence covers idle, live, delays, final, history and failures", () => {
  assert.equal(nbaPollInterval(day(), now), 900_000);
  assert.equal(nbaPollInterval(day("scheduled"), now), 900_000);
  assert.equal(nbaPollInterval(day("live"), now), 30_000);
  assert.equal(nbaPollInterval(day("suspended"), now), 30_000);
  assert.equal(nbaPollInterval(day("delayed", "2026-12-02T17:50:00Z"), now), 60_000);
  assert.equal(nbaPollInterval(day("final"), now), 900_000);
  assert.equal(nbaPollInterval({ ...day("final"), date: "2026-12-01" }, now), 3_600_000);
  assert.equal(nbaPollInterval({ ...day(), status: "error" }, now), 60_000);
});
