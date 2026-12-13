"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PASS_SCORE_PERCENT } from "@/lib/fidel/engine";
import type { AnswerResult, QuestionView } from "@/lib/fidel/view";
import { answerTest, resumeTest, startTest } from "./actions";
import { LearnCards, type Card } from "./learn-cards";
import { Quiz, type QuizStart } from "./quiz";

export type PracticeQuestion = { view: QuestionView; answerIndex: number };
type StartedTest = {
  sessionId: string;
  step: number;
  question: QuestionView;
  remaining: number;
};
type Step = "learn" | "practice" | "test";
type TestMode =
  | { kind: "ready"; otherSessionId?: string; staleOtherLesson?: boolean }
  | { kind: "resume" }
  | { kind: "start"; replaceSessionId?: string };
const STEPS: { id: Step; label: string }[] = [
  { id: "learn", label: "Learn" },
  { id: "practice", label: "Practice" },
  { id: "test", label: "Test" },
];

// Intro (video and transcript) arrives with the admin; until then lessons start at Learn
// unless the learner has an unfinished Test for this lesson to resume.
export function LessonPlayer(props: {
  lessonId: string;
  cards: Card[];
  practice: PracticeQuestion[];
  preview: boolean;
  alreadyComplete: boolean;
  hasOpenTest: boolean;
}) {
  const [step, setStep] = useState<Step>(props.hasOpenTest ? "test" : "learn");
  const [testMode, setTestMode] = useState<TestMode>(props.hasOpenTest ? { kind: "resume" } : { kind: "ready" });
  const [run, setRun] = useState(0); // remounts a quiz to start it again
  const [resumedMidTest, setResumedMidTest] = useState(false);
  const activeSessionId = useRef<string | null>(null);
  const pendingRestartSessionId = useRef<string | null>(null);
  const activeRun = useRef(0);

  // If the browser restores this page from bfcache while mid-test, re-read the live server
  // session with the read-only resume action so another lesson's session is never replaced.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && step === "test" && activeSessionId.current) {
        activeRun.current++;
        activeSessionId.current = null;
        pendingRestartSessionId.current = null;
        setResumedMidTest(false);
        setTestMode({ kind: "resume" });
        setRun((r) => r + 1);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [step]);

  const selectStep = (next: Step) => {
    if (next === step) return;
    if (step === "test") {
      activeRun.current++;
      activeSessionId.current = null;
      pendingRestartSessionId.current = null;
      setResumedMidTest(false);
    }
    if (next === "test") {
      // Check read-only for an open session on this lesson before showing the start screen.
      setTestMode({ kind: "resume" });
      setRun((r) => r + 1);
    }
    setStep(next);
  };

  const beginTest = (replaceSessionId?: string) => {
    activeRun.current++;
    activeSessionId.current = null;
    pendingRestartSessionId.current = null;
    setResumedMidTest(false);
    setStep("test");
    setTestMode({ kind: "start", replaceSessionId });
    setRun((r) => r + 1);
  };

  const retryTest = () => {
    activeRun.current++;
    activeSessionId.current = null;
    setResumedMidTest(false);
    // Retry an explicit Start over with the original session guard; other retries check read-only first.
    if (pendingRestartSessionId.current) {
      setTestMode({ kind: "start" });
    } else {
      setTestMode({ kind: "resume" });
    }
    setRun((r) => r + 1);
  };

  const startOver = () => {
    const expectedSessionId = activeSessionId.current;
    if (!expectedSessionId) return;
    activeRun.current++;
    activeSessionId.current = null;
    pendingRestartSessionId.current = expectedSessionId;
    setResumedMidTest(false);
    setTestMode({ kind: "start" });
    setRun((r) => r + 1);
  };

  // Automatic mount/restore, Test tab switches, and ordinary error retries use read-only
  // `resumeTest`. Explicit starts ("Take the test" / "Take the test again") and guarded
  // "Start over" requests call `startTest`, which refuses to replace another lesson's open
  // test unless explicitly confirmed.
  const runTest = async (): Promise<QuizStart> => {
    const token = ++activeRun.current;
    if (testMode.kind === "resume") {
      const resumed = await resumeTest(props.lessonId);
      if (!resumed.ok) {
        if (resumed.reason === "error") {
          if (activeRun.current === token) activeSessionId.current = null;
          throw new Error(resumed.error);
        }
        if (activeRun.current === token) {
          activeSessionId.current = null;
          setResumedMidTest(false);
          setTestMode({
            kind: "ready",
            otherSessionId: resumed.reason === "other-lesson" ? resumed.otherSessionId : undefined,
          });
        }
        // Quiz unmounts on the next render when testMode switches to "ready".
        return new Promise<QuizStart>(() => {});
      }
      if (activeRun.current === token) {
        activeSessionId.current = resumed.sessionId;
        setResumedMidTest(resumed.step > 0);
      }
      return makeTestRun(resumed, () => {
        if (activeRun.current === token) {
          activeSessionId.current = null;
        }
      });
    }

    const expectedSessionId = pendingRestartSessionId.current;
    const replaceSessionId = testMode.kind === "start" ? testMode.replaceSessionId : undefined;
    const started = expectedSessionId
      ? await startTest(props.lessonId, { restart: true, expectedSessionId })
      : await startTest(props.lessonId, replaceSessionId ? { replaceSessionId } : undefined);
    if (!started.ok) {
      if (started.reason === "other-lesson") {
        if (activeRun.current === token) {
          activeSessionId.current = null;
          pendingRestartSessionId.current = null;
          setResumedMidTest(false);
          setTestMode({
            kind: "ready",
            otherSessionId: started.otherSessionId,
            staleOtherLesson: Boolean(replaceSessionId),
          });
        }
        // Quiz unmounts on the next render when testMode switches to "ready".
        return new Promise<QuizStart>(() => {});
      }
      if (activeRun.current === token) {
        activeSessionId.current = null;
        if (started.reason === "conflict") pendingRestartSessionId.current = null;
      }
      throw new Error(started.error);
    }
    if (activeRun.current === token) {
      pendingRestartSessionId.current = null;
      activeSessionId.current = started.sessionId;
      setResumedMidTest(started.resumed && started.step > 0);
    }
    return makeTestRun(started, () => {
      if (activeRun.current === token) {
        activeSessionId.current = null;
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex gap-2" aria-label="Lesson steps">
        {STEPS.map((s) => (
          <Button key={s.id} variant={step === s.id ? "default" : "outline"} onClick={() => selectStep(s.id)} aria-current={step === s.id ? "step" : undefined}>
            {s.label}
          </Button>
        ))}
      </nav>

      {step === "learn" && (
        <div className="flex flex-col gap-4">
          <LearnCards cards={props.cards} />
          <div>
            <Button onClick={() => selectStep("practice")}>Practice these</Button>
          </div>
        </div>
      )}

      {step === "practice" && props.practice.length === 0 && (
        <p className="text-muted-foreground">This draft can&apos;t make practice questions yet: it needs more characters, or more distinct sounds.</p>
      )}

      {step === "practice" && props.practice.length > 0 && (
        <Quiz
          key={`practice-${run}`}
          start={() => Promise.resolve(practiceRun(props.practice))}
          finishedLabel="Practice again"
          onRestart={() => setRun((r) => r + 1)}
          extra={() => (
            <Button variant="outline" onClick={() => beginTest()}>
              Take the test
            </Button>
          )}
        />
      )}

      {step === "test" &&
        (props.preview ? (
          <p className="text-muted-foreground">Tests aren&apos;t available in preview, since they record a score. Use Practice to try the questions.</p>
        ) : testMode.kind === "ready" ? (
          <div className="flex max-w-reading flex-col items-start gap-4">
            <p className="text-muted-foreground">
              {props.alreadyComplete
                ? "You've passed this lesson. Take the test again any time."
                : `Score ${PASS_SCORE_PERCENT}% or more to unlock the next lesson.`}{" "}
              Only your first answer to each question counts.
            </p>
            {testMode.otherSessionId && (
              <p className="text-sm text-muted-foreground">
                {testMode.staleOtherLesson
                  ? "A newer unfinished test is open in another lesson. Starting this test will replace it."
                  : "You have an unfinished test in another lesson. Starting this test will replace it."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => beginTest(testMode.otherSessionId)}>Take the test</Button>
              {testMode.otherSessionId && (
                <Link href="/lessons" className={buttonVariants({ variant: "outline" })}>
                  Back to lessons
                </Link>
              )}
            </div>
          </div>
        ) : (
          <Quiz
            key={`test-${run}`}
            start={runTest}
            intro={
              <div className="flex flex-col gap-2">
                <p className="max-w-reading text-muted-foreground">
                  {props.alreadyComplete
                    ? "You've passed this lesson. Take the test again any time."
                    : `Score ${PASS_SCORE_PERCENT}% or more to unlock the next lesson.`}{" "}
                  Only your first answer to each question counts.
                </p>
                {resumedMidTest && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium text-primary">Picked up where you left off.</span>
                    <Button variant="ghost" size="sm" onClick={startOver}>
                      Start over
                    </Button>
                  </div>
                )}
              </div>
            }
            finishedLabel="Take the test again"
            onRestart={() => beginTest()}
            onRetry={retryTest}
            extra={(done) =>
              // "Next lesson" only once it's actually unlocked; the server reports the current next lesson.
              (done.passed || props.alreadyComplete) && done.nextLessonId ? (
                <Link href={`/lessons/${done.nextLessonId}`} className={buttonVariants({ variant: "outline" })}>
                  Next lesson
                </Link>
              ) : (
                <Link href="/lessons" className={buttonVariants({ variant: "outline" })}>
                  All lessons
                </Link>
              )
            }
          />
        ))}
    </div>
  );
}

/** Practice mirrors the engine's rule in the browser: a missed question comes back once at the end. */
function practiceRun(questions: PracticeQuestion[]): QuizStart {
  const queue = questions.map((q) => ({ ...q, retry: false }));
  const first = queue[0];
  if (!first) throw new Error("Practice session has no questions.");
  let right = 0;
  let firstTries = 0;
  return {
    question: first.view,
    remaining: queue.length,
    answer: async (optionIndex): Promise<AnswerResult> => {
      const q = queue.shift();
      if (!q) throw new Error("Practice session is already finished.");
      const correct = optionIndex === q.answerIndex;
      if (!q.retry) {
        firstTries++;
        if (correct) right++;
      }
      if (!correct && !q.retry) queue.push({ ...q, retry: true });
      const base = { correct, correctIndex: q.answerIndex };
      const next = queue[0];
      if (next) return { ...base, next: { question: next.view, remaining: queue.length } };
      return { ...base, done: { score: right / firstTries, passed: true, nextLessonId: null } };
    },
  };
}

function makeTestRun(started: StartedTest, onDone: () => void): QuizStart {
  let step = started.step;
  return {
    question: started.question,
    remaining: started.remaining,
    graded: true,
    answer: async (optionIndex) => {
      const result = await answerTest(started.sessionId, step, optionIndex);
      if ("error" in result) throw new Error(result.error);
      step++;
      if (result.done) onDone();
      return result;
    },
  };
}
