import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasLaterCompletedLesson,
  hasLaterPublishedLesson,
  MEDIA_ORIGIN,
  normalizeAudioUrl,
  normalizeIntroTranscript,
  normalizeIntroVideo,
  normalizeLessonSlug,
  normalizeLessonTitle,
  normalizeRomanization,
  orderLessonCharacters,
  resolveIntroVideoUrl,
  slugifyTitle,
} from "./admin-validation.ts";
import { seedContent } from "./seed/index.ts";

test("normalizeLessonSlug: accepts lowercase hyphenated slugs and rejects invalid formats", () => {
  assert.deepEqual(normalizeLessonSlug("  Fidel-10  "), { ok: true, value: "fidel-10" });
  assert.deepEqual(normalizeLessonSlug("ab"), { ok: true, value: "ab" });

  for (const bad of ["", "a", "fidel_10", "fidel--10", "-fidel", "fidel-", "fidel 10", "../admin", "a".repeat(65), "constructor", "prototype"]) {
    const res = normalizeLessonSlug(bad);
    assert.equal(res.ok, false, `expected slug "${bad}" to be rejected`);
  }
});

test("slugifyTitle: converts lesson titles into URL-safe slugs and trims trailing hyphens after truncation", () => {
  assert.equal(slugifyTitle("Ejectives I"), "ejectives-i");
  assert.equal(slugifyTitle("Glottal (ጉሮሮ)"), "glottal");
  assert.equal(slugifyTitle("  The 6th Order!  "), "the-6th-order");

  const truncatedWithBoundary = slugifyTitle(`${"a".repeat(63)} b`);
  assert.equal(truncatedWithBoundary, "a".repeat(63));
  assert.equal(normalizeLessonSlug(truncatedWithBoundary).ok, true);

  const exact64 = slugifyTitle("a".repeat(64));
  assert.equal(exact64, "a".repeat(64));
  assert.equal(normalizeLessonSlug(exact64).ok, true);

  const reserved = slugifyTitle("Prototype");
  assert.equal(reserved, "prototype-lesson");
  assert.equal(normalizeLessonSlug(reserved).ok, true);
});

test("normalizeLessonTitle & normalizeRomanization: trim, NFC-normalize, reject NUL/blank-only, and enforce bounds", () => {
  assert.deepEqual(normalizeLessonTitle("  Ejectives I  "), { ok: true, value: "Ejectives I" });
  assert.equal(normalizeLessonTitle("   ").ok, false);
  const nulTitle = normalizeLessonTitle("Ejectives\0I");
  assert.equal(nulTitle.ok, false);
  assert.match(nulTitle.error, /NUL/i);
  assert.equal(normalizeLessonTitle("x".repeat(121)).ok, false);

  assert.deepEqual(normalizeRomanization("  t’e  "), { ok: true, value: "t’e" });
  assert.deepEqual(normalizeRomanization("a\u0304"), { ok: true, value: "\u0101" });
  assert.deepEqual(normalizeRomanization("t\u02BCe"), { ok: true, value: "t\u02BCe" });
  assert.deepEqual(normalizeRomanization("t\u0323a"), { ok: true, value: "\u1E6Da" });
  assert.deepEqual(normalizeRomanization("t\u032Aa"), { ok: true, value: "t\u032Aa" });
  assert.deepEqual(normalizeRomanization("\u0259"), { ok: true, value: "\u0259" });
  assert.deepEqual(normalizeRomanization("t\u0361\u0283a"), { ok: true, value: "t\u0361\u0283a" });
  assert.equal(normalizeRomanization("  ").ok, false);
  assert.equal(normalizeRomanization("\u200B").ok, false);
  assert.equal(normalizeRomanization("a\u200Bb").ok, false);
  assert.equal(normalizeRomanization("\u2800").ok, false);
  assert.equal(normalizeRomanization("a\u2800").ok, false);
  assert.equal(normalizeRomanization("\u3164").ok, false);
  assert.equal(normalizeRomanization("\u0301").ok, false);
  assert.equal(normalizeRomanization("x".repeat(33)).ok, false);
});

test("normalizeAudioUrl: accepts blank, media.theabugida.org URLs, and R2 keys; rejects unsafe or foreign URLs", () => {
  assert.deepEqual(normalizeAudioUrl("   "), { ok: true, value: null });
  assert.deepEqual(normalizeAudioUrl("https://media.theabugida.org/audio/ha_ydfwnt.mp3"), {
    ok: true,
    value: `${MEDIA_ORIGIN}/audio/ha_ydfwnt.mp3`,
  });
  assert.deepEqual(normalizeAudioUrl("audio/ha_ydfwnt.mp3"), {
    ok: true,
    value: `${MEDIA_ORIGIN}/audio/ha_ydfwnt.mp3`,
  });
  assert.deepEqual(normalizeAudioUrl("/audio/ha_ydfwnt.mp3"), {
    ok: true,
    value: `${MEDIA_ORIGIN}/audio/ha_ydfwnt.mp3`,
  });

  for (const bad of [
    "http://media.theabugida.org/audio/ha.mp3",
    "https://evil.example.com/audio/ha.mp3",
    "https://res.cloudinary.com/dc6jadrue/video/upload/v1/ha.mp3",
    "https://media.theabugida.org/",
    "https://media.theabugida.org/audio/../secret.mp3",
    "https://media.theabugida.org/audio/%2e%2e/secret.mp3",
    "https://media.theabugida.org/audio/ha.mp3?foo=bar",
    "https://user:pass@media.theabugida.org/audio/ha.mp3",
    "javascript:alert(1)",
    "data:audio/mp3;base64,AAAA",
    "not a valid audio key",
    "../secret.mp3",
    `audio/${"a".repeat(495)}.mp3`,
  ]) {
    const res = normalizeAudioUrl(bad);
    assert.equal(res.ok, false, `expected audio URL "${bad}" to be rejected`);
  }

  // Every accepted R2 key must round-trip cleanly through normalizeAudioUrl as a canonical URL.
  const maxKey = `audio/${"a".repeat(512 - MEDIA_ORIGIN.length - "/audio/.mp3".length)}.mp3`;
  const expectedAudioUrl = `${MEDIA_ORIGIN}/${maxKey}`;
  const accepted = normalizeAudioUrl(maxKey);
  assert.deepEqual(accepted, { ok: true, value: expectedAudioUrl });
  assert.deepEqual(normalizeAudioUrl(expectedAudioUrl), accepted);
});

test("normalizeIntroVideo: accepts blank, media.theabugida.org video URLs, and R2 keys; rejects YouTube, Vimeo, and unsafe URLs", () => {
  assert.deepEqual(normalizeIntroVideo(""), {
    ok: true,
    value: { introVideoId: null, introVideoUrl: null },
  });

  assert.deepEqual(normalizeIntroVideo("https://media.theabugida.org/video/fidel-01.mp4"), {
    ok: true,
    value: { introVideoId: null, introVideoUrl: "https://media.theabugida.org/video/fidel-01.mp4" },
  });
  assert.deepEqual(normalizeIntroVideo("video/fidel-01.mp4"), {
    ok: true,
    value: { introVideoId: null, introVideoUrl: "https://media.theabugida.org/video/fidel-01.mp4" },
  });
  assert.deepEqual(normalizeIntroVideo("/video/fidel-01.webm"), {
    ok: true,
    value: { introVideoId: null, introVideoUrl: "https://media.theabugida.org/video/fidel-01.webm" },
  });

  assert.equal(
    resolveIntroVideoUrl("https://media.theabugida.org/video/fidel-01.mp4"),
    "https://media.theabugida.org/video/fidel-01.mp4",
  );
  assert.equal(resolveIntroVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);

  // Normalized URL length limit (512 chars) is enforced identically at save time and playback time.
  const maxKeyLen = 512 - `${MEDIA_ORIGIN}/`.length;
  const exactLimitKey = `video/${"a".repeat(maxKeyLen - "video/".length - ".mp4".length)}.mp4`;
  const exactLimitRes = normalizeIntroVideo(exactLimitKey);
  assert.equal(exactLimitRes.ok, true);
  if (exactLimitRes.ok) {
    assert.equal(exactLimitRes.value.introVideoUrl?.length, 512);
    assert.equal(resolveIntroVideoUrl(exactLimitRes.value.introVideoUrl), exactLimitRes.value.introVideoUrl);
  }
  const overLimitKey = `video/${"a".repeat(maxKeyLen - "video/".length - ".mp4".length + 1)}.mp4`;
  assert.equal(normalizeIntroVideo(overLimitKey).ok, false);

  for (const bad of [
    "dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "http://media.theabugida.org/video/fidel-01.mp4",
    "https://vimeo.com/123456789",
    "https://evil.example.com/video.mp4",
    "javascript:alert(1)",
    "just some random words",
    "https://media.theabugida.org/video/../secret.mp4",
    `video/${"v".repeat(495)}.mp4`,
    "https://media.theabugida.org/video/fidel-01.mp4?token=1",
  ]) {
    const res = normalizeIntroVideo(bad);
    assert.equal(res.ok, false, `expected intro video "${bad}" to be rejected`);
  }

  // Every accepted R2 video key must round-trip cleanly as a canonical URL.
  const maxVideoKey = `video/${"v".repeat(512 - MEDIA_ORIGIN.length - "/video/.mp4".length)}.mp4`;
  const expectedVideoUrl = `${MEDIA_ORIGIN}/${maxVideoKey}`;
  const acceptedVideo = normalizeIntroVideo(maxVideoKey);
  assert.deepEqual(acceptedVideo, {
    ok: true,
    value: { introVideoId: null, introVideoUrl: expectedVideoUrl },
  });
  assert.deepEqual(normalizeIntroVideo(expectedVideoUrl), acceptedVideo);
});

test("normalizeIntroTranscript: trims blank to null, preserves multiline text, and rejects NUL or oversized text", () => {
  assert.deepEqual(normalizeIntroTranscript("   \n  "), { ok: true, value: null });
  assert.deepEqual(normalizeIntroTranscript("  Welcome to lesson 1.\nSecond line.  "), {
    ok: true,
    value: "Welcome to lesson 1.\nSecond line.",
  });
  const nulTranscript = normalizeIntroTranscript("Line 1\nLine\0 2");
  assert.equal(nulTranscript.ok, false);
  assert.match(nulTranscript.error, /NUL/i);
  assert.equal(normalizeIntroTranscript("a".repeat(20_001)).ok, false);
});

test("orderLessonCharacters: keeps existing character order and appends new characters in gebeta order", () => {
  const { characters } = seedContent();
  const ordered = orderLessonCharacters(["ቀ", "ጠ"], ["ጠ", "ሀ", "ቀ", "ሁ"], characters);
  assert.deepEqual(ordered, ["ቀ", "ጠ", "ሀ", "ሁ"]);
});

test("hasLaterPublishedLesson & hasLaterCompletedLesson: detect later published and completed lessons", () => {
  const lessons: Array<{ id: string; status: "draft" | "published" }> = [
    { id: "l1", status: "published" },
    { id: "l2", status: "draft" },
    { id: "l3", status: "published" },
    { id: "l4", status: "draft" },
  ];
  const completed = new Set(["l1", "l3", "l4"]);

  assert.equal(hasLaterPublishedLesson(lessons, "l1"), true);
  assert.equal(hasLaterPublishedLesson(lessons, "l2"), true);
  assert.equal(hasLaterPublishedLesson(lessons, "l3"), false);
  assert.equal(hasLaterPublishedLesson(lessons, "l4"), false);
  assert.equal(hasLaterPublishedLesson(lessons, "missing"), false);

  assert.equal(hasLaterCompletedLesson(lessons, "l1", completed), true);
  assert.equal(hasLaterCompletedLesson(lessons, "l2", completed), true);
  // l4 is a draft, so it does not count as a later completed published lesson
  assert.equal(hasLaterCompletedLesson(lessons, "l3", completed), false);
  assert.equal(hasLaterCompletedLesson(lessons, "l4", completed), false);
  assert.equal(hasLaterCompletedLesson(lessons, "missing", completed), false);
});
