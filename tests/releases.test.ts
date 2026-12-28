import test from "node:test";
import assert from "node:assert/strict";
import { latestRelease } from "../src/lib/releases.ts";

function mock(tag_name: string, extra = {}, status = 200) {
  return async (url: unknown, init?: RequestInit) => {
    assert.equal(url, "https://api.github.com/repos/KENTAVRUS/RITWICH/releases/latest");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    return Response.json({ tag_name, draft: false, prerelease: false, ...extra }, { status });
  };
}

test("only the official RITWICH tag can be opened", async () => {
  const result = await latestRelease("0.1.9", mock("v0.1.10", {html_url:"https://example.org"}));
  assert.deepEqual(result, {version:"0.1.10",url:"https://github.com/KENTAVRUS/RITWICH/releases/tag/v0.1.10"});
});
test("equal and older releases do not trigger updates", async () => {
  for (const v of ["0.1.0", "v0.1.0", "v0.0.99"]) assert.equal(await latestRelease("0.1.0", mock(v)), null);
});
test("invalid tags and unpublished versions are rejected", async () => {
  for (const v of ["v0.1.2-rc", "../redirect", "v01.0.0", "1.0.1?x=1"]) await assert.rejects(latestRelease("0.1.0", mock(v)));
  for (const extra of [{draft:true},{prerelease:true}]) await assert.rejects(latestRelease("0.1.0", mock("v1.0.0",extra)));
});
test("unavailable repository is not reported as up to date", async () => {
  for (const status of [403,404,500]) await assert.rejects(latestRelease("0.1.0", mock("v0.1.1",{},status)),new RegExp(String(status)));
});
