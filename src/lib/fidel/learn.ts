import { earlierPublished, type Character, type Content, type Lesson } from "./content.ts";

export interface LearnCard {
  fidel: string;
  romanization: string;
  audioUrl: string | null;
}

/** One row of the ፊደል ገበታ as the Learn step shows it. */
export interface LearnRow {
  family: string | null; // the row's first letter, which names it; null for letters shown without rows
  sameAs: string[]; // rows already taught that sound the same, e.g. ሐ → ሀ
  firstDiffers: boolean; // they sound the same except for the first letter, e.g. ኸ "he" and ሀ "hā"
  cards: LearnCard[];
}

// ‘ marks a throat sound that isn't said today: ዑ "‘u" sounds like ኡ "u".
const spoken = (c: Character) => c.romanization.replace("‘", "");

/** The lesson's letters by row, in lesson order. The 6th-order lesson has one letter from each of
    33 rows, so it stays in one piece: a heading per letter would only get in the way. */
export function learnRows(content: Content, lesson: Lesson): LearnRow[] {
  const lookup = (l: Lesson) => l.characterIds.flatMap((id) => content.characters[id] ?? []);
  const toCard = (c: Character): LearnCard => ({ fidel: c.id, romanization: c.romanization, audioUrl: c.audioUrl });
  const letters = lookup(lesson);
  const rows = Map.groupBy(letters, (c) => c.family);
  if (rows.size === letters.length) return [{ family: null, sameAs: [], firstDiffers: false, cards: letters.map(toCard) }];

  const whole = Map.groupBy(Object.values(content.characters), (c) => c.family);
  const soundsOf = (family: string) => new Map(whole.get(family)?.map((c) => [c.order, spoken(c)]));
  const taught = new Set(
    earlierPublished(content, lesson)
      .filter((l) => l.id !== lesson.id)
      .flatMap(lookup)
      .map((c) => c.family),
  );

  return [...rows].map(([family, chars]) => {
    const sounds = soundsOf(family);
    const sameAs = [...taught].filter((other) => {
      const theirs = soundsOf(other);
      return [...sounds].every(([order, sound]) => order === 1 || theirs.get(order) === sound);
    });
    taught.add(family);
    const firstDiffers = sameAs.some((other) => soundsOf(other).get(1) !== sounds.get(1));
    return { family, sameAs, firstDiffers, cards: chars.map(toCard) };
  });
}
