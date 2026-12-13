import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/admin";
import { loadAdminOverview } from "@/lib/fidel/data";
import { LessonEditor } from "./lesson-editor";

export const metadata: Metadata = { title: "Edit lesson" };

export default async function AdminLessonEditPage({ params }: PageProps<"/admin/lessons/[id]">) {
  await requireAdmin();
  const { id } = await params;

  const { families, content, lessonMeta } = await loadAdminOverview();
  const lesson = content.lessons.find((item) => item.id === id);
  if (!lesson) {
    notFound();
  }

  const ownerByChar: Record<string, { lessonId: string; title: string }> = {};
  for (const item of content.lessons) {
    for (const cid of item.characterIds) {
      ownerByChar[cid] = { lessonId: item.id, title: item.title };
    }
  }

  return (
    <LessonEditor
      key={lesson.id}
      lesson={lesson}
      initialUpdatedAt={lessonMeta[lesson.id]?.updatedAt}
      families={families}
      characters={content.characters}
      ownerByChar={ownerByChar}
    />
  );
}
