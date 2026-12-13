"use client";

import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Video } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  hasLaterCompletedLesson,
  hasLaterPublishedLesson,
  slugifyTitle,
} from "@/lib/fidel/admin-validation";
import type { Lesson } from "@/lib/fidel/content";
import type { AdminLessonMeta } from "@/lib/fidel/data";
import { cn } from "@/lib/utils";
import { createLessonAction, moveLessonAction, toggleLessonStatusAction } from "./actions";

interface FeedbackState {
  kind: "error" | "success";
  message: string;
  problems?: string[];
}

function formatUpdatedAt(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function LessonList({
  lessons,
  lessonMeta,
  completedLessonIds,
}: {
  lessons: Lesson[];
  lessonMeta: Record<string, AdminLessonMeta>;
  completedLessonIds: string[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const completedSet = new Set(completedLessonIds);
  const hasPublishedLessons = lessons.some((lesson) => lesson.status === "published");
  const anyPublishedCompleted = lessons.some(
    (lesson) => lesson.status === "published" && completedSet.has(lesson.id),
  );

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugifyTitle(nextTitle));
    }
  };

  const handleCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await createLessonAction({ id: slug, title });
        if (!result.ok) {
          setFeedback({ kind: "error", message: result.error, problems: result.problems });
          return;
        }
        setTitle("");
        setSlug("");
        setSlugTouched(false);
        router.push(`/admin/lessons/${result.data.id}`);
      } catch {
        setFeedback({
          kind: "error",
          message: "Could not create lesson right now. Check your connection and try again.",
        });
      }
    });
  };

  const handleMove = (id: string, direction: "up" | "down", expectedNeighborId: string | null) => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await moveLessonAction({ id, direction, expectedNeighborId });
        if (!result.ok) {
          setFeedback({ kind: "error", message: result.error, problems: result.problems });
          router.refresh();
          return;
        }
        router.refresh();
      } catch {
        setFeedback({
          kind: "error",
          message: "Could not reorder lessons right now. Check your connection and try again.",
        });
      }
    });
  };

  const handleToggleStatus = (lesson: Lesson) => {
    const nextStatus = lesson.status === "published" ? "draft" : "published";
    const expectedUpdatedAt = lessonMeta[lesson.id]?.updatedAt ?? "";
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await toggleLessonStatusAction({
          id: lesson.id,
          status: nextStatus,
          expectedUpdatedAt,
        });
        if (!result.ok) {
          setFeedback({ kind: "error", message: result.error, problems: result.problems });
          router.refresh();
          return;
        }
        setFeedback({
          kind: "success",
          message:
            nextStatus === "published"
              ? `Published “${lesson.title}”.`
              : `Moved “${lesson.title}” to draft.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          kind: "error",
          message: "Could not update lesson status right now. Check your connection and try again.",
        });
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex flex-col gap-2 rounded-xl border p-4 text-sm",
            feedback.kind === "error"
              ? "border-destructive bg-destructive/10 text-destructive"
              : "border-primary bg-primary/10 text-primary",
          )}
        >
          <p className="font-medium">{feedback.message}</p>
          {feedback.problems && feedback.problems.length > 0 && (
            <ul className="list-disc pl-5">
              {feedback.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {hasPublishedLessons && lessons.length > 1 && (
        <div role="note" className="rounded-xl border bg-muted/40 p-4 text-sm text-muted-foreground">
          Publishing a draft or moving a lesson ahead of an existing published lesson can lock
          later unfinished lessons until learners pass the earlier lesson.
          {anyPublishedCompleted &&
            " Learners have already completed published lessons; already-completed lessons stay accessible."}
        </div>
      )}

      <ol className="flex flex-col gap-3">
        {lessons.map((lesson, index) => {
          const meta = lessonMeta[lesson.id];
          const updatedLabel = formatUpdatedAt(meta?.updatedAt);
          const sample = lesson.characterIds.slice(0, 8).join(" ");
          const draftHidesChars = lesson.status === "draft" && lesson.characterIds.length > 0;
          const draftAheadOfPublished =
            lesson.status === "draft" && hasLaterPublishedLesson(lessons, lesson.id);
          const draftAheadOfCompleted =
            lesson.status === "draft" && hasLaterCompletedLesson(lessons, lesson.id, completedSet);

          return (
            <li
              key={lesson.id}
              className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">#{index + 1}</span>
                  <Link
                    href={`/admin/lessons/${lesson.id}`}
                    className="font-semibold hover:text-primary hover:underline"
                  >
                    {lesson.title}
                  </Link>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    {lesson.id}
                  </code>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      lesson.status === "published"
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {lesson.status === "published" ? "Published" : "Draft"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    {lesson.characterIds.length}{" "}
                    {lesson.characterIds.length === 1 ? "character" : "characters"}
                  </span>
                  {lesson.introVideoUrl && (
                    <span className="inline-flex items-center gap-1">
                      <Video className="size-3" /> Intro video
                    </span>
                  )}
                  {lesson.introTranscript && <span>Transcript</span>}
                  {updatedLabel && (
                    <span>
                      Updated {updatedLabel}
                      {meta?.updatedByEmail ? ` by ${meta.updatedByEmail}` : ""}
                    </span>
                  )}
                </div>

                {sample && (
                  <p lang="am" className="truncate font-ethiopic text-base text-primary">
                    {sample}
                    {lesson.characterIds.length > 8 ? " …" : ""}
                  </p>
                )}

                {draftHidesChars && (
                  <p className="text-xs text-destructive">
                    Draft holds {lesson.characterIds.length}{" "}
                    {lesson.characterIds.length === 1 ? "character" : "characters"} hidden from
                    learners.
                  </p>
                )}

                {draftAheadOfPublished && (
                  <p className="text-xs text-destructive">
                    Publishing here places this lesson ahead of an existing published lesson and may
                    lock later unfinished lessons until learners pass this lesson.
                    {draftAheadOfCompleted &&
                      " Learners have already completed a later lesson; completed lessons stay accessible."}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Move ${lesson.title} up`}
                  disabled={isPending || index === 0}
                  onClick={() => handleMove(lesson.id, "up", lessons[index - 1]?.id ?? null)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Move ${lesson.title} down`}
                  disabled={isPending || index === lessons.length - 1}
                  onClick={() => handleMove(lesson.id, "down", lessons[index + 1]?.id ?? null)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => handleToggleStatus(lesson)}
                >
                  {lesson.status === "published" ? "Unpublish" : "Publish"}
                </Button>
                <Link
                  href={`/lessons/${lesson.id}`}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  <ExternalLink /> {lesson.status === "draft" ? "Preview" : "Open"}
                </Link>
                <Link
                  href={`/admin/lessons/${lesson.id}`}
                  className={buttonVariants({ variant: "default", size: "sm" })}
                >
                  <Pencil /> Edit
                </Link>
              </div>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardHeader>
          <CardTitle>Create a new lesson</CardTitle>
          <CardDescription>
            New lessons start as drafts so you can pick characters and add an intro video before
            publishing. Slugs stay fixed once created so learner progress stays linked.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-lesson-title">Title</Label>
              <Input
                id="new-lesson-title"
                required
                maxLength={120}
                placeholder="e.g. Labiovelars"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                disabled={isPending}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-lesson-slug">Slug (immutable)</Label>
              <Input
                id="new-lesson-slug"
                required
                maxLength={64}
                placeholder="e.g. fidel-10"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                disabled={isPending}
                className="font-mono"
              />
            </div>
            <Button type="submit" disabled={isPending}>
              <Plus /> Create draft
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
