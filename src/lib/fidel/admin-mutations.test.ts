import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLessonOp,
  moveLessonOp,
  saveLessonOp,
  toggleLessonStatusOp,
  updateCharactersOp,
  type FidelAdminStore,
  type FidelAdminTx,
} from "./admin-mutations.ts";
import type { Content } from "./content.ts";
import { seedContent } from "./seed/index.ts";

const INITIAL_UPDATED_AT = new Date("2026-12-01T00:00:00.000Z");

/** Transactional in-memory store that snapshots state and rolls back whenever a callback throws. */
function createMemoryStore(initial: Content = seedContent()): {
  store: FidelAdminStore;
  getState: () => Content;
  getUpdatedAt: (lessonId: string) => Date | undefined;
} {
  let state: Content = structuredClone(initial);
  let updatedAtByLesson = new Map<string, Date>(
    state.lessons.map((l) => [l.id, new Date(INITIAL_UPDATED_AT)]),
  );

  const store: FidelAdminStore = {
    async transaction(fn) {
      const draft: Content = structuredClone(state);
      const draftUpdatedAt = new Map(updatedAtByLesson);

      const tx: FidelAdminTx = {
        async loadContent() {
          const cloned = structuredClone(draft);
          cloned.lessons.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
          return cloned;
        },
        async findLesson(lessonId) {
          const found = draft.lessons.find((l) => l.id === lessonId);
          if (!found) return null;
          return {
            id: found.id,
            module: "fidel",
            status: found.status,
            updatedAt: draftUpdatedAt.get(found.id) ?? new Date(INITIAL_UPDATED_AT),
          };
        },
        async listLessonPositions() {
          return [...draft.lessons]
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
            .map((l) => ({
              id: l.id,
              position: l.position,
              updatedAt: draftUpdatedAt.get(l.id) ?? new Date(INITIAL_UPDATED_AT),
            }));
        },
        async insertLesson({ id, position, title, updatedAt }) {
          draft.lessons.push({
            id,
            position,
            title,
            status: "draft",
            characterIds: [],
            introVideoId: null,
            introVideoUrl: null,
            introTranscript: null,
          });
          draftUpdatedAt.set(id, updatedAt);
        },
        async updateLesson({ id, title, status, introVideoId, introVideoUrl, introTranscript, updatedAt }) {
          const found = draft.lessons.find((l) => l.id === id);
          if (!found) return;
          found.title = title;
          found.status = status;
          found.introVideoId = introVideoId;
          found.introVideoUrl = introVideoUrl;
          found.introTranscript = introTranscript;
          draftUpdatedAt.set(id, updatedAt);
        },
        async updateLessonStatus({ id, status, updatedAt }) {
          const found = draft.lessons.find((l) => l.id === id);
          if (!found) return;
          found.status = status;
          draftUpdatedAt.set(id, updatedAt);
        },
        async updateLessonPositions(updates) {
          for (const u of updates) {
            const found = draft.lessons.find((l) => l.id === u.id);
            if (!found) continue;
            found.position = u.position;
            draftUpdatedAt.set(u.id, u.updatedAt);
          }
        },
        async replaceLessonCharacters(lessonId, characterIds) {
          const found = draft.lessons.find((l) => l.id === lessonId);
          if (found) found.characterIds = [...characterIds];
        },
        async updateCharacter({ id, romanization, audioUrl }) {
          const ch = draft.characters[id];
          if (!ch) return false;
          if (romanization !== undefined) ch.romanization = romanization;
          if (audioUrl !== undefined) ch.audioUrl = audioUrl;
          return true;
        },
      };

      const result = await fn(tx);
      draft.lessons.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      state = draft;
      updatedAtByLesson = draftUpdatedAt;
      return result;
    },
  };

  return {
    store,
    getState: () => structuredClone(state),
    getUpdatedAt: (lessonId: string) => updatedAtByLesson.get(lessonId),
  };
}

test("createLessonOp: creates a draft lesson at the end and rejects duplicate slugs", async () => {
  const { store, getState } = createMemoryStore();

  const created = await createLessonOp(store, "admin-1", { id: "fidel-10", title: "Review set" });
  assert.deepEqual(created, { ok: true, data: { id: "fidel-10" } });

  const after = getState();
  const added = after.lessons.at(-1);
  assert.ok(added, "expected newly created lesson at end of list");
  assert.equal(added.id, "fidel-10");
  assert.equal(added.title, "Review set");
  assert.equal(added.status, "draft");
  assert.equal(added.position, 9);
  assert.deepEqual(added.characterIds, []);

  const dup = await createLessonOp(store, "admin-1", { id: "fidel-01", title: "Duplicate" });
  assert.equal(dup.ok, false);
  assert.match(dup.error, /already exists/i);
});

test("saveLessonOp: updates title, intro video, transcript, characters, romanizations, and audio atomically", async () => {
  const { store, getState } = createMemoryStore();
  const initial = getState();
  const lesson1 = initial.lessons[0];
  assert.ok(lesson1, "expected seeded lesson 1");
  const saveTime = new Date("2026-12-02T12:00:00.000Z");

  const saved = await saveLessonOp(
    store,
    "admin-1",
    {
      id: lesson1.id,
      title: "Ejectives I (Updated)",
      status: "published",
      introVideoUrl: "https://youtu.be/dQw4w9WgXcQ?t=5",
      introTranscript: "Welcome to ejectives.",
      characterIds: lesson1.characterIds,
      characterEdits: [{ id: "ጠ", romanization: "t'e", audioUrl: "audio/te_custom.mp3" }],
      expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
    },
    saveTime,
  );

  assert.deepEqual(saved, {
    ok: true,
    data: { id: "fidel-01", updatedAt: saveTime.toISOString() },
  });

  const after = getState();
  const updated = after.lessons[0];
  assert.ok(updated, "expected updated lesson 1");
  assert.equal(updated.id, "fidel-01");
  assert.equal(updated.title, "Ejectives I (Updated)");
  assert.equal(updated.introVideoId, "dQw4w9WgXcQ");
  assert.equal(updated.introVideoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(updated.introTranscript, "Welcome to ejectives.");
  assert.equal(after.characters["ጠ"]?.romanization, "t'e");
  assert.equal(after.characters["ጠ"]?.audioUrl, "https://media.theabugida.org/audio/te_custom.mp3");
});

test("saveLessonOp: rejects stale save when another admin updated or unpublished the lesson", async () => {
  const { store, getState } = createMemoryStore();
  const lesson9 = getState().lessons.at(-1);
  assert.ok(lesson9, "expected final seeded lesson");
  const unpublishTime = new Date("2026-12-02T10:00:00.000Z");

  const unpublished = await toggleLessonStatusOp(
    store,
    "admin-2",
    { id: lesson9.id, status: "draft", expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString() },
    unpublishTime,
  );
  assert.equal(unpublished.ok, true);

  const staleSave = await saveLessonOp(store, "admin-1", {
    id: lesson9.id,
    title: "Stale tab edit",
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: lesson9.characterIds,
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });

  assert.equal(staleSave.ok, false);
  assert.match(staleSave.error, /modified by another admin/i);
  const current = getState().lessons.find((l) => l.id === lesson9.id);
  assert.ok(current, "expected lesson 9 to remain present");
  assert.equal(current.status, "draft");
  assert.equal(current.title, lesson9.title);
});

test("saveLessonOp: rejects character owned by another lesson and rolls back all changes", async () => {
  const { store, getState } = createMemoryStore();
  const before = getState();
  const lesson1 = before.lessons[0];
  const lesson2 = before.lessons[1];
  assert.ok(lesson1 && lesson2, "expected seeded lessons 1 and 2");
  const stolenChar = lesson2.characterIds[0];
  assert.ok(stolenChar, "expected lesson 2 to have characters");

  const res = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: "Should Not Commit",
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: [...lesson1.characterIds, stolenChar],
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });

  assert.equal(res.ok, false);
  assert.match(res.error, /already taught/i);
  assert.deepEqual(getState(), before);
});

test("saveLessonOp: rolls back if publishing an empty lesson or collapsing sounds below OPTION_COUNT", async () => {
  const { store, getState } = createMemoryStore();
  const before = getState();
  const lesson1 = before.lessons[0];
  assert.ok(lesson1, "expected seeded lesson 1");

  const emptyPublish = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: "Empty Published",
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: [],
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });
  assert.equal(emptyPublish.ok, false);
  assert.ok(emptyPublish.problems?.some((p) => /teaches no characters/i.test(p)));
  assert.deepEqual(getState(), before);

  const collapsedSounds = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: lesson1.title,
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: lesson1.characterIds,
    characterEdits: lesson1.characterIds.map((id) => ({ id, romanization: "same", audioUrl: "" })),
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });
  assert.equal(collapsedSounds.ok, false);
  assert.ok(collapsedSounds.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("saveLessonOp: NFC-normalizes romanizations so canonically equivalent readings cannot bypass validateCourse", async () => {
  const custom = seedContent();
  const firstLesson = custom.lessons[0];
  assert.ok(firstLesson, "expected seeded lesson 1");
  const fourChars = firstLesson.characterIds.slice(0, 4);
  const [c0, c1, c2, c3] = fourChars;
  assert.ok(c0 && c1 && c2 && c3, "expected at least four characters in lesson 1");
  custom.lessons = [{ ...firstLesson, characterIds: fourChars }];
  const { store, getState } = createMemoryStore(custom);
  const before = getState();

  const res = await saveLessonOp(store, "admin-1", {
    id: firstLesson.id,
    title: firstLesson.title,
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: fourChars,
    characterEdits: [
      { id: c0, romanization: "\u0101", audioUrl: "" },
      { id: c1, romanization: "a\u0304", audioUrl: "" },
      { id: c2, romanization: "b", audioUrl: "" },
      { id: c3, romanization: "c", audioUrl: "" },
    ],
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });

  assert.equal(res.ok, false);
  assert.ok(res.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("toggleLessonStatusOp: publishes valid drafts, unpublishes safely, and rolls back invalid transitions", async () => {
  const { store, getState, getUpdatedAt } = createMemoryStore();
  const createdAt = new Date("2026-12-02T00:00:00.000Z");

  await createLessonOp(store, "admin-1", { id: "fidel-draft", title: "Draft Lesson" }, createdAt);
  const badPublish = await toggleLessonStatusOp(store, "admin-1", {
    id: "fidel-draft",
    status: "published",
    expectedUpdatedAt: createdAt.toISOString(),
  });
  assert.equal(badPublish.ok, false);
  assert.ok(badPublish.problems?.some((p) => /teaches no characters/i.test(p)));
  assert.equal(getState().lessons.find((l) => l.id === "fidel-draft")?.status, "draft");

  const unpub = await toggleLessonStatusOp(store, "admin-1", {
    id: "fidel-09",
    status: "draft",
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });
  assert.deepEqual(unpub, { ok: true, data: { id: "fidel-09", status: "draft" } });
  assert.equal(getState().lessons.find((l) => l.id === "fidel-09")?.status, "draft");

  const afterUnpub = getUpdatedAt("fidel-09");
  assert.ok(afterUnpub, "expected updatedAt after unpublishing fidel-09");
  const repub = await toggleLessonStatusOp(store, "admin-1", {
    id: "fidel-09",
    status: "published",
    expectedUpdatedAt: afterUnpub.toISOString(),
  });
  assert.deepEqual(repub, { ok: true, data: { id: "fidel-09", status: "published" } });
  assert.equal(getState().lessons.find((l) => l.id === "fidel-09")?.status, "published");
});

test("toggleLessonStatusOp: rejects publishing an unseen draft revision and advances updatedAt monotonically", async () => {
  const { store, getState, getUpdatedAt } = createMemoryStore();
  const sameMs = new Date("2026-12-03T10:00:00.000Z");

  const unpub = await toggleLessonStatusOp(
    store,
    "admin-1",
    { id: "fidel-09", status: "draft", expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString() },
    sameMs,
  );
  assert.equal(unpub.ok, true);
  const afterUnpub = getUpdatedAt("fidel-09");
  assert.ok(afterUnpub, "expected updatedAt after unpublish");

  // Another admin edits the draft in the same millisecond -> version timestamp still advances strictly
  const l9 = getState().lessons.find((l) => l.id === "fidel-09");
  assert.ok(l9, "expected lesson 9");
  const edited = await saveLessonOp(
    store,
    "admin-2",
    {
      id: l9.id,
      title: "The 6th order (edited)",
      status: "draft",
      introVideoUrl: "",
      introTranscript: "",
      characterIds: l9.characterIds,
      expectedUpdatedAt: afterUnpub.toISOString(),
    },
    sameMs,
  );
  assert.equal(edited.ok, true);
  if (edited.ok) {
    assert.notEqual(edited.data.updatedAt, afterUnpub.toISOString());
  }

  // First admin tries to publish from the stale list snapshot -> rejected
  const stalePublish = await toggleLessonStatusOp(
    store,
    "admin-1",
    { id: "fidel-09", status: "published", expectedUpdatedAt: afterUnpub.toISOString() },
    sameMs,
  );
  assert.equal(stalePublish.ok, false);
  assert.match(stalePublish.error, /modified in another tab/i);
  assert.equal(getState().lessons.find((l) => l.id === "fidel-09")?.status, "draft");
});

test("toggleLessonStatusOp: blocks unpublishing lesson 1 when lesson 2 depends on its sounds", async () => {
  const custom = seedContent();
  const l1 = custom.lessons[0];
  const l2Seed = custom.lessons[1];
  assert.ok(l1 && l2Seed, "expected seeded lessons 1 and 2");
  const l2 = { ...l2Seed, characterIds: l2Seed.characterIds.slice(0, 2) };
  custom.lessons = [l1, l2];
  const { store, getState } = createMemoryStore(custom);
  const before = getState();

  const res = await toggleLessonStatusOp(store, "admin-1", {
    id: l1.id,
    status: "draft",
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });
  assert.equal(res.ok, false);
  assert.ok(res.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("moveLessonOp: swaps positions, validates expected neighbor (including null at edges), and rolls back when reordering breaks distractors", async () => {
  const { store, getState } = createMemoryStore();

  const edge = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "up",
    expectedNeighborId: null,
  });
  assert.deepEqual(edge, { ok: true, data: { moved: false } });

  // Claiming a lesson is at an edge when it actually has a neighbor must be rejected
  const staleEdge = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "down",
    expectedNeighborId: null,
  });
  assert.equal(staleEdge.ok, false);
  assert.match(staleEdge.error, /order changed/i);

  const swapped = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "down",
    expectedNeighborId: "fidel-02",
  });
  assert.deepEqual(swapped, { ok: true, data: { moved: true } });
  assert.deepEqual(
    getState().lessons.slice(0, 2).map((l) => l.id),
    ["fidel-02", "fidel-01"],
  );

  // Stale neighbor guard rejects moves when another tab already reordered the lessons
  const staleMove = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "up",
    expectedNeighborId: "fidel-03",
  });
  assert.equal(staleMove.ok, false);
  assert.match(staleMove.error, /order changed/i);
  assert.deepEqual(
    getState().lessons.slice(0, 2).map((l) => l.id),
    ["fidel-02", "fidel-01"],
  );

  // Moving with an older/equal clock value still advances updatedAt monotonically so stale tokens are never restored
  const moveStore = createMemoryStore();
  const baseTime = new Date(INITIAL_UPDATED_AT);
  const movedBackClock = await moveLessonOp(
    moveStore.store,
    "admin-1",
    { id: "fidel-01", direction: "down", expectedNeighborId: "fidel-02" },
    baseTime,
  );
  assert.deepEqual(movedBackClock, { ok: true, data: { moved: true } });
  const movedUpdatedAt = moveStore.getUpdatedAt("fidel-01");
  assert.ok(movedUpdatedAt && movedUpdatedAt.getTime() > baseTime.getTime());

  const custom = seedContent();
  const l1 = custom.lessons[0];
  const l2Seed = custom.lessons[1];
  assert.ok(l1 && l2Seed, "expected seeded lessons 1 and 2");
  const l2 = { ...l2Seed, characterIds: l2Seed.characterIds.slice(0, 2) };
  custom.lessons = [l1, l2];
  const restricted = createMemoryStore(custom);
  const beforeRestricted = restricted.getState();

  const badMove = await moveLessonOp(restricted.store, "admin-1", {
    id: l2.id,
    direction: "up",
    expectedNeighborId: l1.id,
  });
  assert.equal(badMove.ok, false);
  assert.ok(badMove.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(restricted.getState(), beforeRestricted);
});

test("updateCharactersOp: updates romanizations and audio and rolls back if a published lesson breaks", async () => {
  const { store, getState } = createMemoryStore();

  const ok = await updateCharactersOp(store, {
    edits: [
      { id: "ሀ", romanization: "ha", audioUrl: "audio/ha_new.mp3" },
      { id: "ሁ", romanization: "hu", audioUrl: "" },
    ],
  });
  assert.deepEqual(ok, { ok: true, data: { updated: 2 } });
  assert.equal(getState().characters["ሀ"]?.romanization, "ha");
  assert.equal(getState().characters["ሀ"]?.audioUrl, "https://media.theabugida.org/audio/ha_new.mp3");
  assert.equal(getState().characters["ሁ"]?.audioUrl, null);

  // Partial field updates only touch the edited column so concurrent edits to the other column are preserved
  const partialRom = await updateCharactersOp(store, {
    edits: [{ id: "ሀ", romanization: "hā" }],
  });
  assert.deepEqual(partialRom, { ok: true, data: { updated: 1 } });
  assert.equal(getState().characters["ሀ"]?.romanization, "hā");
  assert.equal(getState().characters["ሀ"]?.audioUrl, "https://media.theabugida.org/audio/ha_new.mp3");

  const partialAudio = await updateCharactersOp(store, {
    edits: [{ id: "ሀ", audioUrl: "audio/ha_v2.mp3" }],
  });
  assert.deepEqual(partialAudio, { ok: true, data: { updated: 1 } });
  assert.equal(getState().characters["ሀ"]?.romanization, "hā");
  assert.equal(getState().characters["ሀ"]?.audioUrl, "https://media.theabugida.org/audio/ha_v2.mp3");

  const before = getState();
  const firstLesson = before.lessons[0];
  assert.ok(firstLesson, "expected seeded lesson 1");
  const bad = await updateCharactersOp(store, {
    edits: firstLesson.characterIds.map((id) => ({ id, romanization: "x", audioUrl: "" })),
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("admin mutations: reject malformed runtime payloads safely without throwing", async () => {
  const { store, getState, getUpdatedAt } = createMemoryStore();
  const lesson1 = getState().lessons[0];
  assert.ok(lesson1, "expected seeded lesson 1");

  const badCreate = await createLessonOp(store, "admin-1", null as unknown as { id: string; title: string });
  assert.equal(badCreate.ok, false);

  const badSave = await saveLessonOp(
    store,
    "admin-1",
    { id: "fidel-01", title: 123, status: "published", introVideoUrl: "", introTranscript: "", characterIds: "bad" } as never,
  );
  assert.equal(badSave.ok, false);

  // Use an otherwise-valid payload (preserving lesson characters) to prove the missing token check itself rejects it,
  // and verify the identical payload succeeds once the current revision token is supplied.
  const validSavePayload = {
    id: lesson1.id,
    title: `${lesson1.title} (Token Check)`,
    status: "published" as const,
    introVideoUrl: "",
    introTranscript: "",
    characterIds: lesson1.characterIds,
  };
  const missingSaveToken = await saveLessonOp(store, "admin-1", validSavePayload as never);
  assert.equal(missingSaveToken.ok, false);
  assert.match(missingSaveToken.error, /invalid lesson payload/i);

  const validSaveControl = await saveLessonOp(store, "admin-1", {
    ...validSavePayload,
    expectedUpdatedAt: INITIAL_UPDATED_AT.toISOString(),
  });
  assert.equal(validSaveControl.ok, true);

  const currentL1UpdatedAt = getUpdatedAt(lesson1.id);
  assert.ok(currentL1UpdatedAt, "expected updatedAt for lesson 1");
  const badToggle = await toggleLessonStatusOp(store, "admin-1", {
    id: lesson1.id,
    status: "archived",
    expectedUpdatedAt: currentL1UpdatedAt.toISOString(),
  } as never);
  assert.equal(badToggle.ok, false);
  assert.match(badToggle.error, /draft or published/i);

  const missingToggleToken = await toggleLessonStatusOp(
    store,
    "admin-1",
    { id: "fidel-09", status: "draft" } as never,
  );
  assert.equal(missingToggleToken.ok, false);

  const badMove = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "sideways",
    expectedNeighborId: "fidel-02",
  } as never);
  assert.equal(badMove.ok, false);

  const missingMoveNeighbor = await moveLessonOp(store, "admin-1", {
    id: "fidel-01",
    direction: "down",
  } as never);
  assert.equal(missingMoveNeighbor.ok, false);
  assert.match(missingMoveNeighbor.error, /expected neighbor/i);

  const badChars = await updateCharactersOp(store, { edits: [null] } as never);
  assert.equal(badChars.ok, false);
});
