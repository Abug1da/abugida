import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { character, lesson, lessonCharacter } from "@/db/schema";
import type { FidelAdminStore, FidelAdminTx } from "./admin-mutations";
import { loadContentFrom } from "./data";

export function createFidelAdminStore(db: Db = getDb()): FidelAdminStore {
  return {
    transaction(fn) {
      return db.transaction(async (tx) => {
        // Serialize concurrent admin course edits so validateCourse() always sees a consistent snapshot.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('fidel-course-admin', 0))`);

        const adminTx: FidelAdminTx = {
          loadContent: () => loadContentFrom(tx),
          async findLesson(lessonId) {
            const [row] = await tx
              .select({ id: lesson.id, module: lesson.module, status: lesson.status, updatedAt: lesson.updatedAt })
              .from(lesson)
              .where(eq(lesson.id, lessonId))
              .limit(1);
            return row ?? null;
          },
          async listLessonPositions() {
            return tx
              .select({ id: lesson.id, position: lesson.position, updatedAt: lesson.updatedAt })
              .from(lesson)
              .where(eq(lesson.module, "fidel"))
              .orderBy(asc(lesson.position), asc(lesson.id));
          },
          async insertLesson({ id, position, title, updatedBy, updatedAt }) {
            await tx.insert(lesson).values({
              id,
              module: "fidel",
              position,
              title,
              status: "draft",
              updatedBy,
              updatedAt,
            });
          },
          async updateLesson({
            id,
            title,
            status,
            introVideoId,
            introVideoUrl,
            introTranscript,
            updatedBy,
            updatedAt,
          }) {
            await tx
              .update(lesson)
              .set({
                title,
                status,
                introVideoId,
                introVideoUrl,
                introTranscript,
                updatedBy,
                updatedAt,
              })
              .where(and(eq(lesson.id, id), eq(lesson.module, "fidel")));
          },
          async updateLessonStatus({ id, status, updatedBy, updatedAt }) {
            await tx
              .update(lesson)
              .set({ status, updatedBy, updatedAt })
              .where(and(eq(lesson.id, id), eq(lesson.module, "fidel")));
          },
          async updateLessonPositions(updates, updatedBy) {
            for (const update of updates) {
              await tx
                .update(lesson)
                .set({ position: update.position, updatedBy, updatedAt: update.updatedAt })
                .where(and(eq(lesson.id, update.id), eq(lesson.module, "fidel")));
            }
          },
          async replaceLessonCharacters(lessonId, characterIds) {
            await tx.delete(lessonCharacter).where(eq(lessonCharacter.lessonId, lessonId));
            if (characterIds.length > 0) {
              await tx.insert(lessonCharacter).values(
                characterIds.map((characterId, position) => ({
                  lessonId,
                  characterId,
                  position,
                })),
              );
            }
          },
          async updateCharacter({ id, romanization, audioUrl }) {
            const setValues: { romanization?: string; audioUrl?: string | null } = {};
            if (romanization !== undefined) setValues.romanization = romanization;
            if (audioUrl !== undefined) setValues.audioUrl = audioUrl;
            if (Object.keys(setValues).length === 0) return true;
            const updated = await tx
              .update(character)
              .set(setValues)
              .where(eq(character.id, id))
              .returning({ id: character.id });
            return updated.length === 1;
          },
        };

        return fn(adminTx);
      });
    },
  };
}
