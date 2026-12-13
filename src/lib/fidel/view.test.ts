import assert from "node:assert/strict";
import { test } from "node:test";
import { toFidelOrder } from "./content.ts";
import { createSession, PASS_SCORE, PASS_SCORE_PERCENT } from "./engine.ts";
import { seedContent } from "./seed/index.ts";
import { romanizationsFor, toView } from "./view.ts";

function seeded(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}

test("toView: exposes only display fields (never answer or subjectId) and uses frozen romanizations", () => {
  const content = seedContent();
  const lesson = content.lessons[2];
  assert.ok(lesson);
  const session = createSession(content, lesson, {}, seeded(7));
  const snapshot = romanizationsFor(session.queue, content);

  // Mutate romanizations in content after taking the snapshot (simulating a mid-Test admin edit).
  for (const ch of Object.values(content.characters)) {
    ch.romanization = "MUTATED";
  }

  const allowedKeys = ["instruction", "options", "optionsAreFidel", "prompt", "promptIsFidel"];
  for (const q of session.queue) {
    const view = toView(q, snapshot);
    assert.deepEqual(Object.keys(view).sort(), allowedKeys);
    assert.ok(!("answer" in view));
    assert.ok(!("subjectId" in view));
    assert.equal(view.options.length, 4);
    assert.ok(!view.options.includes("MUTATED"), "view must use frozen snapshot, not mutated content");
    assert.notEqual(view.prompt, "MUTATED");

    if (q.type === "recognize") {
      // Recognize displays romanization labels, never raw Ethiopic character IDs.
      assert.equal(view.optionsAreFidel, false);
      assert.ok(view.options.every((o) => !content.characters[o]));
    }
  }
});

test("toFidelOrder: accepts 1–7 and rejects out-of-range values including legacy 0-based order", () => {
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    assert.equal(toFidelOrder(n), n);
  }
  for (const bad of [-1, 0, 8, 1.5, Number.NaN]) {
    assert.throws(() => toFidelOrder(bad), RangeError);
  }
});

test("PASS_SCORE and PASS_SCORE_PERCENT stay in sync", () => {
  assert.equal(PASS_SCORE, 0.7);
  assert.equal(PASS_SCORE_PERCENT, 70);
});
