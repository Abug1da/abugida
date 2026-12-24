import type { LearnRow } from "@/lib/fidel/learn";

// The marks in the lessons' spellings that English doesn't use.
const MARKS: { mark: RegExp; meaning: (example: string) => string }[] = [
  { mark: /(ī)/, meaning: () => "“ee”, as in “see”." },
  { mark: /(ē)/, meaning: () => "Close to the “ay” in “say”." },
  { mark: /(ā)/, meaning: () => "Sounds the same as a. A few rows start with ā where most start with e." },
  { mark: /[a-z]([’'])/, meaning: (example) => `Say the sound before it with a short, sharp pop and no breath after, as in ${example}.` },
  { mark: /(‘)/, meaning: (example) => `An old throat sound that most people don't say today, so ${example} sounds like ${example.replace("‘", "")}.` },
];

/** Explains the marks this lesson uses, and nothing else. */
export function SoundKey({ rows }: { rows: LearnRow[] }) {
  const sounds = rows.flatMap((r) => r.cards.map((c) => c.romanization));
  const used = MARKS.flatMap(({ mark, meaning }) => {
    const example = sounds.find((s) => mark.test(s));
    if (!example) return [];
    // Both apostrophes, if an editor typed ' in one letter and ’ is in the others.
    const written = new Set(sounds.map((s) => mark.exec(s)?.[1]).filter(Boolean));
    return [{ mark: [...written].join(" "), meaning: meaning(example) }];
  });
  if (used.length === 0) return null;
  return (
    <section aria-labelledby="sound-key" className="flex max-w-reading flex-col gap-2 rounded-xl border bg-card p-4">
      <h2 id="sound-key" className="font-semibold">
        How to read the sounds
      </h2>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1">
        {used.map(({ mark, meaning }) => (
          <div key={mark} className="contents">
            <dt translate="no" className="text-center text-lg font-semibold">
              {mark}
            </dt>
            <dd className="text-sm text-muted-foreground">{meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
