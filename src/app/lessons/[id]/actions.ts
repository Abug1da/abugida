"use server";

import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db";
import { characterProgress, lessonResult, testSession } from "@/db/schema";
import { lessonAccess, getViewer, loadContent, loadProgress } from "@/lib/fidel/data";
import { nextPublishedLessonId } from "@/lib/fidel/content";
import { createSession, finishSession, planTestResume, planTestStart, submit, type TestSessionState } from "@/lib/fidel/engine";
import { romanizationsFor, toView, type AnswerResult, type QuestionView } from "@/lib/fidel/view";
import { elapsedMs, log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";

type Start =
  | { ok: true; sessionId: string; step: number; question: QuestionView; remaining: number; resumed: boolean }
  | { ok: false; reason: "other-lesson"; replaceToken: string }
  | { ok: false; reason: "error" | "conflict"; error: string };

type Resume =
  | { ok: true; sessionId: string; step: number; question: QuestionView; remaining: number }
  | { ok: false; reason: "none" }
  | { ok: false; reason: "other-lesson"; replaceToken: string }
  | { ok: false; reason: "error"; error: string };

/** Opaque, one-way confirmation token for replacing another lesson's open session so
    replacement confirmation stays separate from the session ID accepted by `answerTest`. */
function replacementToken(userId: string, sessionId: string): string {
  return createHash("sha256").update(`replace-test-session:${userId}:${sessionId}`).digest("hex");
}

async function withActionErrorLogging<T>(
  route: string,
  meta: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    log.error("Lesson test action failed", {
      requestId: await getRequestId(),
      route,
      duration: elapsedMs(startedAt),
      ...meta,
      error,
    });
    throw error;
  }
}

async function resumeTestImpl(lessonId: string): Promise<Resume> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, reason: "error", error: "Log in to take the test." };
  const access = await lessonAccess(viewer, lessonId);
  if (!access.ok) return { ok: false, reason: "error", error: "This lesson isn't available yet." };
  if (access.status === "preview") return { ok: false, reason: "error", error: "Previews don't record tests." };

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${viewer.id}, 0))`);
    const [existing] = await tx
      .select({ id: testSession.id, lessonId: testSession.lessonId, state: testSession.state })
      .from(testSession)
      .where(and(eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)))
      .limit(1);
    const head = existing?.state.session.queue[0];

    const plan = planTestResume(
      existing
        ? {
            id: existing.id,
            lessonId: existing.lessonId,
            hasQuestion: !!head,
            replaceToken: replacementToken(viewer.id, existing.id),
          }
        : null,
      lessonId,
    );
    if (plan.action === "miss") {
      if (plan.reason === "other-lesson") {
        return { ok: false as const, reason: "other-lesson" as const, replaceToken: plan.replaceToken };
      }
      return { ok: false as const, reason: "none" as const };
    }
    if (!existing || !head) {
      return { ok: false as const, reason: "none" as const };
    }
    return {
      ok: true as const,
      sessionId: existing.id,
      step: existing.state.step,
      question: toView(head, existing.state.romanizations),
      remaining: existing.state.session.queue.length,
    };
  });
}

async function startTestImpl(
  lessonId: string,
  options?: { restart?: boolean; expectedSessionId?: string; replaceToken?: string },
): Promise<Start> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, reason: "error", error: "Log in to take the test." };
  const access = await lessonAccess(viewer, lessonId);
  if (!access.ok) return { ok: false, reason: "error", error: "This lesson isn't available yet." };
  if (access.status === "preview") return { ok: false, reason: "error", error: "Previews don't record tests." };

  const started = await getDb().transaction(async (tx) => {
    // One open Test per learner: starting a new one abandons the old. The per-user lock makes two
    // tabs starting at once take turns instead of colliding on the one-open-Test index.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${viewer.id}, 0))`);
    const [existing] = await tx
      .select({ id: testSession.id, lessonId: testSession.lessonId, state: testSession.state })
      .from(testSession)
      .where(and(eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)))
      .for("update");
    const head = existing?.state.session.queue[0];

    const plan = planTestStart(
      existing
        ? {
            id: existing.id,
            lessonId: existing.lessonId,
            hasQuestion: !!head,
            replaceToken: replacementToken(viewer.id, existing.id),
          }
        : null,
      {
        lessonId,
        restart: options?.restart === true,
        expectedSessionId: typeof options?.expectedSessionId === "string" ? options.expectedSessionId : undefined,
        replaceToken: typeof options?.replaceToken === "string" ? options.replaceToken : undefined,
      },
    );

    if (plan.action === "conflict") {
      return { ok: false as const, reason: "conflict" as const, error: plan.error };
    }

    if (plan.action === "other-lesson") {
      return { ok: false as const, reason: "other-lesson" as const, replaceToken: plan.replaceToken };
    }

    if (plan.action === "resume" && existing && head) {
      return {
        ok: true as const,
        sessionId: existing.id,
        step: existing.state.step,
        question: toView(head, existing.state.romanizations),
        remaining: existing.state.session.queue.length,
        resumed: true,
      };
    }

    const session = createSession(access.content, access.lesson, await loadProgress(viewer.id, tx));
    const firstQuestion = session.queue[0];
    if (!firstQuestion) return { ok: false as const, reason: "error" as const, error: "This lesson has no questions yet." };
    const id = crypto.randomUUID();
    const state: TestSessionState = { session, step: 0, romanizations: romanizationsFor(session.queue, access.content) };
    await tx.delete(testSession).where(and(eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)));
    await tx.insert(testSession).values({ id, userId: viewer.id, lessonId, state });
    return {
      ok: true as const,
      sessionId: id,
      step: 0,
      question: toView(firstQuestion, state.romanizations),
      remaining: session.queue.length,
      resumed: false,
    };
  });

  if (started.ok && !started.resumed) {
    revalidatePath("/lessons");
    revalidatePath("/");
  }
  return started;
}

async function answerTestImpl(sessionId: string, step: number, optionIndex: number): Promise<AnswerResult | { error: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Log in to take the test." };
  const content = await loadContent();
  let finishedLessonId: string | null = null;

  const result = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(testSession)
      .where(and(eq(testSession.id, sessionId), eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)))
      .for("update");
    if (!row) return { error: "This test has ended. Start it again from the lesson." };
    const state = row.state;
    const question = state.session.queue[0];
    if (step !== state.step || !question) return { error: "That answer was already recorded." };
    const choiceId = Number.isInteger(optionIndex) ? question.options[optionIndex] : undefined;
    if (choiceId === undefined) return { error: "Pick one of the options." };

    const { correct, session } = submit(state.session, choiceId);
    const correctIndex = question.options.indexOf(question.answer);

    const nextQuestion = session.queue[0];
    if (nextQuestion) {
      await tx
        .update(testSession)
        .set({ state: { ...state, session, step: state.step + 1 } satisfies TestSessionState })
        .where(eq(testSession.id, sessionId));
      return {
        correct,
        correctIndex,
        next: { question: toView(nextQuestion, state.romanizations), remaining: session.queue.length },
      };
    }

    // Last answer: score it, record progress and the result, and close the session.
    const now = new Date();
    const progress = await loadProgress(viewer.id, tx);
    const done = finishSession(session, progress, now.getTime());
    for (const [characterId, r] of Object.entries(done.progress)) {
      const values = { attempts: r.attempts, correct: r.correct, streak: r.streak, lastSeen: now };
      await tx
        .insert(characterProgress)
        .values({ userId: viewer.id, characterId, ...values })
        .onConflictDoUpdate({ target: [characterProgress.userId, characterProgress.characterId], set: values });
    }
    await tx
      .insert(lessonResult)
      .values({
        userId: viewer.id,
        lessonId: row.lessonId,
        bestScore: done.score,
        attempts: 1,
        completedAt: done.passed ? now : null,
        lastPlayed: now,
      })
      .onConflictDoUpdate({
        target: [lessonResult.userId, lessonResult.lessonId],
        set: {
          bestScore: sql`greatest(${lessonResult.bestScore}, excluded.best_score)`,
          attempts: sql`${lessonResult.attempts} + 1`,
          completedAt: sql`coalesce(${lessonResult.completedAt}, excluded.completed_at)`,
          lastPlayed: now,
        },
      });
    await tx
      .update(testSession)
      .set({ state: { ...state, session, step: state.step + 1 }, finishedAt: now })
      .where(eq(testSession.id, sessionId));
    const nextLessonId = nextPublishedLessonId(content, row.lessonId);
    finishedLessonId = row.lessonId;
    return { correct, correctIndex, done: { score: done.score, passed: done.passed, nextLessonId } };
  });

  // The lesson list (statuses) changed. Skipped if the lesson was unpublished mid-Test, since
  // revalidating also re-renders this lesson's page, which would then be a 404.
  const stillPublished = content.lessons.some((l) => l.status === "published" && l.id === finishedLessonId);
  if (finishedLessonId && stillPublished) {
    revalidatePath("/lessons");
    revalidatePath("/");
  }
  return result;
}

/** Read-only resume for automatic mount/restore paths: returns the open Test only when it
    belongs to `lessonId`, and never creates or deletes any session. */
export async function resumeTest(lessonId: string): Promise<Resume> {
  return withActionErrorLogging("action:resumeTest", { lessonId }, () => resumeTestImpl(lessonId));
}

export async function startTest(
  lessonId: string,
  options?: { restart?: boolean; expectedSessionId?: string; replaceToken?: string },
): Promise<Start> {
  return withActionErrorLogging("action:startTest", { lessonId }, () => startTestImpl(lessonId, options));
}

export async function answerTest(sessionId: string, step: number, optionIndex: number): Promise<AnswerResult | { error: string }> {
  return withActionErrorLogging("action:answerTest", { testId: sessionId }, () =>
    answerTestImpl(sessionId, step, optionIndex),
  );
}
