import { earlierPublished, OPTION_COUNT, type Character, type Content, type Lesson } from './content.ts'

export type QuestionType = 'recognize' | 'produce' | 'contrast'

export interface Question {
  type: QuestionType
  subjectId: string // the character being tested; progress is keyed by it
  answer: string // ID of the correct option (for contrast: the row's first-order fidel)
  options: string[] // character IDs
  retry: boolean
}

export interface Session {
  lessonId: string
  lessonCharacterIds: string[] // as of the start, so a mid-session lesson edit can't change grading
  queue: Question[]
  firstTry: Record<string, boolean> // subjectId → answered correctly on the first attempt
}

export interface TestSessionState {
  session: Session
  step: number
  romanizations: Record<string, string> // frozen at Test start so mid-Test edits don't change displayed text
}

export interface ProgressRecord {
  attempts: number
  correct: number
  streak: number // consecutive first-try correct answers
  lastSeen: number // ms epoch
}
export type Progress = Record<string, ProgressRecord> // by character ID
export type LessonStatus = 'locked' | 'available' | 'complete'

interface OpenTestSummary {
  lessonId: string
  remaining: number
}

export type ResumeTarget =
  | { kind: 'in-progress'; lesson: Lesson; lessonNumber: number; remaining: number }
  | { kind: 'retry'; lesson: Lesson; lessonNumber: number }
  | { kind: 'next'; lesson: Lesson; lessonNumber: number }
  | { kind: 'start'; lesson: Lesson; lessonNumber: number }
  | { kind: 'all-complete' }
  | { kind: 'none' }

const REVIEW_COUNT = 5
const MASTERY_STREAK = 2 // only used to pick review items
export const PASS_SCORE = 0.7
export const PASS_SCORE_PERCENT = Math.round(PASS_SCORE * 100)

/** A score as a whole percent. One that just missed the pass mark (23 of 33) stays below it, so
    "70%" is never shown for a test that wasn't passed. */
export function scorePercent(score: number): number {
  const percent = Math.round(score * 100)
  return score < PASS_SCORE ? Math.min(percent, PASS_SCORE_PERCENT - 1) : percent
}

const TYPES: readonly QuestionType[] = ['recognize', 'produce', 'contrast']
const typeFor = (index: number): QuestionType => TYPES[index % TYPES.length] ?? 'recognize'

const isMastered = (r?: ProgressRecord) => (r?.streak ?? 0) >= MASTERY_STREAK

function requireCharacter(content: Content, id: string): Character {
  const c = content.characters[id]
  if (!c) throw new Error(`unknown character ${id}`)
  return c
}

function shuffle<T extends NonNullable<unknown>>(items: T[], rand: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const ai = a[i]
    const aj = a[j]
    if (ai !== undefined && aj !== undefined) {
      a[i] = aj
      a[j] = ai
    }
  }
  return a
}

/** Fill options from candidate tiers in turn, never repeating a label: homophones (ሀ/ሐ/ኀ) would
    otherwise give two right answers. Throws rather than return a broken quiz;
    validateCourse() keeps published lessons from getting here. */
function pickOptions(target: Character, label: (c: Character) => string, tiers: Character[][], rand: () => number) {
  const taken = new Set([label(target)])
  const picked: string[] = []
  for (const candidates of tiers)
    for (const c of shuffle(candidates, rand)) {
      if (picked.length === OPTION_COUNT - 1) break
      if (taken.has(label(c))) continue
      taken.add(label(c))
      picked.push(c.id)
    }
  if (picked.length < OPTION_COUNT - 1) throw new Error(`not enough distinct options for ${target.id}`)
  return shuffle([target.id, ...picked], rand)
}

function question(content: Content, target: Character, preferred: QuestionType, pool: Character[], rand: () => number): Question {
  const all = Object.values(content.characters)
  const knownFamilies = new Set(pool.map((c) => c.family))
  const knownHeads = all.filter((c) => c.order === 1 && knownFamilies.has(c.id))
  const head = content.characters[target.family]
  // Row match needs a learned look-alike row, four learned rows to choose from, and a subject
  // that isn't the row head itself ("which row is ጠ from?" answers itself).
  const canContrast =
    Boolean(head) &&
    target.order !== 1 &&
    knownHeads.length >= OPTION_COUNT &&
    target.contrastFamilies.some((f) => knownFamilies.has(f))
  const ambiguous = all.some((c) => c.id !== target.id && c.romanization === target.romanization)

  let type = preferred
  if (type === 'contrast' && !canContrast) type = 'produce'
  if (type === 'produce' && ambiguous) type = canContrast ? 'contrast' : 'recognize'

  if (type === 'contrast' && head) {
    const tiers = [knownHeads.filter((h) => target.contrastFamilies.includes(h.id)), knownHeads]
    return { type, subjectId: target.id, answer: head.id, options: pickOptions(head, (c) => c.id, tiers, rand), retry: false }
  }
  // Some fidel read differently but play one recording (ሀ hā and ሃ ha, ኡ u and ዑ ‘u), so by ear
  // both would be right. The whole pool comes last only so that a tiny lesson still gets its options.
  const distinct = pool.filter((c) => !c.audioUrl || c.audioUrl !== target.audioUrl)
  const sameFamily = distinct.filter((c) => c.family === target.family)
  const options = pickOptions(target, (c) => c.romanization, [shuffle(sameFamily, rand).slice(0, 2), distinct, pool], rand)
  return { type, subjectId: target.id, answer: target.id, options, retry: false }
}

/** A session for `lesson`, drawing distractors and review from published lessons up to it.
    Review items (weakest earlier characters) count toward progress, not the lesson score. */
export function createSession(content: Content, lesson: Lesson, progress: Progress, rand: () => number = Math.random): Session {
  const pool = earlierPublished(content, lesson)
    .flatMap((l) => l.characterIds)
    .concat(lesson.status === 'published' ? [] : lesson.characterIds) // previewing a draft
    .map((id) => requireCharacter(content, id))
  const own = shuffle(lesson.characterIds.map((id) => requireCharacter(content, id)), rand)
  const questions = own.map((c, i) => question(content, c, typeFor(i), pool, rand))
  const review = pool
    .filter((c) => !lesson.characterIds.includes(c.id))
    .map((c) => ({ c, r: progress[c.id] }))
    .sort((a, b) => Number(isMastered(a.r)) - Number(isMastered(b.r)) || (a.r?.lastSeen ?? 0) - (b.r?.lastSeen ?? 0))
    .slice(0, REVIEW_COUNT)
    .map(({ c }, i) => question(content, c, typeFor(i), pool, rand))
  return {
    lessonId: lesson.id,
    lessonCharacterIds: [...lesson.characterIds],
    queue: shuffle([...questions, ...review], rand),
    firstTry: {},
  }
}

/** Answer the head of the queue. A miss is re-asked once at the end; only the first try counts. */
export function submit(session: Session, choiceId: string): { correct: boolean; session: Session } {
  const [q, ...rest] = session.queue
  if (!q) throw new Error('session is finished')
  const correct = choiceId === q.answer
  return {
    correct,
    session: {
      ...session,
      firstTry: q.retry ? session.firstTry : { ...session.firstTry, [q.subjectId]: correct },
      queue: correct || q.retry ? rest : [...rest, { ...q, retry: true }],
    },
  }
}

/** Score a finished session on the lesson's own characters (review is excluded) and return the
    progress records it changes. */
export function finishSession(session: Session, progress: Progress, now = Date.now()) {
  if (session.queue.length) throw new Error('session still has questions')
  const own = new Set(session.lessonCharacterIds)
  const scored = Object.entries(session.firstTry).filter(([id]) => own.has(id))
  if (!scored.length) throw new Error('session has no answers to score')
  const score = scored.filter(([, ok]) => ok).length / scored.length
  const updated: Progress = {}
  for (const [id, ok] of Object.entries(session.firstTry)) {
    const r = progress[id] ?? { attempts: 0, correct: 0, streak: 0, lastSeen: 0 }
    updated[id] = { attempts: r.attempts + 1, correct: r.correct + (ok ? 1 : 0), streak: ok ? r.streak + 1 : 0, lastSeen: now }
  }
  return { score, passed: score >= PASS_SCORE, progress: updated }
}

/** Whether an unfinished Test would still pass with every first try from here on right. */
export function canStillPass(session: Session): boolean {
  const rest = session.queue.filter((q) => !q.retry).map((q) => [q.subjectId, true] as const)
  return finishSession({ ...session, queue: [], firstTry: { ...session.firstTry, ...Object.fromEntries(rest) } }, {}).passed
}

/** Guided mode over published lessons: complete once a Test has passed (completedAt is set), and
    the next lesson unlocks when the previous one is complete. */
export function lessonStatuses(content: Content, completed: Set<string>): Record<string, LessonStatus> {
  const out: Record<string, LessonStatus> = {}
  let prevComplete = true
  for (const l of content.lessons) {
    if (l.status !== 'published') continue
    const complete = completed.has(l.id)
    out[l.id] = complete ? 'complete' : prevComplete ? 'available' : 'locked'
    prevComplete = complete
  }
  return out
}

/** Pick the lesson a returning learner should resume: an open Test on an accessible published
    lesson first, otherwise the next unlocked published lesson (or 'all-complete' / 'none').
    'retry' means its Test was finished before (`tested`) but not passed. */
export function resumeTarget(
  content: Content,
  completed: Set<string>,
  openTest?: OpenTestSummary | null,
  tested?: Set<string>,
): ResumeTarget {
  const published = content.lessons.filter((l) => l.status === 'published')
  if (!published.length) return { kind: 'none' }

  const statuses = lessonStatuses(content, completed)
  if (openTest && openTest.remaining > 0) {
    const idx = published.findIndex((l) => l.id === openTest.lessonId)
    const openLesson = idx >= 0 ? published[idx] : undefined
    if (openLesson && statuses[openTest.lessonId] !== 'locked') {
      return { kind: 'in-progress', lesson: openLesson, lessonNumber: idx + 1, remaining: openTest.remaining }
    }
  }

  const nextIdx = published.findIndex((l) => statuses[l.id] === 'available')
  const nextLesson = nextIdx >= 0 ? published[nextIdx] : undefined
  if (nextLesson) {
    if (tested?.has(nextLesson.id)) return { kind: 'retry', lesson: nextLesson, lessonNumber: nextIdx + 1 }
    const begun = published.some((l) => completed.has(l.id) || tested?.has(l.id))
    return { kind: begun ? 'next' : 'start', lesson: nextLesson, lessonNumber: nextIdx + 1 }
  }

  return { kind: 'all-complete' }
}

interface OpenSessionRef {
  id: string
  lessonId: string
  hasQuestion: boolean
  replaceToken: string
}

interface StartTestRequest {
  lessonId: string
  restart?: boolean
  expectedSessionId?: string
  replaceToken?: string
}

type TestStartPlan =
  | { action: 'resume' }
  | { action: 'create' }
  | { action: 'other-lesson'; replaceToken: string }
  | { action: 'conflict'; error: string }
type TestResumePlan =
  | { action: 'resume' }
  | { action: 'miss'; reason: 'none' }
  | { action: 'miss'; reason: 'other-lesson'; replaceToken: string }

/** Decide whether an automatic resume-only lookup should resume an open session without ever
    writing or deleting another lesson's unfinished session. */
export function planTestResume(existing: OpenSessionRef | null, lessonId: string): TestResumePlan {
  if (!existing || !existing.hasQuestion) return { action: 'miss', reason: 'none' }
  if (existing.lessonId !== lessonId) return { action: 'miss', reason: 'other-lesson', replaceToken: existing.replaceToken }
  return { action: 'resume' }
}

/** Decide whether starting a Test should resume the open session, create a fresh one, require
    explicit token-scoped confirmation before replacing another lesson's open session, or reject
    a stale restart request so an older tab can never discard a newer open session or duplicate an
    already-ended reset. */
export function planTestStart(existing: OpenSessionRef | null, req: StartTestRequest): TestStartPlan {
  if (req.restart) {
    if (!existing) {
      return {
        action: 'conflict',
        error: 'This test has already ended. Select Try again to continue.',
      }
    }
    if (req.expectedSessionId && existing.id === req.expectedSessionId && existing.lessonId === req.lessonId) {
      return { action: 'create' }
    }
    return {
      action: 'conflict',
      error:
        existing.lessonId === req.lessonId
          ? 'A newer test for this lesson is already open in another tab. Select Try again to load it.'
          : 'A newer test is already open in another tab for another lesson. Switch to that tab to finish it, or select Try again to continue.',
    }
  }

  if (existing && existing.hasQuestion) {
    if (existing.lessonId === req.lessonId) {
      return { action: 'resume' }
    }
    if (!req.replaceToken || req.replaceToken !== existing.replaceToken) {
      return { action: 'other-lesson', replaceToken: existing.replaceToken }
    }
  }
  return { action: 'create' }
}
