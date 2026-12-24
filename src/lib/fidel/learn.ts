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

// Different spellings of one sound: ‘ isn't said today (ዑ "‘u" sounds like ኡ "u"), ā sounds like a,
// and an editor may type ' for ’.
const spoken = (c: Character) => c.romanization.replace("‘", "").replace("ā", "a").replace("'", "’");

/** The lesson's letters by row; rows and the letters in them keep the lesson's order. A letter added
    to a lesson later is saved after all the others, and still belongs with its row. The 6th-order lesson has one letter from each of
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
    const alike = [...taught].filter((other) => {
      const theirs = soundsOf(other);
      return other !== family && [...sounds].every(([order, sound]) => order === 1 || theirs.get(order) === sound);
    });
    const exact = alike.filter((other) => soundsOf(other).get(1) === sounds.get(1));
    taught.add(family);
    return {
      family,
      sameAs: exact.length > 0 ? exact : alike,
      firstDiffers: alike.length > 0 && exact.length === 0,
      cards: chars.map(toCard),
    };
  });
}
