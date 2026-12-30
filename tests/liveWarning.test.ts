import { test } from "node:test";
import assert from "node:assert/strict";
import { readLiveWarning, livePlan, warningKey } from "../src/lib/liveWarning.ts";

test("warning defaults to enabled even for damaged or unavailable storage", () => {
  for (const value of [null, "", "true", "0", "junk"])
    assert.equal(readLiveWarning(() => value), true);
  assert.equal(readLiveWarning(() => { throw Error(); }), true);
});

test("saved setting survives restart and can be re-enabled", () => {
  const prefs = new Map<string,string>();
  for (const value of [false, true]) {
    prefs.set(warningKey, String(value));
    assert.equal(readLiveWarning(key => prefs.get(key) ?? null), value);
  }
});

for (const warn of [false,true]) {
  for (const restore of [false,true]) {
    test("chat capture independent of warning: " + [warn,restore], () => {
      assert.deepEqual(livePlan(warn,restore), {confirm:warn,capture:restore});
      assert.deepEqual(livePlan(warn,restore,"previous"), {confirm:warn,capture:false});
    });
  }
}
