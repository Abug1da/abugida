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

/** Transactional in-memory store that snapshots state and rolls back whenever a callback throws. */
function createMemoryStore(initial: Content = seedContent()): { store: FidelAdminStore; getState: () => Content } {
  let state: Content = structuredClone(initial);

  const store: FidelAdminStore = {
    async transaction(fn) {
      const draft: Content = structuredClone(state);

      const tx: FidelAdminTx = {
        async loadContent() {
          const cloned = structuredClone(draft);
          cloned.lessons.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
          return cloned;
        },
        async findLesson(lessonId) {
          const found = draft.lessons.find((l) => l.id === lessonId);
          return found ? { id: found.id, module: "fidel", status: found.status } : null;
        },
        async listLessonPositions() {
          return [...draft.lessons]
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
            .map((l) => ({ id: l.id, position: l.position }));
        },
        async insertLesson({ id, position, title }) {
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
        },
        async updateLesson({ id, title, status, introVideoId, introVideoUrl, introTranscript }) {
          const found = draft.lessons.find((l) => l.id === id);
          if (!found) return;
          found.title = title;
          found.status = status;
          found.introVideoId = introVideoId;
          found.introVideoUrl = introVideoUrl;
          found.introTranscript = introTranscript;
        },
        async updateLessonStatus({ id, status }) {
          const found = draft.lessons.find((l) => l.id === id);
          if (found) found.status = status;
        },
        async updateLessonPositions(updates) {
          for (const u of updates) {
            const found = draft.lessons.find((l) => l.id === u.id);
            if (found) found.position = u.position;
          }
        },
        async replaceLessonCharacters(lessonId, characterIds) {
          const found = draft.lessons.find((l) => l.id === lessonId);
          if (found) found.characterIds = [...characterIds];
        },
        async updateCharacter({ id, romanization, audioUrl }) {
          const ch = draft.characters[id];
          if (!ch) return false;
          ch.romanization = romanization;
          ch.audioUrl = audioUrl;
          return true;
        },
      };

      const result = await fn(tx);
      draft.lessons.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      state = draft;
      return result;
    },
  };

  return { store, getState: () => structuredClone(state) };
}

test("createLessonOp: creates a draft lesson at the end and rejects duplicate slugs", async () => {
  const { store, getState } = createMemoryStore();

  const created = await createLessonOp(store, "admin-1", { id: "fidel-10", title: "Review set" });
  assert.deepEqual(created, { ok: true, data: { id: "fidel-10" } });

  const after = getState();
  const added = after.lessons.at(-1)!;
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

  const saved = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: "Ejectives I (Updated)",
    status: "published",
    introVideoUrl: "https://youtu.be/dQw4w9WgXcQ?t=5",
    introTranscript: "Welcome to ejectives.",
    characterIds: lesson1.characterIds,
    characterEdits: [
      { id: "ጠ", romanization: "t'e", audioUrl: "audio/te_custom.mp3" },
    ],
  });

  assert.deepEqual(saved, { ok: true, data: { id: "fidel-01" } });

  const after = getState();
  const updated = after.lessons[0];
  assert.equal(updated.id, "fidel-01");
  assert.equal(updated.title, "Ejectives I (Updated)");
  assert.equal(updated.introVideoId, "dQw4w9WgXcQ");
  assert.equal(updated.introVideoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(updated.introTranscript, "Welcome to ejectives.");
  assert.equal(after.characters["ጠ"].romanization, "t'e");
  assert.equal(after.characters["ጠ"].audioUrl, "https://media.theabugida.org/audio/te_custom.mp3");
});

test("saveLessonOp: rejects character owned by another lesson and rolls back all changes", async () => {
  const { store, getState } = createMemoryStore();
  const before = getState();
  const lesson1 = before.lessons[0];
  const stolenChar = before.lessons[1].characterIds[0];

  const res = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: "Should Not Commit",
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: [...lesson1.characterIds, stolenChar],
  });

  assert.equal(res.ok, false);
  assert.match(res.error, /already taught/i);
  assert.deepEqual(getState(), before);
});

test("saveLessonOp: rolls back if publishing an empty lesson or collapsing sounds below OPTION_COUNT", async () => {
  const { store, getState } = createMemoryStore();
  const before = getState();
  const lesson1 = before.lessons[0];

  const emptyPublish = await saveLessonOp(store, "admin-1", {
    id: lesson1.id,
    title: "Empty Published",
    status: "published",
    introVideoUrl: "",
    introTranscript: "",
    characterIds: [],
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
  });
  assert.equal(collapsedSounds.ok, false);
  assert.ok(collapsedSounds.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("toggleLessonStatusOp: publishes valid drafts, unpublishes safely, and rolls back invalid transitions", async () => {
  const { store, getState } = createMemoryStore();

  // Create empty draft and try to publish -> must fail and stay draft
  await createLessonOp(store, "admin-1", { id: "fidel-draft", title: "Draft Lesson" });
  const badPublish = await toggleLessonStatusOp(store, "admin-1", { id: "fidel-draft", status: "published" });
  assert.equal(badPublish.ok, false);
  assert.ok(badPublish.problems?.some((p) => /teaches no characters/i.test(p)));
  assert.equal(getState().lessons.find((l) => l.id === "fidel-draft")?.status, "draft");

  // Unpublish last published lesson -> valid
  const unpub = await toggleLessonStatusOp(store, "admin-1", { id: "fidel-09", status: "draft" });
  assert.deepEqual(unpub, { ok: true, data: { id: "fidel-09", status: "draft" } });
  assert.equal(getState().lessons.find((l) => l.id === "fidel-09")?.status, "draft");

  // Republish it -> valid
  const repub = await toggleLessonStatusOp(store, "admin-1", { id: "fidel-09", status: "published" });
  assert.deepEqual(repub, { ok: true, data: { id: "fidel-09", status: "published" } });
  assert.equal(getState().lessons.find((l) => l.id === "fidel-09")?.status, "published");
});

test("toggleLessonStatusOp: blocks unpublishing lesson 1 when lesson 2 depends on its sounds", async () => {
  const custom = seedContent();
  // Keep only 2 lessons where lesson 2 only has 2 distinct sounds of its own, relying on lesson 1 for distractors
  const l1 = custom.lessons[0];
  const l2 = { ...custom.lessons[1], characterIds: custom.lessons[1].characterIds.slice(0, 2) };
  custom.lessons = [l1, l2];
  const { store, getState } = createMemoryStore(custom);
  const before = getState();

  const res = await toggleLessonStatusOp(store, "admin-1", { id: l1.id, status: "draft" });
  assert.equal(res.ok, false);
  assert.ok(res.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("moveLessonOp: swaps positions, no-ops at edges, and rolls back when reordering breaks distractors", async () => {
  const { store, getState } = createMemoryStore();

  const edge = await moveLessonOp(store, "admin-1", { id: "fidel-01", direction: "up" });
  assert.deepEqual(edge, { ok: true, data: { moved: false } });

  const swapped = await moveLessonOp(store, "admin-1", { id: "fidel-01", direction: "down" });
  assert.deepEqual(swapped, { ok: true, data: { moved: true } });
  assert.deepEqual(
    getState().lessons.slice(0, 2).map((l) => l.id),
    ["fidel-02", "fidel-01"],
  );

  // Build a course where moving lesson 2 before lesson 1 breaks lesson 2's distractor pool
  const custom = seedContent();
  const l1 = custom.lessons[0];
  const l2 = { ...custom.lessons[1], characterIds: custom.lessons[1].characterIds.slice(0, 2) };
  custom.lessons = [l1, l2];
  const restricted = createMemoryStore(custom);
  const beforeRestricted = restricted.getState();

  const badMove = await moveLessonOp(restricted.store, "admin-1", { id: l2.id, direction: "up" });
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
  assert.equal(getState().characters["ሀ"].romanization, "ha");
  assert.equal(getState().characters["ሀ"].audioUrl, "https://media.theabugida.org/audio/ha_new.mp3");
  assert.equal(getState().characters["ሁ"].audioUrl, null);

  const before = getState();
  const lesson1Chars = before.lessons[0].characterIds;
  const bad = await updateCharactersOp(store, {
    edits: lesson1Chars.map((id) => ({ id, romanization: "x", audioUrl: "" })),
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems?.some((p) => /needs at least 3 other sounds/i.test(p)));
  assert.deepEqual(getState(), before);
});

test("admin mutations: reject malformed runtime payloads safely without throwing", async () => {
  const { store } = createMemoryStore();

  const badCreate = await createLessonOp(store, "admin-1", null as unknown as { id: string; title: string });
  assert.equal(badCreate.ok, false);

  const badSave = await saveLessonOp(
    store,
    "admin-1",
    { id: "fidel-01", title: 123, status: "published", introVideoUrl: "", introTranscript: "", characterIds: "bad" } as never,
  );
  assert.equal(badSave.ok, false);

  const badToggle = await toggleLessonStatusOp(store, "admin-1", { id: "fidel-01", status: "archived" } as never);
  assert.equal(badToggle.ok, false);

  const badMove = await moveLessonOp(store, "admin-1", { id: "fidel-01", direction: "sideways" } as never);
  assert.equal(badMove.ok, false);

  const badChars = await updateCharactersOp(store, { edits: [null] } as never);
  assert.equal(badChars.ok, false);
});
