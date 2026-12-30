import { test } from "node:test";
import assert from "node:assert/strict";
import { detectThread, localThreadId, restoreThread } from "../src/lib/threadReturn.ts";

const id = "01234567-abcd-4567-89ab-0123456789ab";
const link = "codex://threads/" + id;

test("accept a local chat link and extract only its UUID", () => {
  for (const value of [link, link + "/", link + "?hostId=local", " " + link.toUpperCase() + "\n"])
    assert.equal(localThreadId(value), id);
});

test("reject remote hosts, actions, non-chat links and arbitrary clipboard contents", () => {
  for (const value of ["", id, "codex://threads/new", "https://example.com/" + id,
    link + "?hostId=remote", link + "?q=hello", link + "#fragment", link + "/other",
    link + "\n" + link, "codex://threads/../" + id])
    assert.equal(localThreadId(value), undefined);
});

test("no navigation without both a chosen chat and stable switch", async () => {
  let calls = 0;
  const open = async () => { calls++; };
  assert.equal(await restoreThread(false, id, open), "none");
  assert.equal(await restoreThread(true, undefined, open), "none");
  assert.equal(calls, 0);
});

test("request the selected chat exactly once, without claiming access", async () => {
  const calls: string[] = [];
  assert.equal(await restoreThread(true, id, async value => { calls.push(value); }), "requested");
  assert.deepEqual(calls, [id]);
});

test("navigation failure leaves account switch successful", async () => {
  assert.equal(await restoreThread(true, id, async () => { throw Error(); }), "failed");
});

test("auto detection restores only the validated current thread", async () => {
  const thread = await detectThread(async () => link);
  const calls: string[] = [];
  await restoreThread(true, thread, async value => { calls.push(value); });
  assert.deepEqual(calls, [id]);
});

test("capture failure cannot reuse a previous chat or open a remote link", async () => {
  assert.equal(await detectThread(async () => link), id);
  for (const result of [null, "", "codex://threads/new", link + "?hostId=remote"]) {
    assert.equal(await detectThread(async () => result), undefined);
  }
  assert.equal(await detectThread(async () => { throw Error("unavailable"); }), undefined);
});
test("capture errors distinguish focus, clipboard, and timeout without exposing raw errors", async () => {
  const messages: string[] = [];
  for (const reason of ["owner", "focus", "format", "busy", "timeout", "private-data"]) {
    assert.equal(await detectThread(async () => { throw reason; }, s => messages.push(s)), undefined);
  }
  assert.equal(new Set(messages).size, 6);
  assert.ok(!messages.join("").includes("private-data"));
  assert.equal(await detectThread(async () => link, s => messages.push(s)), id);
  assert.equal(messages.length, 6);
});

test("non-local replies report invalid links without echoing the URL", async () => {
  let message = "";
  assert.equal(await detectThread(async () => link + "?hostId=remote", s => message = s), undefined);
  assert.ok(message && !message.includes(id));
});
