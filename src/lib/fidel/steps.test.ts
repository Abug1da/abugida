import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getInitialLessonStep,
  getLessonSteps,
  getNextLessonStep,
  resolveLessonIntro,
  resolveLessonStep,
  type LessonStep,
} from "./steps.ts";

test("getLessonSteps: includes Intro before Learn only when a lesson has an intro video", () => {
  assert.deepEqual(
    getLessonSteps(true).map((s) => s.id),
    ["intro", "learn", "practice", "test"],
  );
  assert.deepEqual(
    getLessonSteps(true).map((s) => s.label),
    ["Intro", "Learn", "Practice", "Test"],
  );

  assert.deepEqual(
    getLessonSteps(false).map((s) => s.id),
    ["learn", "practice", "test"],
  );
  assert.deepEqual(
    getLessonSteps(false).map((s) => s.label),
    ["Learn", "Practice", "Test"],
  );
});

test("getInitialLessonStep: starts at Intro when available, Learn without video, and Test when resuming", () => {
  // Fresh start
  assert.equal(getInitialLessonStep({ hasIntro: true, hasOpenTest: false }), "intro");
  assert.equal(getInitialLessonStep({ hasIntro: false, hasOpenTest: false }), "learn");

  // Mid-lesson resume must never land on Intro (or Learn) when an open test exists
  assert.equal(getInitialLessonStep({ hasIntro: true, hasOpenTest: true }), "test");
  assert.equal(getInitialLessonStep({ hasIntro: false, hasOpenTest: true }), "test");

  // Preview never resumes a recorded test
  assert.equal(getInitialLessonStep({ hasIntro: true, hasOpenTest: true, preview: true }), "intro");
  assert.equal(getInitialLessonStep({ hasIntro: false, hasOpenTest: true, preview: true }), "learn");
});

test("getNextLessonStep: walks the full step order end to end", () => {
  const walk = (hasIntro: boolean): LessonStep[] => {
    const visited: LessonStep[] = [];
    let current: LessonStep | null = getInitialLessonStep({ hasIntro, hasOpenTest: false });
    while (current) {
      visited.push(current);
      current = getNextLessonStep(current, hasIntro);
    }
    return visited;
  };

  assert.deepEqual(walk(true), ["intro", "learn", "practice", "test"]);
  assert.deepEqual(walk(false), ["learn", "practice", "test"]);
  assert.equal(getNextLessonStep("intro", false), null);
  assert.equal(getNextLessonStep("test", true), null);
  assert.equal(getNextLessonStep("test", false), null);
});

test("resolveLessonStep: falls back to Learn if Intro is requested on a lesson without one", () => {
  assert.equal(resolveLessonStep("intro", true), "intro");
  assert.equal(resolveLessonStep("learn", true), "learn");
  assert.equal(resolveLessonStep("practice", true), "practice");
  assert.equal(resolveLessonStep("test", true), "test");

  assert.equal(resolveLessonStep("intro", false), "learn");
  assert.equal(resolveLessonStep("learn", false), "learn");
  assert.equal(resolveLessonStep("practice", false), "practice");
  assert.equal(resolveLessonStep("test", false), "test");
});

test("resolveLessonIntro: accepts only validated media.theabugida.org URLs and optional transcript", () => {
  assert.deepEqual(
    resolveLessonIntro({
      introVideoUrl: "https://media.theabugida.org/video/fidel-01.mp4",
      introTranscript: "  Welcome to lesson 1.\n\nWatch how each vowel changes the shape.  ",
    }),
    {
      videoUrl: "https://media.theabugida.org/video/fidel-01.mp4",
      transcript: "Welcome to lesson 1.\n\nWatch how each vowel changes the shape.",
    },
  );

  assert.deepEqual(
    resolveLessonIntro({
      introVideoUrl: "  HTTPS://MEDIA.THEABUGIDA.ORG/video/fidel-02.webm  ",
      introTranscript: "   \n  ",
    }),
    {
      videoUrl: "https://media.theabugida.org/video/fidel-02.webm",
      transcript: null,
    },
  );

  // Transcript alone without a video does not enable the Intro step
  assert.equal(
    resolveLessonIntro({
      introVideoUrl: null,
      introTranscript: "Some notes without a video.",
    }),
    null,
  );

  // Any non-media.theabugida.org, non-HTTPS, or malformed URL is rejected
  for (const bad of [
    "",
    "   ",
    "video/fidel-01.mp4",
    "http://media.theabugida.org/video/fidel-01.mp4",
    "https://media.theabugida.org/",
    "https://media.theabugida.org/video/../secret.mp4",
    "https://media.theabugida.org/video/%2e%2e/secret.mp4",
    "https://media.theabugida.org/video/fidel-01.mp4?token=abc",
    "https://media.theabugida.org/video/fidel-01.mp4#t=5",
    "https://media.theabugida.org:8443/video/fidel-01.mp4",
    "https://media.theabugida.org.evil.com/video/fidel-01.mp4",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://vimeo.com/123456789",
    "https://evil.example.com/video.mp4",
    "javascript:alert(1)",
    "data:video/mp4;base64,AAAA",
    `https://media.theabugida.org/video/${"a".repeat(500)}.mp4`,
  ]) {
    assert.equal(
      resolveLessonIntro({ introVideoUrl: bad, introTranscript: "Transcript" }),
      null,
      `expected intro URL "${bad}" to be rejected`,
    );
  }
});
