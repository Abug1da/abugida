import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/admin";
import { loadAdminOverview } from "@/lib/fidel/data";
import { LessonList } from "./lesson-list";

export const metadata: Metadata = { title: "Lessons" };

export default async function AdminLessonsPage() {
  await requireAdmin();
  const { content, lessonMeta, completedLessonIds } = await loadAdminOverview();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Fidel lessons</h1>
        <p className="max-w-reading text-sm leading-relaxed text-muted-foreground">
          Manage lesson order, characters, intro videos, and publish state. Changes apply to live
          lesson pages right away; published lessons are validated against the whole course before
          saving.
        </p>
      </div>
      <LessonList
        lessons={content.lessons}
        lessonMeta={lessonMeta}
        completedLessonIds={completedLessonIds}
      />
    </div>
  );
}
