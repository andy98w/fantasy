import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { PostgresBattleStore, VoteConflict } from '../../lib/battle-store';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL must point to a disposable test PostgreSQL database.');

test('Public NBA identities and archives survive instances; refresh claims coalesce', async () => {
  const { PublicNbaStore } = await import('../../lib/public-nba-store');
  const admin = new Pool({connectionString:url}), schema=`test_${randomUUID().replaceAll('-','')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const aPool=new Pool({connectionString:url,options:`-c search_path=${schema}`}),bPool=new Pool({connectionString:url,options:`-c search_path=${schema}`});
  try {
    const a=new PublicNbaStore(aPool),b=new PublicNbaStore(bPool);
    const claims=await Promise.all([a.claim('refresh:history:1:2027',300000),b.claim('refresh:history:1:2027',300000)]);
    assert.equal(claims.filter(Boolean).length,1);
    const side={id:'1',abbrev:'BOS',name:'Boston',logo:null,score:100};
    const game={id:'401999999',startsAt:'2026-12-03T03:00:00Z',state:'final' as const,detail:'Final',home:side,away:{...side,id:'2',abbrev:'NYK'}};
    await a.save([game]);assert.deepEqual(await b.read(game.id),game);
    const archive={version:1,season:2027,games:[{game}],fetchedAt:'2026-12-03T04:00:00Z'};
    await a.saveResource('history:1:2027',archive);assert.deepEqual(await b.readResource('history:1:2027'),archive);
    assert.equal(await b.readResource('history:2:2027'),null);
    assert.equal(await b.read('unknown'),null);
  } finally {await aPool.end();await bPool.end();await admin.query(`DROP SCHEMA ${schema} CASCADE`);await admin.end();}
});

test('Recap selects the latest explicitly dated lineup and isolates league and season', async () => {
  const { retainedRecapSnapshot } = await import('../../lib/recap-roster-store');
  const admin = new Pool({ connectionString: url });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
  try {
    await pool.query(await readFile('db/schema.sql', 'utf8'));
    for (const [league, season, at, lineupDate, label] of [
      [1,2027,'2026-11-01T06:59:00Z','2026-11-01','too-early'],
      [1,2027,'2026-11-01T07:30:00Z','2026-11-01','before-fallback'],
      [1,2027,'2026-11-02T07:59:00Z','2026-11-01','evening'],
      [1,2027,'2026-11-02T08:01:00Z','2026-11-01','next-morning-same-lineup'],
      [1,2027,'2026-11-02T10:00:00Z','2026-11-02','new-lineup'],
      [2,2027,'2026-11-02T12:00:00Z','2026-11-01','other-league'],
      [1,2026,'2026-11-02T12:00:00Z','2026-11-01','other-season'],
      [1,2027,'2026-11-03T08:00:00Z','2026-11-01','too-late'],
    ]) await pool.query('INSERT INTO league_snapshots(league_id,season,captured_at,payload,raw_payload) VALUES($1,$2,$3,$4,$5)',
      [league,season,at,{ label, forecastSchedule: { lineupDate, lineups: [] } },{}]);
    const rows = await retainedRecapSnapshot(pool, 1, 2027, '2026-11-01');
    assert.deepEqual(rows.rows.map(row => row.payload.label), ['next-morning-same-lineup']);
    assert.equal((await retainedRecapSnapshot(pool, 1, 2027, '2026-11-04')).rowCount, 0);
  } finally {
    await pool.end(); await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end();
  }
});

test('PostgreSQL votes serialize concurrent retries and persist across connections', async () => {
  const admin = new Pool({ connectionString: url });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const makePool = () => new Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 });
  const pool = makePool();
  const second = makePool();
  try {
    await pool.query(await readFile('db/schema.sql', 'utf8'));
    const a = new PostgresBattleStore(pool), b = new PostgresBattleStore(second);
    const vote = { requestId: randomUUID(), mode: 'best' as const, leftId: 'a:1', rightId: 'b:2', winnerId: 'a:1' };
    const results = await Promise.all([a.vote('test:1:2027', vote), b.vote('test:1:2027', vote)]);
    assert.deepEqual(results[0], results[1]);
    assert.equal((await a.ratings('test:1:2027', 'best'))[0].votes, 1);
    await assert.rejects(b.vote('test:1:2027', { ...vote, winnerId: vote.rightId }), VoteConflict);
    await Promise.all(Array.from({ length: 8 }, () => b.vote('test:1:2027', { ...vote, requestId: randomUUID() })));
    const rows = await a.ratings('test:1:2027', 'best');
    assert.ok(rows.every(row => row.votes === 9));
    assert.equal(rows.reduce((sum, row) => sum + row.rating, 0), 2000);
    assert.deepEqual(await b.ratings('test:1:2028', 'best'), []);
    assert.equal(Number((await pool.query('SELECT count(*) FROM battle_votes')).rows[0].count), 9);
  } finally {
    await pool.end(); await second.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end();
  }
});

test('PostgreSQL listings persist across instances and serialize simultaneous edits', async () => {
  const { PostgresAuctionStore } = await import('../../lib/auction-store');
  const { ListingConflict } = await import('../../lib/auction');
  const admin = new Pool({ connectionString: url });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 });
  const second = new Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 });
  try {
    await pool.query(await readFile('db/schema.sql', 'utf8'));
    const a = new PostgresAuctionStore(pool), b = new PostgresAuctionStore(second);
    const input = { action: 'save' as const, playerId: 1, teamId: 2, version: 0, note: 'Assists' };
    const created = await Promise.all([a.mutate('league', input), b.mutate('league', input)]);
    assert.deepEqual(created[0], created[1]);
    assert.equal((await b.list('league')).length, 1);
    const edits = await Promise.allSettled([
      a.mutate('league', { ...input, version: 1, note: 'Blocks' }),
      b.mutate('league', { ...input, version: 1, note: 'Rebounds' }),
    ]);
    assert.equal(edits.filter(r => r.status === 'fulfilled').length, 1);
    const failed = edits.find(r => r.status === 'rejected') as PromiseRejectedResult;
    assert.ok(failed.reason instanceof ListingConflict);
    const closed = await a.mutate('league', { ...input, version: 2, action: 'close' });
    assert.equal(closed.active, false);
    assert.deepEqual(await b.list('league'), [closed]);
    assert.deepEqual(await b.list('different-season'), []);
  } finally {
    await pool.end(); await second.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end();
  }
});

test('Power history selects daily Pacific captures, isolates leagues and retains latest embedded history', async () => {
  const { retainedPowerSnapshots } = await import('../../lib/mcp/history-store');
  const admin = new Pool({ connectionString: url });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
  try {
    await pool.query(await readFile('db/schema.sql', 'utf8'));
    for (const [league, season, at, label] of [
      [1,2027,'2026-11-01T06:59:00Z','Oct31'],
      [1,2027,'2026-11-01T07:30:00Z','before-fallback'],
      [1,2027,'2026-11-01T09:30:00Z','after-fallback'],
      [1,2027,'2026-11-02T07:59:00Z','Nov1-latest'],
      [1,2027,'2026-11-02T08:01:00Z','latest'],
      [2,2027,'2026-11-01T22:00:00Z','other-league'],
      [1,2026,'2026-11-01T22:00:00Z','other-season'],
    ]) await pool.query('INSERT INTO league_snapshots(league_id,season,captured_at,payload,raw_payload) VALUES($1,$2,$3,$4,$5)', [league,season,at,{label},{}]);
    const rows = await retainedPowerSnapshots(pool, 1, 2027, '2026-10-31', '2026-11-01');
    assert.deepEqual(rows.rows.map(row => row.payload.label).sort(), ['Oct31','Nov1-latest','latest'].sort());
  } finally {
    await pool.end(); await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end();
  }
});

test('API-NBA shared quota survives instances, caps failures, resets by UTC day and retains cache', async () => {
  const { PostgresNbaBudget } = await import('../../lib/api-nba-store');
  const admin = new Pool({ connectionString: url });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
  const second = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
  try {
    const a = new PostgresNbaBudget(pool, 'account'), b = new PostgresNbaBudget(second, 'account');
    await Promise.all([a.read('/games?id=1'), b.read('/games?id=1')]);
    const claims = await Promise.all([a.claim('/games?id=1', 1000, 90), b.claim('/games?id=1', 1000, 90)]);
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal((await pool.query('SELECT used FROM nba_api_budget')).rows[0].used, 1);
    assert.equal(await b.claim('/games?id=2', 1000, 90), false, 'global minute throttle');
    await a.save('/games?id=1', { errors: [], response: [] });
    assert.deepEqual((await b.read('/games?id=1'))?.payload, { errors: [], response: [] });
    const shared = await b.readMany(['/games?id=1', '/games?id=2']);
    assert.deepEqual([...shared.keys()], ['/games?id=1']);
    assert.deepEqual(shared.get('/games?id=1')?.payload, { errors: [], response: [] });
    assert.equal((await new PostgresNbaBudget(second, 'other-account').readMany(['/games?id=1'])).size, 0);
    assert.equal((await pool.query('SELECT used FROM nba_api_budget WHERE account=$1', ['account'])).rows[0].used, 1, 'cache reconciliation spends no quota');
    await pool.query("UPDATE nba_api_budget SET used=90,last_request=now()-interval '1 minute'");
    assert.equal(await b.claim('/games?id=3', 1000, 90), false, 'daily cap');
    await pool.query("UPDATE nba_api_budget SET day=(now() AT TIME ZONE 'UTC')::date-1");
    assert.equal(await b.claim('/games?id=3', 1000, 90), true);
    assert.equal((await pool.query('SELECT used FROM nba_api_budget')).rows[0].used, 1);
    await pool.query("UPDATE nba_api_budget SET last_request=now()-interval '1 minute'");
    await a.cooldown(86_400_000, '/games?id=3');
    await pool.query("UPDATE nba_api_cache SET lease_until=lease_until-interval '2 minutes' WHERE key='/games?id=3'");
    assert.equal(await b.claim('/games?id=3', 1000, 90), false, 'query denial survives the original one-minute lease');
    assert.equal(await b.claim('/games?id=4', 1000, 90), true, 'query denial does not block other endpoints');
    await pool.query("UPDATE nba_api_budget SET last_request=now()-interval '1 minute'");
    await a.cooldown(60_000);
    assert.equal(await b.claim('/games?id=5', 1000, 90), false, 'cross-instance cooldown');
    // Failed reservations stay charged, including the denied query.
    assert.equal((await pool.query('SELECT used FROM nba_api_budget')).rows[0].used, 2);
  } finally {
    await pool.end(); await second.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end();
  }
});
