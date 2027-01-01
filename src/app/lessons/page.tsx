import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getViewer } from "@/lib/auth/viewer";
import { loadContent, loadOpenTestSession, loadTested } from "@/lib/fidel/data";
import { lessonStatuses, resumeTarget } from "@/lib/fidel/engine";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Lessons" };

const LABEL = { complete: "Done", available: "Start", locked: "Locked" } as const;

export default async function Page() {
  // Outside any <Suspense> so a logged-out visitor gets a real 307, not a streamed meta redirect.
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const [content, { tested, completed }, openTest] = await Promise.all([
    loadContent(),
    loadTested(viewer.id),
    loadOpenTestSession(viewer.id),
  ]);
  const statuses = lessonStatuses(content, completed);
  const resume = resumeTarget(content, completed, openTest, tested);
  const lessons = content.lessons.filter((l) => l.status === "published" || viewer.isAdmin);

  return (
    <main className="mx-auto flex w-full max-w-page flex-1 flex-col gap-8 px-gutter py-section">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">The fidel</h1>
        <p className="max-w-reading leading-relaxed text-muted-foreground">
          Learn the Amharic alphabet a few rows at a time. Pass each lesson&apos;s test to unlock the next.
        </p>
      </div>
      {resume.kind !== "none" && (
        <section
          aria-label="Continue learning"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5"
        >
          {resume.kind === "all-complete" ? (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-primary">All caught up</span>
              <p className="text-sm text-muted-foreground">
                You&apos;ve finished every lesson. Revisit any lesson below to practice.
              </p>
            </div>
          ) : (
            <>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium text-primary">
                  {resume.kind === "in-progress"
                    ? `In progress · Lesson ${resume.lessonNumber}`
                    : resume.kind === "retry"
                      ? `Not passed yet · Lesson ${resume.lessonNumber}`
                      : resume.kind === "next"
                        ? `Up next · Lesson ${resume.lessonNumber}`
                        : `Lesson ${resume.lessonNumber}`}
                </span>
                <span className="text-lg font-semibold">{resume.lesson.title}</span>
                <span className="text-sm text-muted-foreground">
                  {resume.kind === "in-progress"
                    ? `${resume.remaining} ${resume.remaining === 1 ? "question" : "questions"} left in your test.`
                    : resume.kind === "retry"
                      ? "Practice, then take the test again."
                      : resume.kind === "next"
                        ? "Learn the letters, practice them, then take the test."
                        : "Start with your first lesson."}
                </span>
              </div>
              <Link href={`/lessons/${resume.lesson.id}`} className={buttonVariants()}>
                {resume.kind === "start" ? "Start learning" : "Continue"}
              </Link>
            </>
          )}
        </section>
      )}
      <ol className="flex flex-col gap-3">
        {lessons.map((l, i) => {
          const status = statuses[l.id];
          const inProgress = resume.kind === "in-progress" && resume.lesson.id === l.id;
          const notPassed = status === "available" && tested.has(l.id);
          const open = status !== "locked" || viewer.isAdmin;
          const sample = l.characterIds.slice(0, 6).join(" ");
          const body = (
            <div className={cn("flex items-center justify-between gap-4 rounded-xl border p-4", inProgress && "border-primary")}>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm text-muted-foreground">Lesson {i + 1}</span>
                <span className="font-semibold">{l.title}</span>
                <span lang="am" translate="no" className="truncate font-ethiopic text-lg text-primary">
                  {sample}
                </span>
              </div>
              <span className={cn("shrink-0 text-sm", inProgress ? "font-medium text-primary" : "text-muted-foreground")}>
                {l.status === "draft" ? "Draft" : inProgress ? "In progress" : notPassed ? "Not passed yet" : status ? LABEL[status] : ""}
              </span>
            </div>
          );
          return (
            <li key={l.id} className={open ? "" : "opacity-60"}>
              {open ? (
                <Link href={`/lessons/${l.id}`} className="block hover:bg-muted/50 rounded-xl">
                  {body}
                </Link>
              ) : (
                body
              )}
            </li>
          );
        })}
      </ol>
    </main>
  );
}
