import type { Character } from "./content.ts";

export const MEDIA_ORIGIN = "https://media.theabugida.org";
const MEDIA_HOSTNAME = "media.theabugida.org";
const MAX_MEDIA_URL_LENGTH = 512;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set(["constructor", "prototype", "tostring", "valueof", "hasownproperty"]);
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const AUDIO_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:mp3|m4a|wav|ogg|webm|aac|opus)$/i;
const VIDEO_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:mp4|webm|mov|m4v)$/i;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function normalizeLessonSlug(raw: string): ValidationResult<string> {
  const slug = raw.trim().toLowerCase();
  if (slug.length < 2 || slug.length > 64) {
    return { ok: false, error: "Lesson slug must be between 2 and 64 characters." };
  }
  if (!SLUG_RE.test(slug)) {
    return {
      ok: false,
      error: "Lesson slug may only contain lowercase letters, numbers, and single hyphens (e.g. fidel-10).",
    };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, error: `“${slug}” is a reserved slug; choose another.` };
  }
  return { ok: true, value: slug };
}

export function slugifyTitle(title: string): string {
  const candidate = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  if (RESERVED_SLUGS.has(candidate)) {
    return `${candidate}-lesson`;
  }
  return candidate;
}

export function normalizeLessonTitle(raw: string): ValidationResult<string> {
  const title = raw.trim();
  if (!title) {
    return { ok: false, error: "Lesson title is required." };
  }
  if (title.includes("\0")) {
    return { ok: false, error: "Lesson title cannot contain NUL characters." };
  }
  if (title.length > 120) {
    return { ok: false, error: "Lesson title must be 120 characters or fewer." };
  }
  return { ok: true, value: title };
}

export function normalizeRomanization(raw: string): ValidationResult<string> {
  const value = raw.trim().normalize("NFC");
  if (
    !value ||
    /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value) ||
    !/[\p{L}\p{N}]/u.test(value)
  ) {
    return { ok: false, error: "Romanization must contain visible text." };
  }
  if (value.length > 32) {
    return { ok: false, error: "Romanization must be 32 characters or fewer." };
  }
  return { ok: true, value };
}

function hasUnsafePathSegments(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  if (decoded.includes("\\") || decoded.includes("//") || decoded.includes("\0")) return true;
  return decoded.split("/").some((segment) => segment === "." || segment === "..");
}

function parseMediaOriginUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname.toLowerCase() !== MEDIA_HOSTNAME) return null;
  if (parsed.port || parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;
  // Inspect the raw path before URL dot-segment normalization so `/../` traversal is explicitly rejected.
  const schemeEnd = raw.indexOf("://");
  const pathStart = schemeEnd >= 0 ? raw.indexOf("/", schemeEnd + 3) : -1;
  const rawPath = pathStart >= 0 ? raw.slice(pathStart) : "";
  if (!rawPath || rawPath === "/" || hasUnsafePathSegments(rawPath)) return null;
  if (!parsed.pathname || parsed.pathname === "/" || hasUnsafePathSegments(parsed.pathname)) return null;
  const canonical = `${MEDIA_ORIGIN}${parsed.pathname}`;
  if (canonical.length > MAX_MEDIA_URL_LENGTH) return null;
  return canonical;
}

export function normalizeAudioUrl(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > MAX_MEDIA_URL_LENGTH) {
    return { ok: false, error: "Audio URL is too long." };
  }

  if (trimmed.includes("://") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    const normalized = parseMediaOriginUrl(trimmed);
    if (!normalized) {
      return {
        ok: false,
        error: `Audio URL must be an https://${MEDIA_HOSTNAME}/ URL of ${MAX_MEDIA_URL_LENGTH} characters or fewer (or an R2 key like audio/ha.mp3).`,
      };
    }
    return { ok: true, value: normalized };
  }

  const key = trimmed.replace(/^\/+/, "");
  if (!AUDIO_KEY_RE.test(key) || hasUnsafePathSegments(`/${key}`)) {
    return {
      ok: false,
      error: `Enter a full https://${MEDIA_HOSTNAME}/ URL or an R2 audio key like audio/ha_ydfwnt.mp3.`,
    };
  }
  const normalized = parseMediaOriginUrl(`${MEDIA_ORIGIN}/${key}`);
  if (!normalized) {
    return {
      ok: false,
      error: `Audio URL (including https://${MEDIA_HOSTNAME}/) must be ${MAX_MEDIA_URL_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, value: normalized };
}

interface NormalizedIntroVideo {
  introVideoId: string | null;
  introVideoUrl: string | null;
}

export function extractYouTubeVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (YOUTUBE_ID_RE.test(trimmed)) {
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  let candidate: string | null = null;
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") {
    candidate = segments[0] ?? null;
  } else if (parsed.pathname === "/watch") {
    candidate = parsed.searchParams.get("v");
  } else if (
    segments.length >= 2 &&
    (segments[0] === "embed" || segments[0] === "shorts" || segments[0] === "live")
  ) {
    candidate = segments[1] ?? null;
  }

  return candidate && YOUTUBE_ID_RE.test(candidate) ? candidate : null;
}

export function canonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function normalizeIntroVideo(raw: string): ValidationResult<NormalizedIntroVideo> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: { introVideoId: null, introVideoUrl: null } };
  }
  if (trimmed.length > MAX_MEDIA_URL_LENGTH) {
    return { ok: false, error: "Intro video URL is too long." };
  }

  const youtubeId = extractYouTubeVideoId(trimmed);
  if (youtubeId) {
    return {
      ok: true,
      value: { introVideoId: youtubeId, introVideoUrl: canonicalYouTubeUrl(youtubeId) },
    };
  }

  if (trimmed.includes("://") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    const normalized = parseMediaOriginUrl(trimmed);
    if (!normalized) {
      return {
        ok: false,
        error: `Intro video must be a YouTube HTTPS URL (or 11-character ID) or an https://${MEDIA_HOSTNAME}/ URL of ${MAX_MEDIA_URL_LENGTH} characters or fewer.`,
      };
    }
    return { ok: true, value: { introVideoId: null, introVideoUrl: normalized } };
  }

  const key = trimmed.replace(/^\/+/, "");
  if (!VIDEO_KEY_RE.test(key) || hasUnsafePathSegments(`/${key}`)) {
    return {
      ok: false,
      error: `Intro video must be a YouTube HTTPS URL (or 11-character ID), an https://${MEDIA_HOSTNAME}/ URL, or an R2 video key like video/intro-01.mp4.`,
    };
  }
  const normalized = parseMediaOriginUrl(`${MEDIA_ORIGIN}/${key}`);
  if (!normalized) {
    return {
      ok: false,
      error: `Intro video URL (including https://${MEDIA_HOSTNAME}/) must be ${MAX_MEDIA_URL_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, value: { introVideoId: null, introVideoUrl: normalized } };
}

export function normalizeIntroTranscript(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.includes("\0")) {
    return { ok: false, error: "Intro transcript cannot contain NUL characters." };
  }
  if (trimmed.length > 20_000) {
    return { ok: false, error: "Intro transcript must be 20,000 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/**
 * Preserves the existing ordering of characters that stay in the lesson and appends any newly
 * added characters in ፊደል ገበታ order (family position, then order 1–7).
 */
export function orderLessonCharacters(
  existingIds: readonly string[],
  selectedIds: readonly string[],
  characters: Record<string, Character>,
): string[] {
  const selected = new Set(selectedIds);
  const kept = existingIds.filter((id) => selected.has(id));
  const keptSet = new Set(kept);
  const added = [...selected]
    .filter((id) => !keptSet.has(id))
    .sort((a, b) => {
      const ca = characters[a];
      const cb = characters[b];
      if (!ca || !cb) return a.localeCompare(b);
      if (ca.familyPosition !== cb.familyPosition) return ca.familyPosition - cb.familyPosition;
      return ca.order - cb.order;
    });
  return [...kept, ...added];
}

/**
 * Returns true when there is at least one published lesson positioned after `lessonId`.
 * Publishing or moving a lesson ahead of an existing published lesson can lock later unfinished
 * lessons for learners until they pass the earlier lesson.
 */
export function hasLaterPublishedLesson(
  lessons: ReadonlyArray<{ id: string; status: "draft" | "published" }>,
  lessonId: string,
): boolean {
  const index = lessons.findIndex((item) => item.id === lessonId);
  if (index === -1) return false;
  return lessons.slice(index + 1).some((item) => item.status === "published");
}

/**
 * Returns true when there is at least one published lesson positioned after `lessonId` that
 * learners have already completed. Already-completed lessons stay accessible in `lessonStatuses()`,
 * while unfinished lessons after a newly published or moved lesson can become locked until
 * learners pass the earlier lesson.
 */
export function hasLaterCompletedLesson(
  lessons: ReadonlyArray<{ id: string; status: "draft" | "published" }>,
  lessonId: string,
  completedLessonIds: ReadonlySet<string>,
): boolean {
  const index = lessons.findIndex((item) => item.id === lessonId);
  if (index === -1) return false;
  return lessons
    .slice(index + 1)
    .some((item) => item.status === "published" && completedLessonIds.has(item.id));
}
