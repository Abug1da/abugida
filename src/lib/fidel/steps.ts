import { resolveIntroVideoUrl } from "./admin-validation.ts";

export type LessonStep = "intro" | "learn" | "practice" | "test";

interface LessonStepItem {
  id: LessonStep;
  label: string;
}

export interface LessonIntro {
  videoUrl: string;
  transcript: string | null;
}

const STEPS_WITH_INTRO: readonly LessonStepItem[] = [
  { id: "intro", label: "Intro" },
  { id: "learn", label: "Learn" },
  { id: "practice", label: "Practice" },
  { id: "test", label: "Test" },
];

const STEPS_WITHOUT_INTRO: readonly LessonStepItem[] = [
  { id: "learn", label: "Learn" },
  { id: "practice", label: "Practice" },
  { id: "test", label: "Test" },
];

/**
 * Resolves a lesson's playable intro content. Only validated https://media.theabugida.org/ URLs
 * enable the Intro step; lessons without a valid intro video skip Intro and start at Learn.
 */
export function resolveLessonIntro(lesson: {
  introVideoUrl: string | null | undefined;
  introTranscript: string | null | undefined;
}): LessonIntro | null {
  const videoUrl = resolveIntroVideoUrl(lesson.introVideoUrl);
  if (!videoUrl) return null;
  const trimmedTranscript = lesson.introTranscript?.trim() ?? "";
  return {
    videoUrl,
    transcript: trimmedTranscript.length > 0 ? trimmedTranscript : null,
  };
}

/** Ordered steps for the lesson player: Intro (when a valid intro video exists), Learn, Practice, Test. */
export function getLessonSteps(hasIntro: boolean): readonly LessonStepItem[] {
  return hasIntro ? STEPS_WITH_INTRO : STEPS_WITHOUT_INTRO;
}

/**
 * Picks the initial step when opening a lesson:
 * - Resuming an open Test (`hasOpenTest` outside preview) always lands on Test — never Intro or Learn.
 * - Otherwise starts at Intro when the lesson has a valid intro video, or goes straight to Learn.
 */
export function getInitialLessonStep(options: {
  hasIntro: boolean;
  hasOpenTest: boolean;
  preview?: boolean;
}): LessonStep {
  if (options.hasOpenTest && !options.preview) return "test";
  return options.hasIntro ? "intro" : "learn";
}

/** Next step in the lesson sequence, or null after Test. */
export function getNextLessonStep(current: LessonStep, hasIntro: boolean): LessonStep | null {
  const steps = getLessonSteps(hasIntro);
  const index = steps.findIndex((s) => s.id === current);
  if (index === -1) return null;
  return steps[index + 1]?.id ?? null;
}

/** Ensures a requested step is valid for the lesson, falling back to Learn when Intro is absent. */
export function resolveLessonStep(requested: LessonStep, hasIntro: boolean): LessonStep {
  if (requested === "intro" && !hasIntro) return "learn";
  return requested;
}
