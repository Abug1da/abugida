import assert from "node:assert/strict";
import { test } from "node:test";
import { createSession, type TestSessionState } from "./engine.ts";
import { seedContent } from "./seed/index.ts";
import { executeStartTest, resolveLessonAccess } from "./test-start.ts";
import { romanizationsFor } from "./view.ts";

function buildOpenState(lessonIndex: number): { lessonId: string; state: TestSessionState } {
  const content = seedContent();
  const lesson = content.lessons[lessonIndex];
  assert.ok(lesson, `expected seeded lesson at index ${lessonIndex}`);
  const session = createSession(content, lesson, {}, () => 0.25);
  return {
    lessonId: lesson.id,
    state: {
      session,
      step: 1,
      romanizations: romanizationsFor(session.queue, content),
    },
  };
}

test("executeStartTest: aborts confirmed replacement with conflict and keeps old session if destination was unpublished", async () => {
  const content = seedContent();
  const l1 = content.lessons[0];
  const l2 = content.lessons[1];
  assert.ok(l1 && l2, "expected seeded lessons 1 and 2");

  // Destination lesson 2 was unpublished by an admin before the transaction ran
  l2.status = "draft";

  const open = buildOpenState(0);
  let replaced = false;

  const outcome = await executeStartTest(
    {
      loadContent: async () => content,
      loadCompleted: async () => new Set([l1.id]),
      loadOpenSession: async () => ({ id: "sess-old", lessonId: open.lessonId, state: open.state }),
      loadProgress: async () => ({}),
      replaceOpenSession: async () => {
        replaced = true;
      },
    },
    {
      viewer: { id: "learner-1", isAdmin: false },
      lessonId: l2.id,
      restart: false,
      replaceToken: "tok:sess-old",
      replacementTokenFor: (sid) => `tok:${sid}`,
      newSessionId: () => "sess-new",
      rand: () => 0.5,
    },
  );

  assert.equal(replaced, false, "old open test session must not be deleted or replaced");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.reason, "conflict");
  }
});

test("executeStartTest: aborts confirmed replacement with conflict and keeps old session if destination became locked", async () => {
  const content = seedContent();
  const l1 = content.lessons[0];
  const l2 = content.lessons[1];
  const l3 = content.lessons[2];
  assert.ok(l1 && l2 && l3, "expected seeded lessons 1, 2, and 3");

  // Learner completed l1, so l2 is available, while l3 is locked (e.g. after reordering or inserting an unfinished lesson)
  const open = buildOpenState(0);
  let replaced = false;

  const outcome = await executeStartTest(
    {
      loadContent: async () => content,
      loadCompleted: async () => new Set([l1.id]),
      loadOpenSession: async () => ({ id: "sess-old", lessonId: open.lessonId, state: open.state }),
      loadProgress: async () => ({}),
      replaceOpenSession: async () => {
        replaced = true;
      },
    },
    {
      viewer: { id: "learner-1", isAdmin: false },
      lessonId: l3.id,
      restart: false,
      replaceToken: "tok:sess-old",
      replacementTokenFor: (sid) => `tok:${sid}`,
      newSessionId: () => "sess-new",
      rand: () => 0.5,
    },
  );

  assert.equal(replaced, false, "old open test session must remain intact when destination is locked");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.reason, "conflict");
  }
});

test("executeStartTest: aborts confirmed same-lesson restart with conflict if lesson became unpublished", async () => {
  const content = seedContent();
  const l1 = content.lessons[0];
  assert.ok(l1, "expected seeded lesson 1");
  l1.status = "draft";

  const open = buildOpenState(0);
  let replaced = false;

  const outcome = await executeStartTest(
    {
      loadContent: async () => content,
      loadCompleted: async () => new Set(),
      loadOpenSession: async () => ({ id: "sess-old", lessonId: open.lessonId, state: open.state }),
      loadProgress: async () => ({}),
      replaceOpenSession: async () => {
        replaced = true;
      },
    },
    {
      viewer: { id: "admin-1", isAdmin: true },
      lessonId: l1.id,
      restart: true,
      expectedSessionId: "sess-old",
      replacementTokenFor: (sid) => `tok:${sid}`,
      newSessionId: () => "sess-new",
      rand: () => 0.5,
    },
  );

  assert.equal(replaced, false, "restart must not discard old session when lesson is now draft/preview");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.reason, "conflict");
  }
});

test("executeStartTest: replaces old session when destination remains published and unlocked inside transaction", async () => {
  const content = seedContent();
  const l1 = content.lessons[0];
  const l2 = content.lessons[1];
  assert.ok(l1 && l2, "expected seeded lessons 1 and 2");

  const open = buildOpenState(0);
  let storedLessonId: string | null = null;
  let storedSessionId: string | null = null;

  const outcome = await executeStartTest(
    {
      loadContent: async () => content,
      loadCompleted: async () => new Set([l1.id]),
      loadOpenSession: async () => ({ id: "sess-old", lessonId: open.lessonId, state: open.state }),
      loadProgress: async () => ({}),
      replaceOpenSession: async (next) => {
        storedLessonId = next.lessonId;
        storedSessionId = next.id;
      },
    },
    {
      viewer: { id: "learner-1", isAdmin: false },
      lessonId: l2.id,
      restart: false,
      replaceToken: "tok:sess-old",
      replacementTokenFor: (sid) => `tok:${sid}`,
      newSessionId: () => "sess-new",
      rand: () => 0.5,
    },
  );

  assert.equal(outcome.ok, true);
  if (outcome.ok) {
    assert.equal(outcome.sessionId, "sess-new");
    assert.equal(outcome.resumed, false);
    assert.equal(outcome.step, 0);
  }
  assert.equal(storedLessonId, l2.id);
  assert.equal(storedSessionId, "sess-new");
});

test("resolveLessonAccess: ignores Object.prototype keys like constructor for draft lessons", () => {
  const content = seedContent();
  content.lessons.push({
    id: "constructor",
    position: content.lessons.length,
    title: "Secret Draft",
    status: "draft",
    characterIds: [],
    introVideoId: null,
    introVideoUrl: null,
    introTranscript: null,
  });

  const learnerAccess = resolveLessonAccess({ isAdmin: false }, "constructor", content, new Set());
  assert.deepEqual(learnerAccess, { ok: false, reason: "missing" });

  const adminAccess = resolveLessonAccess({ isAdmin: true }, "constructor", content, new Set());
  assert.equal(adminAccess.ok, true);
  if (adminAccess.ok) {
    assert.equal(adminAccess.status, "preview");
  }
});
