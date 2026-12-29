import type { Content } from "./content.ts";
import type { Question } from "./engine.ts";

export interface QuestionView {
  instruction: string;
  prompt: string;
  promptIsFidel: boolean;
  options: string[];
  optionsAreFidel: boolean;
}

/** Romanizations for every character a session's questions mention, frozen at Test start. */
export function romanizationsFor(questions: Question[], content: Content): Record<string, string> {
  const ids = new Set(questions.flatMap((q) => [q.subjectId, ...q.options]));
  return Object.fromEntries(
    [...ids].map((id) => {
      const ch = content.characters[id];
      if (!ch) throw new Error(`Unknown character: ${id}`);
      return [id, ch.romanization];
    }),
  );
}

export function toView(q: Question, romanizations: Record<string, string>): QuestionView {
  const romanizationOf = (id: string) => {
    const rom = romanizations[id];
    if (rom === undefined) throw new Error(`Missing romanization for character: ${id}`);
    return rom;
  };
  switch (q.type) {
    case "recognize":
      return {
        instruction: "What sound does this make?",
        prompt: q.subjectId,
        promptIsFidel: true,
        options: q.options.map(romanizationOf),
        optionsAreFidel: false,
      };
    case "produce":
      return {
        instruction: "Which fidel makes this sound?",
        prompt: romanizationOf(q.subjectId),
        promptIsFidel: false,
        options: q.options,
        optionsAreFidel: true,
      };
    case "contrast":
      return {
        instruction: "Which row of the fidel is this from?",
        prompt: q.subjectId,
        promptIsFidel: true,
        options: q.options,
        optionsAreFidel: true,
      };
    default: {
      const _exhaustive: never = q.type;
      throw new Error(`Unhandled question type: ${String(_exhaustive)}`);
    }
  }
}

export type TestDone = { score: number; passed: boolean; nextLessonId: string | null };

export type AnswerResult = {
  correct: boolean;
  correctIndex: number;
  next?: { question: QuestionView; remaining: number };
  outOfReach?: boolean; // the Test can't be passed anymore, and the lesson hasn't been passed before
  done?: TestDone;
};
