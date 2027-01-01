"use server";

import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db";
import { characterProgress, lessonResult, testSession } from "@/db/schema";
import { getViewer } from "@/lib/auth/viewer";
import { lessonAccess, loadCompleted, loadContent, loadContentFrom, loadProgress } from "@/lib/fidel/data";
import { nextPublishedLessonId } from "@/lib/fidel/content";
import { canStillPass, finishSession, planTestResume, submit, type TestSessionState } from "@/lib/fidel/engine";
import { executeStartTest, type StartTestOutcome } from "@/lib/fidel/test-start";
import { toView, type AnswerResult, type QuestionView, type TestDone } from "@/lib/fidel/view";
import { elapsedMs, log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";

type Resume =
  | { ok: true; sessionId: string; step: number; question: QuestionView; remaining: number }
  | { ok: false; reason: "none" }
  | { ok: false; reason: "finished"; done: TestDone }
  | { ok: false; reason: "other-lesson"; replaceToken: string }
  | { ok: false; reason: "error"; error: string; signedOut?: boolean };

const SIGNED_OUT = { error: "You're logged out. Log in to keep going.", signedOut: true };

/** Opaque, one-way confirmation token for replacing another lesson's open session so
    replacement confirmation stays separate from the session ID accepted by `answerTest`. */
function replacementToken(userId: string, sessionId: string): string {
  return createHash("sha256").update(`replace-test-session:${userId}:${sessionId}`).digest("hex");
}

async function withActionErrorLogging<T>(route: string, run: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    log.error("Lesson test action failed", {
      requestId: await getRequestId(),
      route,
      duration: elapsedMs(startedAt),
      error,
    });
    throw error;
  }
}

async function resumeTestImpl(lessonId: string, answeredSessionId?: string): Promise<Resume> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, reason: "error", ...SIGNED_OUT };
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
      if (typeof answeredSessionId === "string") {
        const [ended] = await tx
          .select({ state: testSession.state })
          .from(testSession)
          .where(
            and(
              eq(testSession.id, answeredSessionId),
              eq(testSession.userId, viewer.id),
              eq(testSession.lessonId, lessonId),
              isNotNull(testSession.finishedAt),
            ),
          );
        if (ended) {
          const { score, passed } = finishSession(ended.state.session, {});
          const unlocked = (await loadCompleted(viewer.id, tx)).has(lessonId);
          const nextLessonId = unlocked ? nextPublishedLessonId(access.content, lessonId) : null;
          return { ok: false as const, reason: "finished" as const, done: { score, passed, nextLessonId } };
        }
      }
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
): Promise<StartTestOutcome> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, reason: "error", ...SIGNED_OUT };
  const access = await lessonAccess(viewer, lessonId);
  if (!access.ok) return { ok: false, reason: "error", error: "This lesson isn't available yet." };
  if (access.status === "preview") return { ok: false, reason: "error", error: "Previews don't record tests." };

  const started = await getDb().transaction(async (tx) => {
    // One open Test per learner: starting a new one abandons the old. The per-user lock makes two
    // tabs starting at once take turns, and the shared course lock serializes against concurrent
    // admin unpublish/reorder commits so an unavailable destination never discards an open test.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${viewer.id}, 0))`);
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended('fidel-course-admin', 0))`);

    return executeStartTest(
      {
        loadContent: () => loadContentFrom(tx),
        loadCompleted: () => loadCompleted(viewer.id, tx),
        async loadOpenSession() {
          const [existing] = await tx
            .select({ id: testSession.id, lessonId: testSession.lessonId, state: testSession.state })
            .from(testSession)
            .where(and(eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)))
            .for("update");
          return existing ?? null;
        },
        loadProgress: () => loadProgress(viewer.id, tx),
        async replaceOpenSession({ id, lessonId: targetLessonId, state }) {
          await tx.delete(testSession).where(and(eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)));
          await tx.insert(testSession).values({ id, userId: viewer.id, lessonId: targetLessonId, state });
        },
      },
      {
        viewer,
        lessonId,
        restart: options?.restart === true,
        expectedSessionId: typeof options?.expectedSessionId === "string" ? options.expectedSessionId : undefined,
        replaceToken: typeof options?.replaceToken === "string" ? options.replaceToken : undefined,
        replacementTokenFor: (sessionId) => replacementToken(viewer.id, sessionId),
        newSessionId: () => crypto.randomUUID(),
      },
    );
  });

  if (started.ok && !started.resumed) {
    revalidatePath("/lessons");
    revalidatePath("/");
  }
  return started;
}

async function answerTestImpl(sessionId: string, step: number, optionIndex: number): Promise<AnswerResult | { error: string; signedOut?: boolean }> {
  const viewer = await getViewer();
  if (!viewer) return SIGNED_OUT;
  const content = await loadContent();

  // No revalidatePath here, not even after the last answer: it makes the reply reload the whole page if
  // the site was updated during the test, and the result is lost. LessonPlayer refreshes on leaving.
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(testSession)
      .where(and(eq(testSession.id, sessionId), eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)))
      .for("update");
    if (!row) return { error: "This test has already ended. Select Try again to continue." };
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
        outOfReach: !canStillPass(session) && !(await loadCompleted(viewer.id, tx)).has(row.lessonId),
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
    const [saved] = await tx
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
      })
      .returning({ completedAt: lessonResult.completedAt });
    await tx
      .update(testSession)
      .set({ state: { ...state, session, step: state.step + 1 }, finishedAt: now })
      .where(eq(testSession.id, sessionId));
    // Only once it's unlocked, by this test or an earlier one.
    const nextLessonId = saved?.completedAt ? nextPublishedLessonId(content, row.lessonId) : null;
    return { correct, correctIndex, done: { score: done.score, passed: done.passed, nextLessonId } };
  });
}

async function dropTestImpl(sessionId: string): Promise<{ error?: string; signedOut?: boolean }> {
  const viewer = await getViewer();
  if (!viewer) return SIGNED_OUT;
  await getDb()
    .delete(testSession)
    .where(and(eq(testSession.id, sessionId), eq(testSession.userId, viewer.id), isNull(testSession.finishedAt)));
  return {};
}

/** Read-only resume for automatic mount/restore paths: returns the open Test only when it
    belongs to `lessonId`, and never creates or deletes any session. `answeredSessionId` is a Test
    whose last reply never reached the page: if that answer ended it, this returns its result. */
export async function resumeTest(lessonId: string, answeredSessionId?: string): Promise<Resume> {
  return withActionErrorLogging("action:resumeTest", () => resumeTestImpl(lessonId, answeredSessionId));
}

export async function startTest(
  lessonId: string,
  options?: { restart?: boolean; expectedSessionId?: string; replaceToken?: string },
): Promise<StartTestOutcome> {
  return withActionErrorLogging("action:startTest", () => startTestImpl(lessonId, options));
}

export async function answerTest(sessionId: string, step: number, optionIndex: number): Promise<AnswerResult | { error: string; signedOut?: boolean }> {
  return withActionErrorLogging("action:answerTest", () => answerTestImpl(sessionId, step, optionIndex));
}

/** Forgets an unfinished Test, so that the next one is new. */
export async function dropTest(sessionId: string): Promise<{ error?: string; signedOut?: boolean }> {
  return withActionErrorLogging("action:dropTest", () => dropTestImpl(sessionId));
}
