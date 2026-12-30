import { test } from "node:test";
import assert from "node:assert/strict";
import { networkFailure, quotaRetries, readQuota, saveQuota, forgetQuota } from "../src/lib/usageRecovery.ts";

test("actual Rust GET errors retry, login and throttling errors remain visible", () => {
  for (const msg of ["Failed to send GET request to https://example.org", "error sending request for url", "operation timed out", "DNS error", "Failed to fetch"])
    assert.equal(networkFailure(msg),true,msg);
  for (const msg of ["401", "API error: 429", "403 Forbidden", "invalid_grant", "refresh_token_reused", "Failed to parse usage response", null])
    assert.equal(networkFailure(msg),false);
});

test("one timer per account, retries after 5/15/30s, success and cleanup cancel", () => {
  const timers = new Map<number, () => void>();
  const r = quotaRetries((fn,ms) => {
    timers.set(ms,fn);
    return () => timers.delete(ms);
  });
  let calls = 0;
  const fail = () => r.failed("a", () => { calls++; fail(); });
  fail(); fail();
  for (const delay of [5000,15000,30000]) {
    assert.deepEqual([...timers.keys()],[delay]);
    const fn = timers.get(delay)!;
    timers.delete(delay);
    fn();
  }
  assert.equal(calls,3);
  assert.equal(r.pending("a"),false);
  r.clear("a"); fail();
  assert.ok(timers.has(5000));
  r.clear("a");
  assert.equal(timers.size,0);
  fail(); r.stop();
  assert.equal(timers.size,0);
});

test("display cache is account-specific, excludes secrets and drops expired limits", () => {
  const store = new Map<string,string>();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    setItem:(k:string,v:string)=>store.set(k,v),getItem:(k:string)=>store.get(k),removeItem:(k:string)=>store.delete(k)
  }});
  const u = {account_id:"one",primary_used_percent:50,secondary_used_percent:12,
    primary_resets_at:150,secondary_resets_at:250,error:null,access_token:"secret"};
  saveQuota(u as any,100000);
  assert.ok(![...store.values()][0].includes("secret"));
  assert.equal(readQuota("two",100001),undefined);
  assert.equal(readQuota("one",100001)?.usage.primary_used_percent,50);
  saveQuota({...u,error:"timeout"} as any,110000);
  assert.equal(readQuota("one",150000)?.usage.primary_used_percent,null);
  assert.equal(readQuota("one",150000)?.usage.secondary_used_percent,12);
  assert.equal(readQuota("one",250000),undefined);
  forgetQuota("one");
  assert.equal(store.size,0);
  assert.equal(readQuota("one"),undefined);
});
