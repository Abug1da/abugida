import type { Content, Lesson } from "./content.ts";
import {
  createSession,
  lessonStatuses,
  planTestStart,
  type LessonStatus,
  type Progress,
  type TestSessionState,
} from "./engine.ts";
import { romanizationsFor, toView, type QuestionView } from "./view.ts";

export type LessonAccessResult =
  | { ok: true; content: Content; lesson: Lesson; status: LessonStatus | "preview" }
  | { ok: false; reason: "missing" | "locked" };

/** Evaluates whether `viewer` can access `lessonId` given a consistent course + completion snapshot. */
export function resolveLessonAccess(
  viewer: { isAdmin: boolean },
  lessonId: string,
  content: Content,
  completed: Set<string>,
): LessonAccessResult {
  const found = content.lessons.find((l) => l.id === lessonId);
  if (!found) return { ok: false, reason: "missing" };
  if (found.status === "published") {
    const statuses = lessonStatuses(content, completed);
    const status = Object.hasOwn(statuses, lessonId) ? statuses[lessonId] : undefined;
    if (status === "available" || status === "complete") {
      return { ok: true, content, lesson: found, status };
    }
  }
  if (viewer.isAdmin) return { ok: true, content, lesson: found, status: "preview" };
  return { ok: false, reason: found.status === "published" ? "locked" : "missing" };
}

export type StartTestOutcome =
  | { ok: true; sessionId: string; step: number; question: QuestionView; remaining: number; resumed: boolean }
  | { ok: false; reason: "other-lesson"; replaceToken: string }
  | { ok: false; reason: "error" | "conflict"; error: string; signedOut?: boolean };

interface OpenTestRow {
  id: string;
  lessonId: string;
  state: TestSessionState;
}

interface StartTestTx {
  loadContent(): Promise<Content>;
  loadCompleted(): Promise<Set<string>>;
  loadOpenSession(): Promise<OpenTestRow | null>;
  loadProgress(): Promise<Progress>;
  replaceOpenSession(next: { id: string; lessonId: string; state: TestSessionState }): Promise<void>;
}

interface StartTestParams {
  viewer: { id: string; isAdmin: boolean };
  lessonId: string;
  restart: boolean;
  expectedSessionId?: string;
  replaceToken?: string;
  replacementTokenFor(sessionId: string): string;
  newSessionId(): string;
  rand?: () => number;
}

/**
 * Runs inside the locked `startTest` transaction. Re-verifies destination eligibility from the
 * transaction's live snapshot before allowing any destructive replacement or restart, so an
 * intervening unpublish or relock never discards the learner's existing open test.
 */
export async function executeStartTest(
  tx: StartTestTx,
  params: StartTestParams,
): Promise<StartTestOutcome> {
  const [content, completed, existing] = await Promise.all([
    tx.loadContent(),
    tx.loadCompleted(),
    tx.loadOpenSession(),
  ]);

  const txAccess = resolveLessonAccess(params.viewer, params.lessonId, content, completed);
  if (!txAccess.ok || txAccess.lesson.status !== "published" || txAccess.status === "preview") {
    return {
      ok: false,
      reason: "conflict",
      error:
        txAccess.ok && txAccess.status === "preview"
          ? "Previews don't record tests."
          : "This lesson is no longer available. Any previous test was kept.",
    };
  }

  const head = existing?.state.session.queue[0];
  const plan = planTestStart(
    existing
      ? {
          id: existing.id,
          lessonId: existing.lessonId,
          hasQuestion: !!head,
          replaceToken: params.replacementTokenFor(existing.id),
        }
      : null,
    {
      lessonId: params.lessonId,
      restart: params.restart,
      expectedSessionId: params.expectedSessionId,
      replaceToken: params.replaceToken,
    },
  );

  if (plan.action === "conflict") {
    return { ok: false, reason: "conflict", error: plan.error };
  }

  if (plan.action === "other-lesson") {
    return { ok: false, reason: "other-lesson", replaceToken: plan.replaceToken };
  }

  if (plan.action === "resume" && existing && head) {
    return {
      ok: true,
      sessionId: existing.id,
      step: existing.state.step,
      question: toView(head, existing.state.romanizations),
      remaining: existing.state.session.queue.length,
      resumed: true,
    };
  }

  const session = createSession(
    txAccess.content,
    txAccess.lesson,
    await tx.loadProgress(),
    params.rand,
  );
  const firstQuestion = session.queue[0];
  if (!firstQuestion) {
    return { ok: false, reason: "error", error: "This lesson has no questions yet." };
  }
  const id = params.newSessionId();
  const state: TestSessionState = {
    session,
    step: 0,
    romanizations: romanizationsFor(session.queue, txAccess.content),
  };
  await tx.replaceOpenSession({ id, lessonId: params.lessonId, state });
  return {
    ok: true,
    sessionId: id,
    step: 0,
    question: toView(firstQuestion, state.romanizations),
    remaining: session.queue.length,
    resumed: false,
  };
}
