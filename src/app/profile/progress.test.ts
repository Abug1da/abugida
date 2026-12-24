import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildProfileProgress,
  formatBestScore,
  loadProfileView,
  type LessonResultInput,
  type ProfileLessonInput,
} from "./progress.ts";

const SAMPLE_LESSONS: ProfileLessonInput[] = [
  { id: "lesson-3", position: 3, title: "Third lesson", status: "published" },
  { id: "lesson-1", position: 1, title: "First lesson", status: "published" },
  { id: "lesson-draft", position: 2, title: "Unpublished draft", status: "draft" },
  { id: "lesson-2", position: 2, title: "Second lesson", status: "published" },
  { id: "lesson-4", position: 4, title: "Fourth lesson", status: "published" },
];

test("buildProfileProgress: maps complete, failed attempt, and unattempted lessons in order", () => {
  const results: LessonResultInput[] = [
    {
      lessonId: "lesson-1",
      bestScore: 0.857,
      attempts: 2,
      completedAt: new Date("2026-12-01T12:00:00Z"),
    },
    {
      lessonId: "lesson-2",
      bestScore: 0.5,
      attempts: 3,
      completedAt: null,
    },
    {
      lessonId: "lesson-draft",
      bestScore: 1,
      attempts: 1,
      completedAt: new Date("2026-12-02T12:00:00Z"),
    },
    {
      lessonId: "removed-lesson",
      bestScore: 0.9,
      attempts: 1,
      completedAt: new Date("2026-12-03T12:00:00Z"),
    },
  ];

  const summary = buildProfileProgress(SAMPLE_LESSONS, results);

  assert.equal(summary.completedCount, 1);
  assert.equal(summary.remainingCount, 3);
  assert.equal(summary.totalCount, 4);
  assert.equal(summary.completionPercent, 25);
  assert.equal(summary.nextLessonId, "lesson-2");

  assert.deepEqual(summary.lessons, [
    {
      id: "lesson-1",
      number: 1,
      title: "First lesson",
      complete: true,
      statusLabel: "Complete",
      unlocked: true,
      bestScorePercent: 86,
      attempts: 2,
    },
    {
      id: "lesson-2",
      number: 2,
      title: "Second lesson",
      complete: false,
      statusLabel: "Not yet",
      unlocked: true,
      bestScorePercent: 50,
      attempts: 3,
    },
    {
      id: "lesson-3",
      number: 3,
      title: "Third lesson",
      complete: false,
      statusLabel: "Not yet",
      unlocked: false,
      bestScorePercent: null,
      attempts: 0,
    },
    {
      id: "lesson-4",
      number: 4,
      title: "Fourth lesson",
      complete: false,
      statusLabel: "Not yet",
      unlocked: false,
      bestScorePercent: null,
      attempts: 0,
    },
  ]);
});

test("buildProfileProgress: preserves a 0% best score when attempted and hides score when attempts is 0", () => {
  const lessons: ProfileLessonInput[] = [
    { id: "a", position: 1, title: "Lesson A", status: "published" },
    { id: "b", position: 1, title: "Lesson B", status: "published" },
  ];
  const results: LessonResultInput[] = [
    { lessonId: "a", bestScore: 0, attempts: 1, completedAt: null },
    { lessonId: "b", bestScore: 0, attempts: 0, completedAt: null },
  ];

  const summary = buildProfileProgress(lessons, results);

  const [lessonA, lessonB] = summary.lessons;
  assert.ok(lessonA);
  assert.ok(lessonB);

  assert.equal(lessonA.id, "a");
  assert.equal(lessonA.complete, false);
  assert.equal(lessonA.statusLabel, "Not yet");
  assert.equal(lessonA.bestScorePercent, 0);
  assert.equal(formatBestScore(lessonA.bestScorePercent), "0%");
  assert.equal(lessonA.attempts, 1);

  assert.equal(lessonB.id, "b");
  assert.equal(lessonB.bestScorePercent, null);
  assert.equal(formatBestScore(lessonB.bestScorePercent), "—");
  assert.equal(lessonB.attempts, 0);
});

test("buildProfileProgress: a best score that just missed the pass mark stays below it", () => {
  const { lessons } = buildProfileProgress(
    [{ id: "a", position: 1, title: "Lesson A", status: "published" }],
    [{ lessonId: "a", bestScore: 0.6969697, attempts: 1, completedAt: null }], // 23 of 33, as the database stores it
  );
  assert.equal(lessons[0]?.bestScorePercent, 69);
  assert.equal(lessons[0]?.statusLabel, "Not yet");
});

test("buildProfileProgress: handles all lessons complete and empty course cleanly", () => {
  const lessons: ProfileLessonInput[] = [
    { id: "l1", position: 1, title: "One", status: "published" },
    { id: "l2", position: 2, title: "Two", status: "published" },
  ];
  const results: LessonResultInput[] = [
    { lessonId: "l1", bestScore: 1, attempts: 1, completedAt: new Date("2026-12-01T00:00:00Z") },
    { lessonId: "l2", bestScore: 0.7, attempts: 4, completedAt: new Date("2026-12-02T00:00:00Z") },
  ];

  const completeSummary = buildProfileProgress(lessons, results);
  assert.equal(completeSummary.completedCount, 2);
  assert.equal(completeSummary.remainingCount, 0);
  assert.equal(completeSummary.completionPercent, 100);
  assert.equal(completeSummary.nextLessonId, null);

  const emptySummary = buildProfileProgress([], []);
  assert.equal(emptySummary.completedCount, 0);
  assert.equal(emptySummary.remainingCount, 0);
  assert.equal(emptySummary.totalCount, 0);
  assert.equal(emptySummary.completionPercent, 0);
  assert.equal(emptySummary.nextLessonId, null);
  assert.deepEqual(emptySummary.lessons, []);
});

test("formatBestScore: formats percentages and dash fallback", () => {
  assert.equal(formatBestScore(null), "—");
  assert.equal(formatBestScore(0), "0%");
  assert.equal(formatBestScore(70), "70%");
  assert.equal(formatBestScore(100), "100%");
});

test("loadProfileView: redirects logged-out visitors to /login without loading lessons or results", async () => {
  class RedirectSignal extends Error {
    readonly url: string;
    constructor(url: string) {
      super(`NEXT_REDIRECT:${url}`);
      this.url = url;
    }
  }

  let queriedLessons = false;
  let queriedResults = false;

  await assert.rejects(
    () =>
      loadProfileView({
        getViewer: async () => null,
        loadLessons: async () => {
          queriedLessons = true;
          return [];
        },
        loadResults: async () => {
          queriedResults = true;
          return [];
        },
        redirect: (url: string): never => {
          throw new RedirectSignal(url);
        },
      }),
    (error: unknown) => error instanceof RedirectSignal && error.url === "/login",
  );

  assert.equal(queriedLessons, false);
  assert.equal(queriedResults, false);
});

test("loadProfileView: loads lessons and results for a signed-in learner", async () => {
  const viewer = { id: "user-1", email: "learner@example.com", isAdmin: false };
  let requestedUserId: string | null = null;

  const data = await loadProfileView({
    getViewer: async () => viewer,
    loadLessons: async () => [{ id: "l1", position: 1, title: "Lesson 1", status: "published" }],
    loadResults: async (userId) => {
      requestedUserId = userId;
      return [{ lessonId: "l1", bestScore: 0.9, attempts: 1, completedAt: new Date("2026-12-01T00:00:00Z") }];
    },
    redirect: (url: string): never => {
      throw new Error(`Unexpected redirect to ${url}`);
    },
  });

  assert.equal(requestedUserId, "user-1");
  assert.deepEqual(data.viewer, viewer);
  assert.equal(data.progress.completedCount, 1);
  const [firstLesson] = data.progress.lessons;
  assert.ok(firstLesson);
  assert.equal(firstLesson.statusLabel, "Complete");
  assert.equal(firstLesson.bestScorePercent, 90);
});
