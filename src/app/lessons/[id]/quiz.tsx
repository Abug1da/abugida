"use client";

import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PASS_SCORE_PERCENT, scorePercent } from "@/lib/fidel/engine";
import { describeQuizError } from "@/lib/fidel/quiz-error";
import type { AnswerResult, QuestionView, TestDone } from "@/lib/fidel/view";
import { ListenButton, useListen } from "./listen";

export type QuizRun = {
  question: QuestionView;
  remaining: number;
  graded?: boolean;
  answer: (optionIndex: number) => Promise<AnswerResult>;
};
/** Questions to answer, or the result of a Test that already ended. */
export type QuizStart = QuizRun | { done: TestDone };

/** The recording of each letter a question can be about, if it has one. */
export type Sounds = Record<string, string | null | undefined>;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string; signedOut: boolean; reload?: boolean }
  | {
      kind: "asking";
      run: QuizRun;
      question: QuestionView;
      remaining: number;
      picked?: number;
      result?: AnswerResult;
      busy?: boolean;
      /** Answered from the keyboard, so focus goes to "Next" with the result. */
      focusNext?: boolean;
    }
  | { kind: "done"; score: number; passed: boolean; graded: boolean; nextLessonId: string | null };

function errorState(error: unknown): State {
  // The site was updated since this page loaded, and the server no longer knows the page's actions.
  // Trying again would fail every time; only a reload helps.
  if (unstable_isUnrecognizedActionError(error))
    return {
      kind: "error",
      message: "The site was updated. Reload the page to keep going. Any earlier answers are saved.",
      signedOut: false,
      reload: true,
    };
  return { kind: "error", ...describeQuizError(error) };
}

/**
 * Drops the second click of a double click (or double tap) on `first`. The page changes under the pointer
 * after the first one, so the second could press a button the learner hasn't seen yet.
 */
export function ignoreSecondClick(first: Pick<MouseEvent, "detail" | "timeStamp" | "currentTarget">) {
  if (first.detail === 0) return; // a key press: it also makes a click, but one with no click count
  const button = first.currentTarget.getBoundingClientRect(); // where it was before the page changed
  const drift = 8;
  window.addEventListener(
    "click",
    (next) => {
      const onButton =
        next.clientX > button.left - drift &&
        next.clientX < button.right + drift &&
        next.clientY > button.top - drift &&
        next.clientY < button.bottom + drift;
      if (next.detail > 0 && onButton && next.timeStamp - first.timeStamp < 500) {
        next.preventDefault();
        next.stopPropagation();
      }
    },
    { capture: true, once: true },
  );
}

/**
 * Scrolls up to a question or result when its top is off screen: a small screen can still be scrolled down
 * from before, to the end of Learn or to "Next".
 */
function showTop(element: HTMLElement | null) {
  if (element && element.getBoundingClientRect().top < 0) element.scrollIntoView();
}

type QuizDone = { passed: boolean; nextLessonId: string | null };

/** Shared by Practice (answers checked in the browser) and the Test (answers checked by the server). */
export function Quiz(props: {
  start: () => Promise<QuizStart>;
  sounds: Sounds;
  intro?: ReactNode;
  extra?: (done: QuizDone) => ReactNode;
  finishedLabel: string;
  onFinished?: () => void;
  onRestart: () => void;
  onRetry?: () => void;
  onPracticeFirst?: () => Promise<void>;
  hidden?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  // Set synchronously on the first click, before React re-renders, so a double click can't send
  // two answers for one question. Cleared when moving to the next question.
  const answering = useRef(false);
  // The question, or the result once the quiz is done: where `advance` moves focus.
  const focusRef = useRef<HTMLDivElement>(null);
  const quizRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const { listen, problem } = useListen(state.kind === "asking" && !!state.result && !props.hidden);
  const id = useId();
  // Start exactly once per mount: for the Test, starting creates a server session, so a parent
  // re-render must never start another. (Restart remounts the quiz with a new key.)
  const start = useRef(props.start);

  useEffect(() => {
    let live = true;
    start.current()
      .then((run) => {
        if (!live) return;
        if ("done" in run) setState({ kind: "done", ...run.done, graded: true });
        else setState({ kind: "asking", run, question: run.question, remaining: run.remaining });
      })
      .catch((e: unknown) => live && setState(errorState(e)));
    return () => {
      live = false;
    };
  }, []);

  // For the first question, and the one a learner comes back to. `advance` does it for the rest.
  useLayoutEffect(() => showTop(focusRef.current), [state.kind, props.hidden]);

  if (state.kind === "loading") return <p className="text-muted-foreground">Loading…</p>;
  if (state.kind === "error")
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
        <div className="flex flex-wrap gap-2">
          {state.signedOut && (
            <Button
              onClick={() => {
                router.push("/login");
                router.refresh(); // the header still shows them as logged in
              }}
            >
              Log in
            </Button>
          )}
          {state.reload ? (
            <Button onClick={() => window.location.reload()}>Reload the page</Button>
          ) : (
            <Button variant="outline" onClick={props.onRetry ?? props.onRestart}>
              Try again
            </Button>
          )}
        </div>
      </div>
    );
  if (state.kind === "done") {
    const extra = props.extra?.({ passed: state.passed, nextLessonId: state.nextLessonId });
    // After a pass, going on is the main thing to do, not doing the same again: from Practice to the Test,
    // and from the Test to the next lesson.
    const goOn = state.passed && (!state.graded || state.nextLessonId !== null);
    return (
      <div className="flex flex-col items-start gap-3">
        <p ref={focusRef} tabIndex={-1} className="text-2xl font-semibold outline-none">
          {scorePercent(state.score)}% on the first try
        </p>
        {state.graded && (
          <p className="text-muted-foreground">
            {state.passed
              ? `Passed.${state.nextLessonId ? " The next lesson is unlocked." : ""}`
              : `Not quite ${PASS_SCORE_PERCENT}% yet. Practice a little and try again.`}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {goOn && extra}
          <Button variant={goOn ? "outline" : "default"} onClick={props.onRestart}>
            {props.finishedLabel}
          </Button>
          {!goOn && extra}
        </div>
      </div>
    );
  }

  const s = state;
  const choose = async (i: number, click?: Parameters<typeof ignoreSecondClick>[0]) => {
    if (answering.current || s.result) return;
    const byKeyboard = !click || click.detail === 0; // a key press makes a click with no click count
    answering.current = true;
    setState({ ...s, picked: i, busy: true });
    try {
      const result = await s.run.answer(i);
      // The chosen button is disabled by now, and focus went with it. Leave focus alone if the learner has
      // since moved it to something outside the quiz.
      const active = document.activeElement;
      const focusNext = byKeyboard && (!active || active === document.body || !!quizRef.current?.contains(active));
      flushSync(() => setState({ ...s, picked: i, result, busy: false, focusNext }));
      if (focusNext) nextRef.current?.focus({ preventScroll: true });
      // On a phone, the extra line for a Test that can't be passed can end up below the screen. Scrolling to
      // it can put "Practice first" where the answer was, under the second tap of a double tap.
      if (click && result.outOfReach) ignoreSecondClick(click);
      if (focusNext || result.outOfReach) resultRef.current?.scrollIntoView({ block: "nearest" });
    } catch (e) {
      setState(errorState(e));
    }
  };
  // Only while focus is in the quiz: a single-key shortcut that works on the whole page is easy to set off
  // by accident, for example with speech input (WCAG 2.1.4).
  const pickByNumber = (event: KeyboardEvent) => {
    if (answering.current || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    const i = s.question.options.findIndex((_, n) => event.key === String(n + 1));
    if (i === -1) return;
    event.preventDefault();
    void choose(i);
  };
  const practiceFirst = async (event: MouseEvent) => {
    ignoreSecondClick(event);
    setState({ ...s, busy: true });
    try {
      await props.onPracticeFirst?.();
    } catch (e) {
      setState(errorState(e));
    }
  };
  const advance = (event: MouseEvent) => {
    const r = s.result!;
    answering.current = false;
    ignoreSecondClick(event);
    // The button that was pressed goes away, and focus would go with it. Move it to what comes next, so
    // the keyboard carries on from there and screen readers read it out.
    flushSync(() => {
      if (r.done) {
        setState({ kind: "done", ...r.done, graded: !!s.run.graded });
        props.onFinished?.();
      } else if (r.next) setState({ kind: "asking", run: s.run, question: r.next.question, remaining: r.next.remaining });
    });
    focusRef.current?.focus({ preventScroll: true });
    showTop(focusRef.current);
  };

  // The letter the question was about: the one shown, or else the right answer.
  const letter = s.result && (s.question.promptIsFidel ? s.question.prompt : s.question.options[s.result.correctIndex]);
  const audioUrl = letter && props.sounds[letter];

  return (
    <div ref={quizRef} onKeyDown={pickByNumber} className="group/quiz flex max-w-reading flex-col gap-5">
      {props.intro}
      <div
        ref={focusRef}
        tabIndex={-1}
        role="group"
        aria-labelledby={`${id}-instruction ${id}-prompt`}
        className="flex scroll-mt-2 flex-col gap-5 outline-none"
      >
        <div className="flex items-baseline justify-between gap-4">
          <p id={`${id}-instruction`} className="font-medium">
            {s.question.instruction}
          </p>
          {/* One string, not two pieces: when the browser translates the page, React can only keep a whole one up to date. */}
          <span className="text-sm text-muted-foreground">{`${s.remaining} left`}</span>
        </div>
        <p
          id={`${id}-prompt`}
          lang={s.question.promptIsFidel ? "am" : undefined}
          translate="no"
          className={cn("text-center", s.question.promptIsFidel ? "font-fidel text-7xl leading-snug" : "text-4xl font-semibold")}
        >
          {s.question.prompt}
        </p>
      </div>
      {/* Letters and sounds have different sizes. New buttons when that changes, or the text would visibly grow or shrink. */}
      <div key={String(s.question.optionsAreFidel)} translate="no" className="grid grid-cols-2 gap-3">
        {s.question.options.map((label, i) => {
          const isRight = s.result && i === s.result.correctIndex;
          const isWrongPick = s.result && i === s.picked && !s.result.correct;
          return (
            <Button
              key={i}
              variant="outline"
              disabled={!!s.busy || !!s.result}
              onClick={({ detail, timeStamp, currentTarget }) => void choose(i, { detail, timeStamp, currentTarget })}
              lang={s.question.optionsAreFidel ? "am" : undefined}
              className={cn(
                "h-16 text-2xl",
                s.question.optionsAreFidel && "font-ethiopic text-5xl",
                // Said again for dark, or the outline button's own dark border and background would win.
                isRight && "border-primary bg-primary/10 dark:border-primary dark:bg-primary/10",
                isWrongPick && "border-destructive bg-destructive/10 dark:border-destructive dark:bg-destructive/10",
              )}
            >
              {label}
            </Button>
          );
        })}
      </div>
      <div ref={resultRef} className="flex scroll-my-2 items-center">
        {/* Shown only while the keys work, and only with a mouse or trackpad, where there's likely a keyboard. */}
        {!s.busy && !s.result && (
          <p className="hidden text-sm text-muted-foreground pointer-fine:group-focus-within/quiz:block">
            {`Press 1 to ${s.question.options.length} to pick an answer.`}
          </p>
        )}
        {/* When focus moves to "Next", its description says the result. Saying it here too would repeat it. */}
        <div
          className="flex min-h-11 flex-1 flex-wrap items-center gap-4"
          aria-live={s.focusNext ? "off" : "polite"}
        >
          {s.result && (
            <>
              {s.result.correct ? (
                <span id={`${id}-result`} className="flex-1 text-primary">
                  Correct
                </span>
              ) : (
                <span id={`${id}-result`} className="flex-1 leading-none text-destructive">
                  Not quite. It&apos;s{" "}
                  <span
                    lang={s.question.optionsAreFidel ? "am" : undefined}
                    translate="no"
                    className={cn("font-medium text-foreground", s.question.optionsAreFidel && "font-ethiopic text-2xl leading-none")}
                  >
                    {s.question.options[s.result.correctIndex]}
                  </span>
                  .
                </span>
              )}
              {/* "Next" comes first for the keyboard: it gets focus, and Tab goes on to Listen. */}
              <div className="flex flex-row-reverse flex-wrap gap-2">
                <Button
                  ref={nextRef}
                  disabled={s.busy}
                  aria-describedby={s.focusNext ? `${id}-result ${id}-out-of-reach` : undefined}
                  onKeyDown={(event) => {
                    // Still held down from answering: only a new press goes on, or the result would flash past.
                    if (event.key === "Enter" && event.repeat) event.preventDefault();
                  }}
                  onClick={advance}
                >
                  {s.result.done ? "See result" : "Next"}
                </Button>
                {letter && audioUrl && <ListenButton fidel={letter} audioUrl={audioUrl} listen={listen} />}
              </div>
              {s.result.outOfReach && (
                <div className="flex w-full items-center justify-between gap-4">
                  <span id={`${id}-out-of-reach`}>{`You can't reach ${PASS_SCORE_PERCENT}% this time.`}</span>
                  <Button variant="outline" disabled={s.busy} onClick={(event) => void practiceFirst(event)}>
                    Practice first
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {problem}
    </div>
  );
}
