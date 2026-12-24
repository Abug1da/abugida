import assert from "node:assert/strict";
import { test } from "node:test";
import { learnRows } from "./learn.ts";
import { seedContent } from "./seed/index.ts";

test("learnRows: groups a lesson by row and names the rows already taught that sound the same", () => {
  const content = seedContent();
  const same = content.lessons
    .flatMap((l) => learnRows(content, l))
    .filter((r) => r.sameAs.length > 0)
    .map((r) => [r.family, { sameAs: r.sameAs.join(""), firstDiffers: r.firstDiffers }]);
  assert.deepEqual(Object.fromEntries(same), {
    ፀ: { sameAs: "ጸ", firstDiffers: false },
    ሐ: { sameAs: "ሀ", firstDiffers: false },
    ኀ: { sameAs: "ሀሐ", firstDiffers: false },
    ዐ: { sameAs: "አ", firstDiffers: false },
    ሰ: { sameAs: "ሠ", firstDiffers: false },
    ኸ: { sameAs: "ሀሐኀ", firstDiffers: true },
  });

  // Every letter of every lesson is still shown once, in the lesson's order.
  for (const l of content.lessons) assert.deepEqual(learnRows(content, l).flatMap((r) => r.cards.map((c) => c.fidel)), l.characterIds);
  // One letter per row (the 6th order) stays in one piece.
  const last = content.lessons.at(-1);
  assert.ok(last);
  assert.deepEqual(learnRows(content, last).map((r) => r.family), [null]);
});
