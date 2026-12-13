import families from './families.json' with { type: 'json' }
import contrasts from './contrasts.json' with { type: 'json' }
import audio from './audio.json' with { type: 'json' }
import lessons from './lessons.json' with { type: 'json' }
import {
  buildCharacters,
  characterAt,
  FIDEL_ORDERS,
  type Content,
  type FidelOrder,
  type Lesson,
  type SeedFamily,
} from '../content.ts'

interface SeedLesson {
  id: string
  title: string
  families: string[]
  orders?: FidelOrder[]
}

export const seedFamilies = families as SeedFamily[]
export const seedContrasts = contrasts as string[][]

export function seedContent(): Content {
  const characters = buildCharacters(seedFamilies, seedContrasts, audio as Record<string, string>)
  const out: Lesson[] = (lessons as SeedLesson[]).map((l, position) => ({
    id: l.id,
    position,
    title: l.title,
    status: 'published',
    characterIds: l.families.flatMap((f) => (l.orders ?? FIDEL_ORDERS).map((o) => characterAt(f, o))),
    introVideoId: null,
    introVideoUrl: null,
    introTranscript: null,
  }))
  return { characters, lessons: out }
}
