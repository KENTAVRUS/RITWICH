import { test } from "node:test";
import assert from "node:assert/strict";
import { traySwitch, manualMode } from "../src/lib/manualSwitch.ts";

for (const live of [true, false]) {
  test("tray and card use the same mode: " + (live ? "live" : "classic"), async () => {
    const calls: string[] = [];
    await traySwitch(async () => true, async () => { calls.push("direct"); },
      async () => { calls.push(manualMode(live, "A", "B", true)); }, () => false);
    assert.deepEqual(calls, [live ? "live" : "classic"]);
  });
}
test("a stopped Desktop needs no restart", async () => {
  let n = 0;
  await traySwitch(async () => false, async () => { n++; }, async () => assert.fail(), () => false);
  assert.equal(n, 1);
});
test("startup race and detection failure both go to confirmation", async () => {
  let n = 0;
  for (const fail of [true,false]) {
    await traySwitch(async () => { if (fail) throw Error(); return false; },
      async () => { assert.equal(fail,false); throw "running"; },
      async () => { n++; }, err => err === "running");
  }
  assert.equal(n,2);
});
test("other errors are not retried", async () => {
  await assert.rejects(traySwitch(async () => false, async () => { throw Error("failed"); },
    async () => assert.fail(), () => false), /failed/);
});
