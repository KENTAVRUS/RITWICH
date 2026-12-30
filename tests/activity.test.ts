import { test } from "node:test";
import assert from "node:assert/strict";
import { calendar } from "../src/lib/activity.ts";

const rows = [
  [{date:"2026-01-01",tokens:10},{date:"2026-01-04",tokens:15}],
  [{date:"2026-01-01",tokens:3},{date:"2026-01-02",tokens:0},{date:"2026-01-05",tokens:8}]
];
test("daily totals distinguish zero, missing and future days", () => {
  const {cells, offset} = calendar(2026, "2026-01-04", rows, "day");
  assert.equal(offset,3);
  assert.deepEqual(cells.map(c => c.total),[13,0,null,15]);
  assert.deepEqual(cells[1].values,[null,0]);
});
test("weekly grouping clips to year and splits on Monday", () => {
  const {cells} = calendar(2026,"2026-01-05",rows,"week");
  assert.deepEqual(cells.map(c => c.total),[28,28,28,28,8]);
  assert.equal(cells[0].end,"2026-01-04");
  assert.equal(cells[4].start,"2026-01-05");
  assert.deepEqual(cells[4].values,[null,8]);
});
test("running totals retain per-account history and exclude other years", () => {
  const {cells} = calendar(2026,"2026-01-05",[...rows,[{date:"2025-12-31",tokens:50}]],"running");
  assert.deepEqual(cells[0].values,[10,3,null]);
  assert.deepEqual(cells[4].values,[25,11,null]);
  assert.equal(cells[4].total,36);
});
test("leap year starting Sunday needs a 54th column", () => {
  const {dates,columns} = calendar(2012,"2026-01-01",[],"day");
  assert.equal(dates[59],"2012-02-29");
  assert.equal(dates.length,366);
  assert.equal(columns,54);
});
