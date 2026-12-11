"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PASS_SCORE_PERCENT } from "@/lib/fidel/engine";
import type { AnswerResult, QuestionView } from "@/lib/fidel/view";
import { answerTest, startTest } from "./actions";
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
  const [run, setRun] = useState(0); // remounts a quiz to start it again
  const [resumedMidTest, setResumedMidTest] = useState(false);
  const activeSessionId = useRef<string | null>(null);
  const pendingRestartSessionId = useRef<string | null>(null);
  const activeRun = useRef(0);

  // If the browser restores this page from bfcache while mid-test, re-read the live server
  // session instead of submitting against a stale step.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && step === "test" && activeSessionId.current) {
        activeRun.current++;
        pendingRestartSessionId.current = null;
        setResumedMidTest(false);
        setRun((r) => r + 1);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [step]);

  const selectStep = (next: Step) => {
    if (step === "test" && next !== "test") {
      activeRun.current++;
      activeSessionId.current = null;
      pendingRestartSessionId.current = null;
      setResumedMidTest(false);
    }
    setStep(next);
  };

  const retryTest = () => {
    activeRun.current++;
    pendingRestartSessionId.current = null;
    setResumedMidTest(false);
    setRun((r) => r + 1);
  };

  const startOver = () => {
    const expectedSessionId = activeSessionId.current;
    if (!expectedSessionId) return;
    activeRun.current++;
    pendingRestartSessionId.current = expectedSessionId;
    setResumedMidTest(false);
    setRun((r) => r + 1);
  };

  // Always read the current session from the server (never trust a cached RSC snapshot after Back
  // navigation); startTest resumes an existing open session for this lesson under the advisory lock.
  const startOrResumeTest = async (): Promise<QuizStart> => {
    const token = ++activeRun.current;
    const expectedSessionId = pendingRestartSessionId.current;
    pendingRestartSessionId.current = null;
    const started = expectedSessionId
      ? await startTest(props.lessonId, { restart: true, expectedSessionId })
      : await startTest(props.lessonId);
    if (!started.ok) {
      if (activeRun.current === token) activeSessionId.current = null;
      throw new Error(started.error);
    }
    if (activeRun.current === token) {
      activeSessionId.current = started.sessionId;
      setResumedMidTest(started.resumed && started.step > 0);
    }
    return makeTestRun(started, () => {
      if (activeRun.current === token) activeSessionId.current = null;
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
            <Button variant="outline" onClick={() => selectStep("test")}>
              Take the test
            </Button>
          )}
        />
      )}

      {step === "test" &&
        (props.preview ? (
          <p className="text-muted-foreground">Tests aren&apos;t available in preview, since they record a score. Use Practice to try the questions.</p>
        ) : (
          <Quiz
            key={`test-${run}`}
            start={startOrResumeTest}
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
            onRestart={retryTest}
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
  let right = 0;
  let firstTries = 0;
  return {
    question: queue[0].view,
    remaining: queue.length,
    answer: async (optionIndex): Promise<AnswerResult> => {
      const q = queue.shift()!;
      const correct = optionIndex === q.answerIndex;
      if (!q.retry) {
        firstTries++;
        if (correct) right++;
      }
      if (!correct && !q.retry) queue.push({ ...q, retry: true });
      const base = { correct, correctIndex: q.answerIndex };
      if (queue.length) return { ...base, next: { question: queue[0].view, remaining: queue.length } };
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
