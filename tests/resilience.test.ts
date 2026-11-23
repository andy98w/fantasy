import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createPool } from "../lib/postgres";

test("idle PostgreSQL errors are handled without exposing connection details", async () => {
  const pool = createPool({ connectionString: "postgres://fake:secret@example.invalid/test" });
  const messages: unknown[][] = [];
  const original = console.error;
  console.error = (...args) => { messages.push(args); };
  try {
    assert.doesNotThrow(() => pool.emit("error", new Error("secret connection details")));
    assert.equal(messages.length, 1);
    assert.doesNotMatch(JSON.stringify(messages), /secret|example.invalid/);
  } finally { console.error = original; await pool.end(); }
});

test("a failed optional sync-status lookup preserves validated league data", () => {
  const result = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", `
    import { readFileSync } from 'node:fs';
    import assert from 'node:assert/strict';
    const demo = JSON.parse(readFileSync('lib/demo.json', 'utf8'));
    demo.mode = 'live';
    process.env.DATA_MODE = 'live';
    process.env.DATABASE_URL = 'test-only';
    process.env.ESPN_LEAGUE_ID = String(demo.league.id);
    process.env.ESPN_SEASON = String(demo.league.season);
    globalThis.pool = { connect: async () => ({release() {}, query: async ({text:sql}) => {
      if (sql.includes('sync_runs')) throw new Error('sensitive connection details');
      return {rows: [{id: 1, payload: demo}]};
    }})};
    const mod = await import('./lib/data.ts');
    const {loadLeague} = mod.default ?? mod;
    const result = await loadLeague();
    assert.equal(result.snapshot.league.id, demo.league.id);
    assert.equal(result.error, null);
    assert.match(result.syncFailure, /status unavailable/);
    process.env.ESPN_LEAGUE_ID = String(demo.league.id + 1);
    assert.equal((await loadLeague()).snapshot, null);
  `], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /sensitive connection details/);
});

test("snapshot refresh reuses payloads and survives outages or invalid imports until recovery", () => {
  const result = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", `
    import {readFileSync} from 'node:fs';
    import assert from 'node:assert/strict';
    const source = JSON.parse(readFileSync('lib/demo.json', 'utf8'));
    source.mode = 'live';
    Object.assign(process.env, {DATA_MODE:'live', DATABASE_URL:'test-only', ESPN_LEAGUE_ID:String(source.league.id), ESPN_SEASON:String(source.league.season)});
    let now = Date.now(), id = 1, payload = source, failed = false, payloadReads = 0;
    Date.now = () => now;
    globalThis.pool = {connect: async () => ({release() {}, query: async ({text}) => {
      if (failed) throw Object.assign(new Error('private connection info'), {code:'ECONNRESET'});
      if (text.startsWith('SELECT id')) return {rows:[{id}]};
      if (text.includes('league_snapshots')) {payloadReads++; return {rows:[{payload}]};}
      return {rows:[]};
    }})};
    const mod = await import('./lib/data.ts');
    const {loadLeague} = mod.default ?? mod;
    assert.ok((await loadLeague()).snapshot);
    now += 16000;
    assert.equal((await loadLeague({fresh:true})).stale, false);
    assert.equal(payloadReads, 1, 'unchanged snapshot should not transfer payload again');
    failed = true; now += 16000;
    const outage = await loadLeague({fresh:true});
    assert.ok(outage.snapshot);
    assert.equal(outage.stale, true);
    assert.match(outage.syncFailure, /temporarily unavailable/);
    failed = false; id = 2; payload = {}; now += 16000;
    const invalid = await loadLeague({fresh:true});
    assert.ok(invalid.snapshot);
    assert.equal(invalid.stale, true, 'invalid replacement cannot erase last good import');
    payload = {...source, league:{...source.league, name:'Recovered league'}}; now += 16000;
    const recovered = await loadLeague({fresh:true});
    assert.equal(recovered.snapshot.league.name, 'Recovered league');
    assert.equal(recovered.stale, false);
    assert.equal(recovered.syncFailure, null);
  `], {encoding:"utf8"});
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /private connection info/);
});
