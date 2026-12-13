import "server-only";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { cache } from "react";
import type { Db, Tx } from "@/db";
import { getDb } from "@/db";
import { character, characterProgress, contrastGroup, fidelFamily, lesson, lessonCharacter, lessonResult, testSession, user } from "@/db/schema";
import { getSession } from "@/lib/auth/server";
import { canonicalYouTubeUrl } from "./admin-validation";
import { toFidelOrder, type Character, type Content, type Lesson } from "./content";
import { lessonStatuses, resumeTarget, type LessonStatus, type Progress, type ResumeTarget } from "./engine";

/* Server-side reads for the Fidel course. Content is small (231 characters, a few lessons), so it
   is loaded whole per request and handed to the pure engine. */

export async function loadContentFrom(db: Db | Tx): Promise<Content> {
  const [families, chars, groups, lessons, links] = await Promise.all([
    db.select().from(fidelFamily),
    db.select().from(character),
    db.select().from(contrastGroup),
    db.select().from(lesson).where(eq(lesson.module, "fidel")).orderBy(asc(lesson.position), asc(lesson.id)),
    db.select().from(lessonCharacter).orderBy(asc(lessonCharacter.position)),
  ]);
  const familyPosition = new Map(families.map((f) => [f.id, f.position]));
  const characters: Record<string, Character> = {};
  for (const c of chars) {
    const contrastFamilies = [...new Set(groups.filter((g) => g.familyIds.includes(c.familyId)).flatMap((g) => g.familyIds))];
    characters[c.id] = {
      id: c.id,
      family: c.familyId,
      familyPosition: familyPosition.get(c.familyId) ?? 0,
      order: toFidelOrder(c.order),
      romanization: c.romanization,
      audioUrl: c.audioUrl,
      contrastFamilies: contrastFamilies.filter((f) => f !== c.familyId),
    };
  }
  const out: Lesson[] = lessons.map((l) => ({
    id: l.id,
    position: l.position,
    title: l.title,
    status: l.status,
    characterIds: links.filter((x) => x.lessonId === l.id).map((x) => x.characterId),
    introVideoId: l.introVideoId,
    introVideoUrl: l.introVideoUrl ?? (l.introVideoId ? canonicalYouTubeUrl(l.introVideoId) : null),
    introTranscript: l.introTranscript,
  }));
  return { characters, lessons: out };
}

export async function loadContent(db: Db = getDb()): Promise<Content> {
  // Read all course tables from one repeatable-read snapshot so concurrent admin edits cannot mix
  // lesson status with character membership or romanizations from a different commit.
  return db.transaction((tx) => loadContentFrom(tx), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
}

export interface AdminLessonMeta {
  updatedAt: string;
  updatedByEmail: string | null;
}

interface AdminOverview {
  families: Array<{ id: string; position: number }>;
  content: Content;
  lessonMeta: Record<string, AdminLessonMeta>;
  completedLessonIds: string[];
}

export async function loadAdminOverview(db: Db = getDb()): Promise<AdminOverview> {
  return db.transaction(
    async (tx) => {
      const [content, families, lessonRows, completedRows] = await Promise.all([
        loadContentFrom(tx),
        tx.select({ id: fidelFamily.id, position: fidelFamily.position }).from(fidelFamily).orderBy(asc(fidelFamily.position)),
        tx
          .select({
            id: lesson.id,
            updatedAt: lesson.updatedAt,
            updatedByEmail: user.email,
          })
          .from(lesson)
          .leftJoin(user, eq(lesson.updatedBy, user.id))
          .where(eq(lesson.module, "fidel")),
        tx
          .select({ lessonId: lessonResult.lessonId })
          .from(lessonResult)
          .where(isNotNull(lessonResult.completedAt))
          .groupBy(lessonResult.lessonId),
      ]);

      const lessonMeta: Record<string, AdminLessonMeta> = {};
      for (const row of lessonRows) {
        lessonMeta[row.id] = {
          updatedAt: row.updatedAt.toISOString(),
          updatedByEmail: row.updatedByEmail ?? null,
        };
      }

      return {
        families,
        content,
        lessonMeta,
        completedLessonIds: completedRows.map((row) => row.lessonId),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function loadProgress(userId: string, db: Db | Tx = getDb()): Promise<Progress> {
  const rows = await db.select().from(characterProgress).where(eq(characterProgress.userId, userId));
  return Object.fromEntries(
    rows.map((r) => [r.characterId, { attempts: r.attempts, correct: r.correct, streak: r.streak, lastSeen: r.lastSeen.getTime() }]),
  );
}

export async function loadCompleted(userId: string, db: Db | Tx = getDb()): Promise<Set<string>> {
  const rows = await db
    .select({ lessonId: lessonResult.lessonId, completedAt: lessonResult.completedAt })
    .from(lessonResult)
    .where(eq(lessonResult.userId, userId));
  return new Set(rows.filter((r) => r.completedAt).map((r) => r.lessonId));
}

type OpenTestSession = {
  id: string;
  lessonId: string;
  remaining: number;
};

/** Summary of the learner's single unfinished Test session (if any), without answer state. */
export async function loadOpenTestSession(userId: string, db: Db | Tx = getDb()): Promise<OpenTestSession | null> {
  const [row] = await db
    .select({ id: testSession.id, lessonId: testSession.lessonId, state: testSession.state })
    .from(testSession)
    .where(and(eq(testSession.userId, userId), isNull(testSession.finishedAt)))
    .limit(1);
  if (!row || !row.state.session.queue[0]) return null;
  return {
    id: row.id,
    lessonId: row.lessonId,
    remaining: row.state.session.queue.length,
  };
}

export async function loadResumeTarget(userId: string, db: Db = getDb()): Promise<ResumeTarget> {
  const [content, completed, openTest] = await Promise.all([
    loadContent(db),
    loadCompleted(userId, db),
    loadOpenTestSession(userId, db),
  ]);
  return resumeTarget(content, completed, openTest);
}

type Viewer = { id: string; email: string; isAdmin: boolean };

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getSession();
  if (!session) return null;
  return { id: session.user.id, email: session.user.email, isAdmin: session.user.role === "admin" };
});

type LessonAccess =
  | { ok: true; content: Content; lesson: Lesson; status: LessonStatus | "preview" }
  | { ok: false; reason: "missing" | "locked" };

/** May this viewer open this lesson? Learners: published and unlocked. Admins: anything, as a
    preview (drafts and locked lessons included), and previews never write progress. */
export async function lessonAccess(viewer: Viewer, lessonId: string): Promise<LessonAccess> {
  const content = await loadContent();
  const found = content.lessons.find((l) => l.id === lessonId);
  if (!found) return { ok: false, reason: "missing" };
  const statuses = lessonStatuses(content, await loadCompleted(viewer.id));
  const status = statuses[lessonId];
  if (status && status !== "locked") return { ok: true, content, lesson: found, status };
  if (viewer.isAdmin) return { ok: true, content, lesson: found, status: "preview" };
  return { ok: false, reason: found.status === "published" ? "locked" : "missing" };
}
