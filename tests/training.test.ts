import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lessons, readTrainingProgress, trainingKey } from "../src/lib/training.ts";

test("training starts visible and resumes by lesson id", t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  let raw: string | null = null;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem(key: string) {
      if (key !== trainingKey) return null;
      if (raw === "blocked") throw new Error("storage unavailable");
      return raw;
    },
  } });
  for (raw of [null, "{", "blocked", "null", '{"lesson":"old","hidden":"false"}']) {
    assert.deepEqual(readTrainingProgress(), { lesson: lessons[0].id, hidden: false });
  }
  for (const hidden of [true, false]) {
    const saved = { lesson: "search", hidden };
    raw = JSON.stringify(saved);
    assert.deepEqual(readTrainingProgress(), saved);
  }
  raw = JSON.stringify({ lesson: "removed", hidden: true });
  assert.deepEqual(readTrainingProgress(), { lesson: lessons[0].id, hidden: true });
});

test("each lesson has a unique id and an offline recording", () => {
  assert.equal(new Set(lessons.map(lesson => lesson.id)).size, lessons.length);
  for (const { id } of lessons) {
    const clip = readFileSync(new URL("../public/training/" + id + ".webm", import.meta.url));
    assert.equal(clip.readUInt32BE(0), 0x1a45dfa3, id);
  }
  const image = readFileSync(new URL("../public/training/seven.png", import.meta.url));
  assert.equal(image.readUInt32BE(0), 0x89504e47);
});
