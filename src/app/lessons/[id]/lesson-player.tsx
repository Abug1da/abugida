"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PASS_SCORE, PASS_SCORE_PERCENT } from "@/lib/fidel/engine";
import type { LearnRow } from "@/lib/fidel/learn";
import { LearnerError } from "@/lib/fidel/quiz-error";
import {
  getInitialLessonStep,
  getLessonSteps,
  getNextLessonStep,
  resolveLessonIntro,
  resolveLessonStep,
  type LessonIntro,
  type LessonStep,
} from "@/lib/fidel/steps";
import type { AnswerResult, QuestionView } from "@/lib/fidel/view";
import { useHydrated } from "@/lib/use-hydrated";
import { answerTest, dropTest, resumeTest, startTest } from "./actions";
import { IntroStep } from "./intro-step";
import { LearnCards } from "./learn-cards";
import { loadPractice, savePractice, type PracticePlace, type PracticeQuestion, type PracticeState } from "./practice-place";
import { ignoreSecondClick, Quiz, type QuizRun, type QuizStart, type Sounds } from "./quiz";
import { SoundKey } from "./sound-key";

type StartedTest = {
  sessionId: string;
  step: number;
  question: QuestionView;
  remaining: number;
};
type TestMode =
  | { kind: "ready"; replaceToken?: string; staleOtherLesson?: boolean }
  | { kind: "resume" }
  | { kind: "start"; replaceToken?: string };

// Lessons with an intro video start at Intro; lessons without one start at Learn.
// Resuming an unfinished Test for this lesson always lands directly on Test, and otherwise Practice left
// unfinished in this browser lands on Practice, until the lesson is passed.
export function LessonPlayer(props: {
  lessonId: string;
  lessonTitle: string;
  intro: LessonIntro | null;
  rows: LearnRow[];
  practice: PracticeQuestion[];
  sounds: Sounds;
  practicePlace: PracticePlace | null; // null keeps nothing
  preview: boolean;
  alreadyComplete: boolean;
  hasOpenTest: boolean;
}) {
  const intro = props.intro
    ? resolveLessonIntro({
        introVideoUrl: props.intro.videoUrl,
        introTranscript: props.intro.transcript,
      })
    : null;
  const hasIntro = intro !== null;
  const steps = getLessonSteps(hasIntro);
  const resumeOpenTest = props.hasOpenTest && !props.preview;

  const [initialStep] = useState<LessonStep>(() =>
    getInitialLessonStep({ hasIntro, hasOpenTest: props.hasOpenTest, preview: props.preview }),
  );
  // Only the browser knows about unfinished Practice, so the server's HTML and the first render, which has
  // to match it, show `initialStep`.
  const hydrated = useHydrated();
  const [backToPractice] = useState(
    () => initialStep !== "test" && !props.alreadyComplete && loadPractice(props.practicePlace) !== null,
  );
  const [chosenStep, setStep] = useState<LessonStep | null>(null);
  const step = chosenStep ?? (hydrated && backToPractice ? "practice" : initialStep);
  const [testMode, setTestMode] = useState<TestMode>(
    resumeOpenTest ? { kind: "resume" } : { kind: "ready" },
  );
  const [run, setRun] = useState(0); // remounts the Test to start it again
  const [practiceRun, setPracticeRun] = useState(0); // the same for Practice
  // From opening Practice until its result: it stays mounted on the other steps, so a learner who looks
  // a letter up in Learn comes back to the same question.
  const [practiceUnfinished, setPracticeUnfinished] = useState(backToPractice);
  const [resumedPractice, setResumedPractice] = useState(false);
  const [resumedMidTest, setResumedMidTest] = useState(false);
  const activeSessionId = useRef<string | null>(null);
  const pendingRestartSessionId = useRef<string | null>(null);
  // The Test whose last answer was sent but never got a reply. If that answer ended the Test, the server
  // has its result and the learner hasn't seen it.
  const unansweredSessionId = useRef<string | null>(null);
  // The Test the learner was told they can't pass anymore, so it isn't said on every question.
  const toldSessionId = useRef<string | null>(null);
  const activeRun = useRef(0);

  // A finished or dropped test changes this lesson's status, but the pages the browser kept (the lesson
  // list, home) still show the old one. Refresh them on leaving the lesson, not before: after a site
  // update a refresh reloads the page, and the learner would lose sight of the result.
  const router = useRouter();
  const [passedNow, setPassedNow] = useState(false);
  const alreadyComplete = props.alreadyComplete || passedNow;
  const endedTest = useRef(false);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      if (endedTest.current) router.refresh();
    };
  }, [router]);
  const onTestEnded = () => {
    endedTest.current = true;
    if (left.current) router.refresh(); // the server's reply came after they left
  };
  const onTestDone = (passed: boolean) => {
    if (passed) setPassedNow(true);
    onTestEnded();
  };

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

  const selectStep = (requested: LessonStep) => {
    const next = resolveLessonStep(requested, hasIntro);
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
    if (next === "practice") setPracticeUnfinished(true);
    setStep(next);
  };

  const beginTest = (replaceToken?: string) => {
    activeRun.current++;
    activeSessionId.current = null;
    pendingRestartSessionId.current = null;
    setResumedMidTest(false);
    setStep("test");
    setTestMode({ kind: "start", replaceToken });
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

  // Waits for the server to drop the test, so that the next one is sure to be new.
  const practiceFirst = async () => {
    const token = activeRun.current;
    const sessionId = activeSessionId.current;
    if (sessionId) {
      toldSessionId.current = null; // if this fails, the next answer offers it again
      const dropped = await dropTest(sessionId);
      if (dropped.error) throw new LearnerError(dropped.error, dropped.signedOut);
      onTestEnded();
    }
    if (activeRun.current === token) selectStep("practice");
  };

  // Automatic mount/restore, Test tab switches, and ordinary error retries use read-only
  // `resumeTest`. Explicit starts ("Take the test" / "Take the test again") and guarded
  // "Start over" requests call `startTest`, which refuses to replace another lesson's open
  // test unless explicitly confirmed.
  const runTest = async (): Promise<QuizStart> => {
    const token = ++activeRun.current;
    const testRun = (test: StartedTest) =>
      makeTestRun(test, unansweredSessionId, {
        onDone: (passed) => {
          onTestDone(passed);
          if (activeRun.current === token) activeSessionId.current = null;
        },
        tellOutOfReach: () => {
          if (activeRun.current !== token || toldSessionId.current === test.sessionId) return false;
          toldSessionId.current = test.sessionId;
          return true;
        },
      });
    if (testMode.kind === "resume") {
      const resumed = await resumeTest(props.lessonId, unansweredSessionId.current ?? undefined);
      if (!resumed.ok) {
        if (resumed.reason === "finished") {
          onTestDone(resumed.done.passed);
          if (activeRun.current === token) {
            activeSessionId.current = null;
            unansweredSessionId.current = null;
          }
          return { done: resumed.done };
        }
        if (resumed.reason === "error") {
          if (activeRun.current === token) activeSessionId.current = null;
          throw new LearnerError(resumed.error, resumed.signedOut);
        }
        if (activeRun.current === token) {
          activeSessionId.current = null;
          setResumedMidTest(false);
          setTestMode({
            kind: "ready",
            replaceToken: resumed.reason === "other-lesson" ? resumed.replaceToken : undefined,
          });
        }
        // Quiz unmounts on the next render when testMode switches to "ready".
        return new Promise<QuizStart>(() => {});
      }
      if (activeRun.current === token) {
        activeSessionId.current = resumed.sessionId;
        setResumedMidTest(resumed.step > 0);
      }
      return testRun(resumed);
    }

    const expectedSessionId = pendingRestartSessionId.current;
    const replaceToken = testMode.kind === "start" ? testMode.replaceToken : undefined;
    const started = expectedSessionId
      ? await startTest(props.lessonId, { restart: true, expectedSessionId })
      : await startTest(props.lessonId, replaceToken ? { replaceToken } : undefined);
    if (!started.ok) {
      if (started.reason === "other-lesson") {
        if (activeRun.current === token) {
          activeSessionId.current = null;
          pendingRestartSessionId.current = null;
          setResumedMidTest(false);
          setTestMode({
            kind: "ready",
            replaceToken: started.replaceToken,
            staleOtherLesson: Boolean(replaceToken),
          });
        }
        // Quiz unmounts on the next render when testMode switches to "ready".
        return new Promise<QuizStart>(() => {});
      }
      if (activeRun.current === token) {
        activeSessionId.current = null;
        if (started.reason === "conflict") pendingRestartSessionId.current = null;
      }
      throw new LearnerError(started.error, started.signedOut);
    }
    if (activeRun.current === token) {
      pendingRestartSessionId.current = null;
      activeSessionId.current = started.sessionId;
      setResumedMidTest(started.resumed && started.step > 0);
    }
    return testRun(started);
  };

  const startPractice = async (): Promise<QuizStart> => {
    const saved = loadPractice(props.practicePlace);
    setResumedPractice(saved !== null);
    const fresh = { queue: props.practice.map((q) => ({ ...q, retry: false })), right: 0, firstTries: 0 };
    return makePracticeRun(saved ?? fresh, (state) => savePractice(props.practicePlace, state));
  };

  const restartPractice = () => {
    savePractice(props.practicePlace, null);
    setPracticeUnfinished(true);
    setPracticeRun((r) => r + 1);
  };

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap gap-2" aria-label="Lesson steps">
        {steps.map((s) => (
          <Button
            key={s.id}
            type="button"
            variant={step === s.id ? "default" : "outline"}
            onClick={() => selectStep(s.id)}
            aria-current={step === s.id ? "step" : undefined}
          >
            {s.label}
          </Button>
        ))}
      </nav>

      {step === "intro" && intro && (
        <IntroStep
          lessonTitle={props.lessonTitle}
          videoUrl={intro.videoUrl}
          transcript={intro.transcript}
          onNext={() => {
            const next = getNextLessonStep("intro", hasIntro);
            if (next) selectStep(next);
          }}
        />
      )}

      {step === "learn" && (
        <div className="flex flex-col gap-6">
          {props.rows.some((r) => r.family) && (
            <p className="max-w-reading text-muted-foreground">
              Each row is one consonant with different vowels, and it&apos;s named after its first letter.
            </p>
          )}
          <SoundKey rows={props.rows} />
          <LearnCards rows={props.rows} />
          <div>
            <Button
              type="button"
              onClick={(event) => {
                ignoreSecondClick(event);
                const next = getNextLessonStep("learn", hasIntro);
                if (next) selectStep(next);
              }}
            >
              Practice these
            </Button>
          </div>
        </div>
      )}

      {step === "practice" && props.practice.length === 0 && (
        <p className="text-muted-foreground">This draft can&apos;t make practice questions yet: it needs more characters, or more distinct sounds.</p>
      )}

      {(step === "practice" || (hydrated && practiceUnfinished)) && props.practice.length > 0 && (
        <div hidden={step !== "practice"}>
          <Quiz
            key={`practice-${practiceRun}`}
            hidden={step !== "practice"}
            start={startPractice}
            sounds={props.sounds}
            intro={resumedPractice && <PickedUp onStartOver={restartPractice} />}
            finishedLabel="Practice again"
            onFinished={() => setPracticeUnfinished(false)}
            onRestart={restartPractice}
            extra={(done) => (
              <Button variant={done.passed ? "default" : "outline"} onClick={() => beginTest()}>
                Take the test
              </Button>
            )}
          />
        </div>
      )}

      {step === "test" &&
        (props.preview ? (
          <p className="text-muted-foreground">Tests aren&apos;t available in preview, since they record a score. Use Practice to try the questions.</p>
        ) : testMode.kind === "ready" ? (
          <div className="flex max-w-reading flex-col items-start gap-4">
            <p className="text-muted-foreground">
              {alreadyComplete
                ? "You've passed this lesson. Take the test again any time."
                : `Score ${PASS_SCORE_PERCENT}% or more to unlock the next lesson.`}{" "}
              Only your first answer to each question counts.
            </p>
            {testMode.replaceToken && (
              <p className="text-sm text-muted-foreground">
                {testMode.staleOtherLesson
                  ? "A newer unfinished test is open in another lesson. Starting this test will replace it."
                  : "You have an unfinished test in another lesson. Starting this test will replace it."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => beginTest(testMode.replaceToken)}>Take the test</Button>
              {testMode.replaceToken && (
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
            sounds={props.sounds}
            intro={
              <div className="flex flex-col gap-2">
                <p className="max-w-reading text-muted-foreground">
                  {alreadyComplete
                    ? "You've passed this lesson. Take the test again any time."
                    : `Score ${PASS_SCORE_PERCENT}% or more to unlock the next lesson.`}{" "}
                  Only your first answer to each question counts.
                </p>
                {resumedMidTest && <PickedUp onStartOver={startOver} />}
              </div>
            }
            finishedLabel="Take the test again"
            onRestart={() => beginTest()}
            onRetry={retryTest}
            onPracticeFirst={practiceFirst}
            extra={(done) =>
              // The server reports a next lesson only once it's unlocked.
              done.nextLessonId ? (
                <Link href={`/lessons/${done.nextLessonId}`} className={buttonVariants({ variant: done.passed ? "default" : "outline" })}>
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

function PickedUp({ onStartOver }: { onStartOver: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="font-medium text-primary">Picked up where you left off.</span>
      <Button variant="ghost" size="sm" onClick={onStartOver}>
        Start over
      </Button>
    </div>
  );
}

/**
 * Practice mirrors the engine's rule in the browser: a missed question comes back once at the end.
 * `save` gets what is left after each answer, and null after the last one.
 */
function makePracticeRun(from: PracticeState, save: (state: PracticeState | null) => void): QuizRun {
  const queue = [...from.queue];
  const first = queue[0];
  if (!first) throw new Error("Practice session has no questions.");
  let { right, firstTries } = from;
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
      save(next ? { queue, right, firstTries } : null);
      if (next) return { ...base, next: { question: next.view, remaining: queue.length } };
      const score = right / firstTries;
      return { ...base, done: { score, passed: score >= PASS_SCORE, nextLessonId: null } };
    },
  };
}

function makeTestRun(
  started: StartedTest,
  unanswered: RefObject<string | null>,
  on: { onDone: (passed: boolean) => void; tellOutOfReach: () => boolean },
): QuizRun {
  if (unanswered.current !== started.sessionId) unanswered.current = null; // that Test is history now
  let step = started.step;
  return {
    question: started.question,
    remaining: started.remaining,
    graded: true,
    answer: async (optionIndex) => {
      unanswered.current = started.sessionId;
      const result = await answerTest(started.sessionId, step, optionIndex);
      if ("error" in result) throw new LearnerError(result.error, result.signedOut);
      unanswered.current = null;
      step++;
      if (result.done) on.onDone(result.done.passed);
      return { ...result, outOfReach: result.outOfReach && on.tellOutOfReach() };
    },
  };
}
