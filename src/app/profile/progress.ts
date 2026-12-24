import { scorePercent } from "../../lib/fidel/engine.ts";

export interface ProfileLessonInput {
  id: string;
  position: number;
  title: string;
  status: "draft" | "published";
}

export interface LessonResultInput {
  lessonId: string;
  bestScore: number;
  attempts: number;
  completedAt: Date | null;
}

interface ProfileLessonRow {
  id: string;
  number: number;
  title: string;
  complete: boolean;
  statusLabel: "Complete" | "Not yet";
  unlocked: boolean;
  bestScorePercent: number | null;
  attempts: number;
}

interface ProfileProgressSummary {
  completedCount: number;
  remainingCount: number;
  totalCount: number;
  completionPercent: number;
  nextLessonId: string | null;
  lessons: ProfileLessonRow[];
}

interface ProfileViewer {
  id: string;
  email: string;
  isAdmin: boolean;
}

interface ProfileViewDeps {
  getViewer: () => Promise<ProfileViewer | null>;
  loadLessons: () => Promise<ProfileLessonInput[]>;
  loadResults: (userId: string) => Promise<LessonResultInput[]>;
  redirect: (url: string) => never;
}

interface ProfileViewData {
  viewer: ProfileViewer;
  progress: ProfileProgressSummary;
}

function compareLessons(a: ProfileLessonInput, b: ProfileLessonInput): number {
  if (a.position !== b.position) return a.position - b.position;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function toBestScorePercent(result: LessonResultInput | undefined, complete: boolean): number | null {
  if (!result) return null;
  if (result.attempts <= 0 && !complete) return null;
  if (!Number.isFinite(result.bestScore)) return null;
  const clamped = Math.min(1, Math.max(0, result.bestScore));
  return scorePercent(clamped);
}

/** Maps published lessons and learner lesson_result rows into profile display rows and summary counts. */
export function buildProfileProgress(
  lessons: readonly ProfileLessonInput[],
  results: readonly LessonResultInput[],
): ProfileProgressSummary {
  const published = lessons.filter((l) => l.status === "published").sort(compareLessons);
  const resultsByLesson = new Map(results.map((r) => [r.lessonId, r]));

  let prevComplete = true;
  let completedCount = 0;
  let nextLessonId: string | null = null;

  const rows: ProfileLessonRow[] = published.map((l, index) => {
    const result = resultsByLesson.get(l.id);
    const complete = result?.completedAt !== null && result?.completedAt !== undefined;
    const unlocked = complete || prevComplete;
    prevComplete = complete;

    if (complete) {
      completedCount++;
    } else if (unlocked && nextLessonId === null) {
      nextLessonId = l.id;
    }

    return {
      id: l.id,
      number: index + 1,
      title: l.title,
      complete,
      statusLabel: complete ? "Complete" : "Not yet",
      unlocked,
      bestScorePercent: toBestScorePercent(result, complete),
      attempts: result ? Math.max(0, result.attempts) : 0,
    };
  });

  const totalCount = rows.length;
  const remainingCount = totalCount - completedCount;
  const completionPercent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  return {
    completedCount,
    remainingCount,
    totalCount,
    completionPercent,
    nextLessonId,
    lessons: rows,
  };
}

export function formatBestScore(bestScorePercent: number | null): string {
  return bestScorePercent === null ? "—" : `${bestScorePercent}%`;
}

/** Loads profile data for a signed-in learner, or redirects logged-out visitors to /login. */
export async function loadProfileView(deps: ProfileViewDeps): Promise<ProfileViewData> {
  const viewer = await deps.getViewer();
  if (!viewer) deps.redirect("/login");

  const [lessons, results] = await Promise.all([deps.loadLessons(), deps.loadResults(viewer.id)]);
  return {
    viewer,
    progress: buildProfileProgress(lessons, results),
  };
}
