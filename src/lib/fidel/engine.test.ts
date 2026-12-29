import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextPublishedLessonId, OPTION_COUNT, validateCourse, type Content } from './content.ts'
import { canStillPass, createSession, finishSession, lessonStatuses, PASS_SCORE, planTestResume, planTestStart, resumeTarget, scorePercent, submit, type Session } from './engine.ts'
import { seedContent } from './seed/index.ts'

function seeded(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index]
  assert.ok(item !== undefined, `expected item at index ${index}`)
  return item
}

function charOf(characters: Content['characters'], id: string) {
  const c = characters[id]
  assert.ok(c !== undefined, `expected character ${id}`)
  return c
}

const answerAll = (s: Session, right: (subjectId: string) => boolean) => {
  while (s.queue.length) {
    const q = at(s.queue, 0)
    const wrong = q.options.find((id) => id !== q.answer)
    assert.ok(wrong !== undefined)
    s = submit(s, right(q.subjectId) ? q.answer : wrong).session
  }
  return s
}

const content = seedContent()
const ch = content.characters
const clone = (c: Content): Content => structuredClone(c)

test('seed: 231 characters, BGN/PCGN romanization, each taught once, 6th order held back', () => {
  assert.equal(Object.keys(ch).length, 231)
  const taught = content.lessons.flatMap((l) => l.characterIds)
  assert.deepEqual([...taught].sort(), Object.keys(ch).sort())
  const sixth = content.lessons.find((l) => l.characterIds.some((id) => charOf(ch, id).order === 6))
  assert.ok(sixth)
  assert.ok(sixth.characterIds.every((id) => charOf(ch, id).order === 6))
  const rom = (s: string) => [...s].map((c) => charOf(ch, c).romanization).join(' ')
  assert.equal(rom('ለሉሊላሌልሎ'), 'le lu lī la lē l lo')
  assert.equal(rom('ሀሐኀኸ'), 'hā hā hā he')
  assert.equal(rom('አእዐዕ'), 'ā i ‘ā ‘i')
  assert.equal(rom('ቀጠ'), 'k’e t’e')
  assert.deepEqual(charOf(ch, 'ሑ').contrastFamilies.sort(), ['ሀ', 'ኀ', 'ኸ'].sort())
  assert.deepEqual(validateCourse(content), [])
  for (const c of Object.values(ch)) {
    assert.match(c.audioUrl ?? '', /^https:\/\/media\.theabugida\.org\/audio\/[^/]+\.mp3$/, `${c.id} missing R2 audio URL`)
  }
  assert.equal(charOf(ch, 'ብ').audioUrl, 'https://media.theabugida.org/audio/b_nrxo1o.mp3')
})

test('validateCourse: catches course-wide problems', () => {
  const dup = clone(content)
  at(dup.lessons, 1).characterIds.push(at(at(dup.lessons, 0).characterIds, 0))
  assert.match(validateCourse(dup).join('\n'), /taught in both/)

  const empty = clone(content)
  at(empty.lessons, 2).characterIds = []
  assert.match(validateCourse(empty).join('\n'), /teaches no characters/)

  // A romanization edit in lesson 1 can break it even though nobody opened the lesson.
  const same = clone(content)
  for (const id of at(same.lessons, 0).characterIds) charOf(same.characters, id).romanization = 'x'
  assert.match(validateCourse(same).join('\n'), /needs at least 3 other sounds/)

  // Drafts don't count toward the pool, and aren't validated until published.
  const draft = clone(content)
  at(draft.lessons, 0).status = 'draft'
  at(draft.lessons, 0).characterIds = []
  assert.deepEqual(validateCourse(draft), [])
})

test('session: always 4 options, never two that sound or read the same; row match only among taught rows', () => {
  for (const lesson of content.lessons) {
    const known = new Set(
      content.lessons.filter((l) => l.position <= lesson.position).flatMap((l) => l.characterIds.map((id) => charOf(ch, id).family)),
    )
    for (let s = 1; s <= 20; s++) {
      for (const q of createSession(content, lesson, {}, seeded(s)).queue) {
        const labels = q.options.map((id) => (q.type === 'contrast' ? id : charOf(ch, id).romanization))
        assert.equal(new Set(labels).size, OPTION_COUNT, `${lesson.id} ${q.subjectId}: ${labels}`)
        assert.ok(q.options.includes(q.answer))
        if (q.type === 'contrast') {
          assert.notEqual(q.subjectId, q.answer, `${lesson.id}: "which row is ${q.subjectId} from?" answers itself`)
          for (const row of q.options) assert.ok(known.has(row), `${lesson.id}: offers untaught row ${row}`)
        } else {
          const recording = charOf(ch, q.answer).audioUrl
          assert.deepEqual(q.options.filter((id) => charOf(ch, id).audioUrl === recording), [q.answer], `${lesson.id}: two answers play one recording`)
        }
      }
    }
  }
})

test('session: same-sound fidel get a row-match question, never an ambiguous sound prompt', () => {
  const glottal = content.lessons.find((l) => l.characterIds.includes('ሐ'))!
  const qs = [1, 2, 3].flatMap((s) => createSession(content, glottal, {}, seeded(s)).queue)
  const contrast = qs.filter((q) => q.type === 'contrast')
  assert.ok(contrast.length > 0)
  for (const q of contrast) {
    assert.equal(q.answer, charOf(ch, q.subjectId).family)
    assert.ok(charOf(ch, q.subjectId).contrastFamilies.some((f) => q.options.includes(f)))
  }
  const ambiguous = (id: string) => Object.values(ch).some((c) => c.id !== id && c.romanization === charOf(ch, id).romanization)
  assert.ok(qs.every((q) => q.type !== 'produce' || !ambiguous(q.subjectId)))
})

test('session: a lesson with too few recordings still gets its options', () => {
  const tiny = clone(content)
  tiny.lessons = [{ ...at(tiny.lessons, 0), characterIds: [...'ሀሁሂሃ'] }] // ሀ hā and ሃ ha play one recording
  assert.deepEqual(validateCourse(tiny), [])
  for (const q of createSession(tiny, at(tiny.lessons, 0), {}, seeded(1)).queue) assert.equal(new Set(q.options).size, OPTION_COUNT)
})

test('session: drafts never supply distractors or review items', () => {
  const c = clone(content)
  const draftLesson = at(c.lessons, 1)
  draftLesson.status = 'draft'
  const draftChars = new Set(draftLesson.characterIds)
  for (let s = 1; s <= 10; s++)
    for (const q of createSession(c, at(c.lessons, 3), {}, seeded(s)).queue) {
      assert.ok(!draftChars.has(q.subjectId), `review used draft character ${q.subjectId}`)
      if (q.type !== 'contrast') for (const o of q.options) assert.ok(!draftChars.has(o), `distractor from draft: ${o}`)
    }
})

test('flow: miss re-asked once; score counts only the lesson’s own characters; a pass completes it', () => {
  const [l1, l2, l3] = [at(content.lessons, 0), at(content.lessons, 1), at(content.lessons, 2)]
  let session = createSession(content, l1, {}, seeded(1))
  const size = session.queue.length
  const firstQ = at(session.queue, 0)
  const missed = firstQ.subjectId
  const wrong = firstQ.options.find((id) => id !== firstQ.answer)
  assert.ok(wrong !== undefined)
  session = submit(session, wrong).session
  assert.equal(session.queue.length, size) // pushed to the back
  assert.throws(() => finishSession(session, {}), /still has questions/)
  session = answerAll(session, () => true)
  const done = finishSession(session, {}, 1)
  assert.equal(done.score, (size - 1) / size)
  assert.equal(done.progress[missed]?.streak, 0)
  assert.equal(lessonStatuses(content, new Set())[l2.id], 'locked')
  assert.equal(lessonStatuses(content, new Set([l1.id]))[l2.id], 'available')

  // Lesson 3 reviews lesson 1–2 characters; missing every review item must not fail the lesson.
  const s3 = answerAll(createSession(content, l3, {}, seeded(5)), (id) => l3.characterIds.includes(id))
  assert.ok(Object.keys(s3.firstTry).some((id) => !l3.characterIds.includes(id)), 'has review items')
  const d3 = finishSession(s3, {})
  assert.equal(d3.score, 1)
  assert.ok(Object.values(d3.progress).some((r) => r.streak === 0), 'review misses still recorded')

  const failed = finishSession(answerAll(createSession(content, l1, {}, seeded(2)), () => false), {})
  assert.equal(failed.passed, false)
})

test('canStillPass: turns false on the miss that puts the pass mark out of reach, ignoring review and retries', () => {
  const lesson = at(content.lessons, 1)
  let session = createSession(content, lesson, {}, seeded(3))
  const own = new Set(lesson.characterIds)
  const allowed = own.size - Math.ceil(PASS_SCORE * own.size)
  let misses = 0
  while (session.queue.length) {
    const q = at(session.queue, 0)
    if (own.has(q.subjectId) && !q.retry) misses++
    session = submit(session, at(q.options.filter((o) => o !== q.answer), 0)).session
    assert.equal(canStillPass(session), misses <= allowed)
  }
  assert.ok(misses > allowed)
})

test('scorePercent: shows the pass mark only to a score that passed', () => {
  assert.equal(scorePercent(23 / 33), 69) // 69.7%, not a pass
  assert.equal(scorePercent(21 / 30), 70)
  assert.equal(scorePercent(29 / 50), 58) // 57.99999999999999 in floating point
  assert.equal(scorePercent(6 / 7), 86)
  assert.equal(scorePercent(0), 0)
  assert.equal(scorePercent(1), 100)
})

test('nextPublishedLessonId: skips drafts, null for the last lesson or an unpublished one', () => {
  const c = clone(content)
  const [l0, l1, l2] = [at(c.lessons, 0), at(c.lessons, 1), at(c.lessons, 2)]
  l1.status = 'draft'
  assert.equal(nextPublishedLessonId(c, l0.id), l2.id)
  assert.equal(nextPublishedLessonId(c, l1.id), null) // not lesson 1 again
  assert.equal(nextPublishedLessonId(c, at(c.lessons, c.lessons.length - 1).id), null)
})

test('flow: grading uses the lesson as it was when the session started', () => {
  const c = clone(content)
  const l0 = at(c.lessons, 0)
  const session = answerAll(createSession(c, l0, {}, seeded(3)), () => true)
  l0.characterIds = l0.characterIds.slice(0, 1) // edited mid-session
  assert.equal(finishSession(session, {}).score, 1)
})

test('resumeTarget: brand-new user starts at the first published lesson', () => {
  const res = resumeTarget(content, new Set())
  assert.equal(res.kind, 'start')
  assert.equal(res.lesson.id, at(content.lessons, 0).id)
  assert.equal(res.lessonNumber, 1)

  // Completed draft/unknown IDs don't misclassify a brand-new user as caught up.
  const withDraft = clone(content)
  const draftFirst = at(withDraft.lessons, 0)
  draftFirst.status = 'draft'
  const resWithDraft = resumeTarget(withDraft, new Set([draftFirst.id, 'deleted-lesson']))
  assert.equal(resWithDraft.kind, 'start')
  assert.equal(resWithDraft.lesson.id, at(withDraft.lessons, 1).id)
  assert.equal(resWithDraft.lessonNumber, 1)
})

test('resumeTarget: returns in-progress lesson when an accessible open test exists', () => {
  const [l1, l2] = [at(content.lessons, 0), at(content.lessons, 1)]
  const res = resumeTarget(content, new Set([l1.id]), { lessonId: l2.id, remaining: 7 })
  assert.equal(res.kind, 'in-progress')
  assert.equal(res.lesson.id, l2.id)
  assert.equal(res.lessonNumber, 2)
  assert.equal(res.remaining, 7)

  // Retaking an already-complete lesson mid-test also resumes that lesson.
  const allDone = new Set(content.lessons.map((l) => l.id))
  const retake = resumeTarget(content, allDone, { lessonId: l1.id, remaining: 3 })
  assert.equal(retake.kind, 'in-progress')
  assert.equal(retake.lesson.id, l1.id)
  assert.equal(retake.lessonNumber, 1)
  assert.equal(retake.remaining, 3)
})

test('resumeTarget: ignores inaccessible, unknown, or empty open test sessions', () => {
  const [l1, l2, l3] = [at(content.lessons, 0), at(content.lessons, 1), at(content.lessons, 2)]

  // Locked lesson open test falls back to next unlocked.
  const locked = resumeTarget(content, new Set([l1.id]), { lessonId: l3.id, remaining: 5 })
  assert.equal(locked.kind, 'next')
  assert.equal(locked.lesson.id, l2.id)
  assert.equal(locked.lessonNumber, 2)

  // Draft lesson open test falls back to next unlocked.
  const withDraft = clone(content)
  at(withDraft.lessons, 1).status = 'draft'
  const draft = resumeTarget(withDraft, new Set([l1.id]), { lessonId: l2.id, remaining: 5 })
  assert.equal(draft.kind, 'next')
  assert.equal(draft.lesson.id, l3.id)
  assert.equal(draft.lessonNumber, 2) // 2nd published lesson

  // Unknown lesson ID or 0 remaining falls back.
  assert.equal(resumeTarget(content, new Set(), { lessonId: 'missing', remaining: 4 }).kind, 'start')
  assert.equal(resumeTarget(content, new Set(), { lessonId: l1.id, remaining: 0 }).kind, 'start')
})

test('resumeTarget: a lesson whose test was finished but not passed is a retry', () => {
  const [l1, l2] = [at(content.lessons, 0), at(content.lessons, 1)]
  assert.deepEqual(resumeTarget(content, new Set(), null, new Set([l1.id])), { kind: 'retry', lesson: l1, lessonNumber: 1 })
  assert.deepEqual(resumeTarget(content, new Set([l1.id]), null, new Set([l1.id, l2.id])), { kind: 'retry', lesson: l2, lessonNumber: 2 })
  assert.equal(resumeTarget(content, new Set([l1.id]), null, new Set([l1.id])).kind, 'next')
  assert.equal(resumeTarget(content, new Set(), { lessonId: l1.id, remaining: 3 }, new Set([l1.id])).kind, 'in-progress')
  // The lesson they failed was moved behind one they haven't tried: not a new learner either.
  assert.equal(resumeTarget(content, new Set(), null, new Set([l2.id])).kind, 'next')
})

test('resumeTarget: caught-up user gets next unlocked lesson; all-complete and empty courses handled', () => {
  const [l1, l2, l3] = [at(content.lessons, 0), at(content.lessons, 1), at(content.lessons, 2)]
  const caughtUp = resumeTarget(content, new Set([l1.id, l2.id]))
  assert.equal(caughtUp.kind, 'next')
  assert.equal(caughtUp.lesson.id, l3.id)
  assert.equal(caughtUp.lessonNumber, 3)

  const allDone = new Set(content.lessons.map((l) => l.id))
  assert.deepEqual(resumeTarget(content, allDone), { kind: 'all-complete' })

  const noPublished = clone(content)
  for (const l of noPublished.lessons) l.status = 'draft'
  assert.deepEqual(resumeTarget(noPublished, new Set()), { kind: 'none' })
})

test('planTestResume: only resumes matching open session and never replaces another lesson', () => {
  assert.deepEqual(planTestResume(null, 'fidel-01'), { action: 'miss', reason: 'none' })
  assert.deepEqual(
    planTestResume({ id: 's1', lessonId: 'fidel-01', hasQuestion: false, replaceToken: 'tok-s1' }, 'fidel-01'),
    { action: 'miss', reason: 'none' },
  )
  assert.deepEqual(
    planTestResume({ id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' }, 'fidel-01'),
    { action: 'resume' },
  )
  assert.deepEqual(
    planTestResume({ id: 's2', lessonId: 'fidel-02', hasQuestion: true, replaceToken: 'tok-s2' }, 'fidel-01'),
    { action: 'miss', reason: 'other-lesson', replaceToken: 'tok-s2' },
  )
})

test('planTestStart: resumes matching open session, guards another lesson by opaque token, and creates when none or empty', () => {
  assert.deepEqual(planTestStart(null, { lessonId: 'fidel-01' }), { action: 'create' })
  assert.deepEqual(
    planTestStart({ id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' }, { lessonId: 'fidel-01' }),
    { action: 'resume' },
  )
  assert.deepEqual(
    planTestStart({ id: 's1', lessonId: 'fidel-01', hasQuestion: false, replaceToken: 'tok-s1' }, { lessonId: 'fidel-01' }),
    { action: 'create' },
  )
  assert.deepEqual(
    planTestStart({ id: 's1', lessonId: 'fidel-01', hasQuestion: false, replaceToken: 'tok-s1' }, { lessonId: 'fidel-02' }),
    { action: 'create' },
  )
  // Another lesson's live open test must never be replaced without confirming its opaque replacement token.
  assert.deepEqual(
    planTestStart({ id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' }, { lessonId: 'fidel-02' }),
    { action: 'other-lesson', replaceToken: 'tok-s1' },
  )
  // Passing the raw session ID or a stale confirmation token must not delete a live attempt.
  assert.deepEqual(
    planTestStart(
      { id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' },
      { lessonId: 'fidel-02', replaceToken: 's1' },
    ),
    { action: 'other-lesson', replaceToken: 'tok-s1' },
  )
  assert.deepEqual(
    planTestStart(
      { id: 's2', lessonId: 'fidel-03', hasQuestion: true, replaceToken: 'tok-s2' },
      { lessonId: 'fidel-02', replaceToken: 'tok-s1' },
    ),
    { action: 'other-lesson', replaceToken: 'tok-s2' },
  )
  assert.deepEqual(
    planTestStart(
      { id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' },
      { lessonId: 'fidel-02', replaceToken: 'tok-s1' },
    ),
    { action: 'create' },
  )
})

test('planTestStart: restart only replaces the exact matching open session and never duplicates an ended attempt', () => {
  // Matching session ID and lesson ID -> allowed to replace.
  assert.deepEqual(
    planTestStart(
      { id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' },
      { lessonId: 'fidel-01', restart: true, expectedSessionId: 's1' },
    ),
    { action: 'create' },
  )

  // No open session left (e.g. first reset committed and replacement finished in another tab, or original ended)
  // -> conflict without creating a duplicate attempt.
  const endedConflict = planTestStart(null, { lessonId: 'fidel-01', restart: true, expectedSessionId: 's1' })
  assert.equal(endedConflict.action, 'conflict')
  assert.match(endedConflict.error, /ended/i)

  // Newer session on same lesson -> conflict without deleting.
  const sameLessonConflict = planTestStart(
    { id: 's2', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s2' },
    { lessonId: 'fidel-01', restart: true, expectedSessionId: 's1' },
  )
  assert.equal(sameLessonConflict.action, 'conflict')
  assert.match(sameLessonConflict.error, /this lesson/i)

  // Newer session on another lesson -> conflict without deleting.
  const otherLessonConflict = planTestStart(
    { id: 's2', lessonId: 'fidel-02', hasQuestion: true, replaceToken: 'tok-s2' },
    { lessonId: 'fidel-01', restart: true, expectedSessionId: 's1' },
  )
  assert.equal(otherLessonConflict.action, 'conflict')
  assert.match(otherLessonConflict.error, /another lesson/i)

  // Missing expectedSessionId or cross-lesson ID reuse -> conflict without deleting.
  assert.equal(
    planTestStart(
      { id: 's1', lessonId: 'fidel-01', hasQuestion: true, replaceToken: 'tok-s1' },
      { lessonId: 'fidel-01', restart: true },
    ).action,
    'conflict',
  )
  assert.equal(
    planTestStart(
      { id: 's1', lessonId: 'fidel-02', hasQuestion: true, replaceToken: 'tok-s1' },
      { lessonId: 'fidel-01', restart: true, expectedSessionId: 's1' },
    ).action,
    'conflict',
  )
})
