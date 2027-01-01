import { and, asc, eq } from "drizzle-orm";
import { CheckCircle2, Circle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { lesson, lessonResult } from "@/db/schema";
import { getViewer } from "@/lib/auth/viewer";
import { cn } from "@/lib/utils";
import { formatBestScore, loadProfileView } from "./progress";

export const metadata: Metadata = { title: "Your profile" };

async function loadPublishedLessons() {
  return getDb()
    .select({
      id: lesson.id,
      position: lesson.position,
      title: lesson.title,
      status: lesson.status,
    })
    .from(lesson)
    .where(and(eq(lesson.module, "fidel"), eq(lesson.status, "published")))
    .orderBy(asc(lesson.position), asc(lesson.id));
}

async function loadLessonResults(userId: string) {
  return getDb()
    .select({
      lessonId: lessonResult.lessonId,
      bestScore: lessonResult.bestScore,
      attempts: lessonResult.attempts,
      completedAt: lessonResult.completedAt,
    })
    .from(lessonResult)
    .where(eq(lessonResult.userId, userId));
}

export default async function Page() {
  // Outside any <Suspense> so a logged-out visitor gets a real 307, not a streamed meta redirect.
  const { viewer, progress } = await loadProfileView({
    getViewer,
    loadLessons: loadPublishedLessons,
    loadResults: loadLessonResults,
    redirect,
  });

  const summaryText =
    progress.totalCount === 0
      ? "No published lessons yet."
      : progress.remainingCount === 0
        ? `All ${progress.totalCount} lessons complete.`
        : `${progress.completedCount} of ${progress.totalCount} lessons complete · ${progress.remainingCount} remaining`;

  return (
    <main className="mx-auto flex w-full max-w-page flex-1 flex-col gap-8 px-gutter py-section">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your profile</h1>
        <p className="wrap-anywhere text-muted-foreground">Signed in as {viewer.email}.</p>
      </section>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle>Fidel progress</CardTitle>
            <CardDescription>{summaryText}</CardDescription>
          </div>
          {progress.nextLessonId ? (
            <Link
              href={`/lessons/${progress.nextLessonId}`}
              className={cn(buttonVariants({ size: "sm" }), "self-start sm:self-auto")}
            >
              {progress.lessons.some((l) => l.attempts > 0) ? "Continue learning" : "Start learning"}
            </Link>
          ) : (
            <Link
              href="/lessons"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "self-start sm:self-auto")}
            >
              View lessons
            </Link>
          )}
        </CardHeader>
        {progress.totalCount > 0 && (
          <CardContent className="flex flex-col gap-2">
            <div
              role="progressbar"
              aria-label="Lessons completed"
              aria-valuenow={progress.completedCount}
              aria-valuemin={0}
              aria-valuemax={progress.totalCount}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${progress.completionPercent}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">{progress.completionPercent}% complete</p>
          </CardContent>
        )}
      </Card>

      <section aria-labelledby="lesson-progress" className="flex flex-col gap-4">
        <h2 id="lesson-progress" className="text-xl font-semibold">
          Lessons
        </h2>
        {progress.lessons.length === 0 ? (
          <p className="text-muted-foreground">No lessons are available yet.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {progress.lessons.map((row) => {
              const canOpen = row.unlocked || viewer.isAdmin;
              const card = (
                <Card size="sm" className={cn("transition-colors", canOpen ? "hover:bg-muted/50" : "opacity-75")}>
                  <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">Lesson {row.number}</span>
                      <span className="font-semibold text-foreground">{row.title}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t pt-3 sm:shrink-0 sm:justify-end sm:border-t-0 sm:pt-0">
                      <dl className="flex items-center gap-6">
                        <div className="flex flex-col sm:items-end">
                          <dt className="text-xs text-muted-foreground">Best score</dt>
                          <dd className="font-medium tabular-nums">{formatBestScore(row.bestScorePercent)}</dd>
                        </div>
                        <div className="flex flex-col sm:items-end">
                          <dt className="text-xs text-muted-foreground">Attempts</dt>
                          <dd className="font-medium tabular-nums">{row.attempts}</dd>
                        </div>
                      </dl>
                      <span
                        className={cn(
                          "inline-flex min-w-24 items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                          row.complete ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                        )}
                      >
                        {row.complete ? (
                          <CheckCircle2 aria-hidden="true" className="size-3.5" />
                        ) : (
                          <Circle aria-hidden="true" className="size-3.5" />
                        )}
                        {row.statusLabel}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );

              return (
                <li key={row.id}>
                  {canOpen ? (
                    <Link
                      href={`/lessons/${row.id}`}
                      className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {card}
                    </Link>
                  ) : (
                    card
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </main>
  );
}
