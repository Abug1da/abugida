import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/viewer";
import { earlierPublished } from "@/lib/fidel/content";
import { lessonAccess, loadOpenTestSession, loadProgress } from "@/lib/fidel/data";
import { createSession } from "@/lib/fidel/engine";
import { resolveLessonIntro } from "@/lib/fidel/steps";
import { romanizationsFor, toView } from "@/lib/fidel/view";
import { LessonPlayer } from "./lesson-player";
import type { PracticeQuestion } from "./practice-place";

export const metadata: Metadata = { title: "Lesson" };

export default async function Page({ params }: PageProps<"/lessons/[id]">) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // Learners only reach published, unlocked lessons; admins can preview anything.
  const access = await lessonAccess(viewer, id);
  if (!access.ok) {
    if (access.reason === "locked") redirect("/lessons");
    notFound();
  }
  const { content, lesson } = access;

  const [progress, openTest] = await Promise.all([
    loadProgress(viewer.id),
    access.status === "preview" ? Promise.resolve(null) : loadOpenTestSession(viewer.id),
  ]);
  const hasOpenTest = openTest?.lessonId === lesson.id;

  // Practice runs in the browser, so its questions travel with their answers. The graded Test
  // is built on the server when it starts (actions.ts) and never does.
  // A draft that isn't publishable yet (too few characters or sounds) can still be previewed; it
  // just has no Practice.
  let practice: PracticeQuestion[] = [];
  try {
    const { queue } = createSession(content, lesson, progress);
    const romanizations = romanizationsFor(queue, content);
    practice = queue.map((q) => ({ view: toView(q, romanizations), answerIndex: q.options.indexOf(q.answer) }));
  } catch (error) {
    if (access.status !== "preview") throw error;
  }
  const cards = lesson.characterIds.flatMap((cid) => {
    const c = content.characters[cid];
    return c ? [{ fidel: c.id, romanization: c.romanization, audioUrl: c.audioUrl }] : [];
  });

  // Practice asks about earlier lessons' letters too.
  const letters = earlierPublished(content, lesson)
    .flatMap((l) => l.characterIds.map((cid) => `${cid}${content.characters[cid]?.romanization}`))
    .join(" ");

  // Every letter's, not just this lesson's: an open Test can still ask about one that has since been taken out.
  const sounds = Object.fromEntries(Object.values(content.characters).flatMap((c) => (c.audioUrl ? [[c.id, c.audioUrl]] : [])));

  const intro = resolveLessonIntro(lesson);

  return (
    <main className="mx-auto flex w-full max-w-page flex-1 flex-col gap-6 px-gutter py-section">
      <div className="flex flex-col gap-1">
        {access.status === "preview" && (
          <p className="text-sm font-medium text-primary">
            Preview{lesson.status === "draft" ? " of a draft" : ""}: nothing here is recorded.
          </p>
        )}
        <h1 className="text-3xl font-semibold tracking-tight">{lesson.title}</h1>
      </div>
      <LessonPlayer
        key={lesson.id}
        lessonId={lesson.id}
        lessonTitle={lesson.title}
        intro={intro}
        cards={cards}
        practice={practice}
        sounds={sounds}
        practicePlace={access.status === "preview" ? null : { key: `practice:${viewer.id}:${lesson.id}`, letters }}
        preview={access.status === "preview"}
        alreadyComplete={access.status === "complete"}
        hasOpenTest={hasOpenTest}
      />
    </main>
  );
}
