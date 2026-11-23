import test from "node:test";
import assert from "node:assert/strict";
import { createResilientCache } from "../lib/resilient-cache";
import { readWithRetry } from "../lib/postgres";
import type { Pool } from "pg";

test("cold requests coalesce; warm requests return immediately while one refresh runs", async()=>{
  let now=0,calls=0,resolve!:(n:number)=>void;
  const read=createResilientCache({clock:()=>now,ttlMs:15,maxStaleMs:100,read:()=>{calls++;return new Promise<number>(r=>resolve=r);}});
  const cold=read(),second=read();assert.equal(calls,1);resolve(7);
  assert.equal((await cold).value,7);assert.equal((await second).value,7);
  now=16;assert.equal((await read()).value,7);assert.equal((await read()).value,7);assert.equal(calls,2);
  const health=read(true);resolve(9);assert.equal((await health).value,9);
});
test("failed refresh preserves last good, throttles retries, recovers, and expires stale data", async()=>{
  let now=0,fail=false,calls=0,alerts=0;
  const read=createResilientCache({clock:()=>now,ttlMs:15,maxStaleMs:100,onFailure:()=>alerts++,read:async()=>{calls++;if(fail)throw Error();return 12;}});
  await read();fail=true;now=16;
  assert.deepEqual(await read(true),{value:12,stale:true,failures:1});
  await read(true);assert.equal(calls,2);
  now=32;await read(true);now=48;await read(true);assert.equal(alerts,3);
  now=110;assert.equal((await read(true)).value,undefined);
  fail=false;now=126;assert.deepEqual(await read(true),{value:12,stale:false,failures:0});
});
test("a failed cold cache never invents data and respects backoff",async()=>{
  let calls=0;const read=createResilientCache({ttlMs:1000,maxStaleMs:1000,read:async()=>{calls++;throw Error();}});
  assert.equal((await read()).value,undefined);await read();assert.equal(calls,1);
});
test("read retries release failed connection and use a fresh client, with only one retry",async()=>{
  let connects=0;const releases:boolean[]=[];
  const pool={connect:async()=>{const n=++connects;return {release:(destroy=false)=>releases.push(destroy),query:async()=>{if(n===1)throw Object.assign(Error("private"),{code:"57014"});return {rows:[{ok:true}]};}};}} as unknown as Pool;
  assert.equal((await readWithRetry(pool,"SELECT 1",[])).rows[0].ok,true);
  assert.deepEqual(releases,[true,false]);assert.equal(connects,2);
  connects=0;const broken={connect:async()=>{connects++;throw Object.assign(Error(),{code:"ECONNRESET"});}} as unknown as Pool;
  await assert.rejects(readWithRetry(broken,"SELECT 1",[]));assert.equal(connects,2);
  connects=0;const invalid={connect:async()=>{connects++;throw Object.assign(Error(),{code:"42P01"});}} as unknown as Pool;
  await assert.rejects(readWithRetry(invalid,"SELECT 1",[]));assert.equal(connects,1);
});
