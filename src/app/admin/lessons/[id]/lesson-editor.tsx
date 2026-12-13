"use client";

import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Save, Volume2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  extractYouTubeVideoId,
  normalizeAudioUrl,
  normalizeIntroTranscript,
  normalizeIntroVideo,
  normalizeLessonTitle,
  normalizeRomanization,
  orderLessonCharacters,
} from "@/lib/fidel/admin-validation";
import type { CharacterEditInput, LessonStatusValue } from "@/lib/fidel/admin-mutations";
import { characterAt, FIDEL_ORDERS, type Character, type Lesson } from "@/lib/fidel/content";
import { cn } from "@/lib/utils";
import { saveLessonAction } from "../../actions";

interface FeedbackState {
  kind: "error" | "success";
  message: string;
  problems?: string[];
}

interface CharDraft {
  romanization: string;
  audioUrl: string;
}

function serverDraftFor(characters: Record<string, Character>, cid: string): CharDraft {
  const ch = characters[cid];
  return { romanization: ch?.romanization ?? "", audioUrl: ch?.audioUrl ?? "" };
}

export function LessonEditor({
  lesson,
  initialUpdatedAt,
  hasLaterPublished,
  hasLaterCompleted,
  families,
  characters,
  ownerByChar,
}: {
  lesson: Lesson;
  initialUpdatedAt: string;
  hasLaterPublished: boolean;
  hasLaterCompleted: boolean;
  families: Array<{ id: string; position: number }>;
  characters: Record<string, Character>;
  ownerByChar: Record<string, { lessonId: string; title: string }>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string>(initialUpdatedAt);
  const [title, setTitle] = useState(lesson.title);
  const [status, setStatus] = useState<LessonStatusValue>(lesson.status);
  const [introVideoUrl, setIntroVideoUrl] = useState(lesson.introVideoUrl ?? "");
  const [introTranscript, setIntroTranscript] = useState(lesson.introTranscript ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>(lesson.characterIds);

  // Track ONLY individual character fields explicitly edited in this tab, plus short-lived
  // optimistic values cleared once refreshed server props arrive. Untouched fields always follow
  // server props so concurrent edits to another field or character are never overwritten.
  const [charEditsById, setCharEditsById] = useState<Record<string, Partial<CharDraft>>>({});
  const [optimisticChars, setOptimisticChars] = useState<Record<string, Partial<CharDraft>>>({});
  const [prevCharacters, setPrevCharacters] = useState(characters);
  if (characters !== prevCharacters) {
    setPrevCharacters(characters);
    if (Object.keys(optimisticChars).length > 0) {
      setOptimisticChars({});
    }
  }

  const getBaselineDraft = (cid: string): CharDraft => {
    const server = serverDraftFor(characters, cid);
    const optimistic = optimisticChars[cid];
    return {
      romanization: optimistic?.romanization ?? server.romanization,
      audioUrl: optimistic?.audioUrl ?? server.audioUrl,
    };
  };

  const getDisplayDraft = (cid: string): CharDraft => {
    const baseline = getBaselineDraft(cid);
    const edit = charEditsById[cid];
    return {
      romanization: edit?.romanization ?? baseline.romanization,
      audioUrl: edit?.audioUrl ?? baseline.audioUrl,
    };
  };

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const hiddenEditedIds = useMemo(
    () => Object.keys(charEditsById).filter((cid) => !selectedSet.has(cid)),
    [charEditsById, selectedSet],
  );
  const parsedYouTubeId = useMemo(() => extractYouTubeVideoId(introVideoUrl), [introVideoUrl]);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioPreviewRef.current?.pause();
      audioPreviewRef.current = null;
    };
  }, []);

  const toggleCharacter = (cid: string) => {
    const owner = ownerByChar[cid];
    if (owner && owner.lessonId !== lesson.id) return;
    setFeedback(null);
    setSelectedIds((prev) => {
      if (prev.includes(cid)) {
        return prev.filter((id) => id !== cid);
      }
      return orderLessonCharacters(prev, [...prev, cid], characters);
    });
  };

  const toggleFamilyRow = (familyId: string) => {
    const availableInRow = FIDEL_ORDERS.map((order) => characterAt(familyId, order)).filter((cid) => {
      if (!characters[cid]) return false;
      const owner = ownerByChar[cid];
      return !owner || owner.lessonId === lesson.id;
    });
    if (availableInRow.length === 0) return;

    setFeedback(null);
    setSelectedIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = availableInRow.every((cid) => prevSet.has(cid));
      if (allSelected) {
        const removeSet = new Set(availableInRow);
        return prev.filter((id) => !removeSet.has(id));
      }
      return orderLessonCharacters(prev, [...prev, ...availableInRow], characters);
    });
  };

  const moveSelectedCharacter = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= selectedIds.length) return;
    setFeedback(null);
    setSelectedIds((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      if (moved === undefined) return prev;
      next.splice(target, 0, moved);
      return next;
    });
  };

  const updateCharField = (cid: string, field: keyof CharDraft, value: string) => {
    setFeedback(null);
    const baseline = getBaselineDraft(cid);
    setCharEditsById((prev) => {
      const current: Partial<CharDraft> = { ...(prev[cid] ?? {}) };
      if (value === baseline[field]) {
        delete current[field];
      } else {
        current[field] = value;
      }
      if (current.romanization === undefined && current.audioUrl === undefined) {
        if (!(cid in prev)) return prev;
        const next = { ...prev };
        delete next[cid];
        return next;
      }
      return { ...prev, [cid]: current };
    });
  };

  const playAudioPreview = (rawUrl: string) => {
    const normalized = normalizeAudioUrl(rawUrl);
    if (!normalized.ok || !normalized.value) return;
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current = null;
    }
    const audio = new Audio(normalized.value);
    audioPreviewRef.current = audio;
    void audio.play().catch(() => {});
  };

  const handleSave = (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    setFeedback(null);

    const submittedSelectedIds = [...selectedIds];
    const submittedSelectedSet = new Set(submittedSelectedIds);
    const characterEdits: CharacterEditInput[] = [];
    for (const cid of submittedSelectedIds) {
      const edit = charEditsById[cid];
      if (!edit || !characters[cid]) continue;
      if (edit.romanization === undefined && edit.audioUrl === undefined) continue;
      const patch: CharacterEditInput = { id: cid };
      if (edit.romanization !== undefined) patch.romanization = edit.romanization;
      if (edit.audioUrl !== undefined) patch.audioUrl = edit.audioUrl;
      characterEdits.push(patch);
    }

    startTransition(async () => {
      try {
        const result = await saveLessonAction({
          id: lesson.id,
          title,
          status,
          introVideoUrl,
          introTranscript,
          characterIds: submittedSelectedIds,
          characterEdits,
          expectedUpdatedAt,
        });

        if (!result.ok) {
          setFeedback({ kind: "error", message: result.error, problems: result.problems });
          return;
        }

        setExpectedUpdatedAt(result.data.updatedAt);

        const normTitle = normalizeLessonTitle(title);
        if (normTitle.ok) setTitle(normTitle.value);
        const normVideo = normalizeIntroVideo(introVideoUrl);
        if (normVideo.ok) setIntroVideoUrl(normVideo.value.introVideoUrl ?? "");
        const normTranscript = normalizeIntroTranscript(introTranscript);
        if (normTranscript.ok) setIntroTranscript(normTranscript.value ?? "");

        const savedIds = new Set<string>();
        if (characterEdits.length > 0) {
          const savedOptimistic: Record<string, Partial<CharDraft>> = {};
          for (const edit of characterEdits) {
            savedIds.add(edit.id);
            const patch: Partial<CharDraft> = {};
            if (edit.romanization !== undefined) {
              const normRom = normalizeRomanization(edit.romanization);
              if (normRom.ok) patch.romanization = normRom.value;
            }
            if (edit.audioUrl !== undefined) {
              const normAudio = normalizeAudioUrl(edit.audioUrl);
              if (normAudio.ok) patch.audioUrl = normAudio.value ?? "";
            }
            if (patch.romanization !== undefined || patch.audioUrl !== undefined) {
              savedOptimistic[edit.id] = patch;
            }
          }
          setOptimisticChars((prev) => {
            const next = { ...prev };
            for (const [cid, patch] of Object.entries(savedOptimistic)) {
              next[cid] = { ...(next[cid] ?? {}), ...patch };
            }
            return next;
          });
        }
        // Clear both submitted edits and any hidden edits for characters omitted from this save
        // so re-adding a removed character later reflects live server values rather than stale drafts.
        setCharEditsById((prev) => {
          const next: Record<string, Partial<CharDraft>> = {};
          for (const [cid, patch] of Object.entries(prev)) {
            if (savedIds.has(cid) || !submittedSelectedSet.has(cid)) continue;
            next[cid] = patch;
          }
          return next;
        });

        setFeedback({
          kind: "success",
          message: "Saved lesson. Live lesson pages now reflect these changes.",
        });
        router.refresh();
      } catch {
        setFeedback({
          kind: "error",
          message: "Could not save lesson right now. Check your connection and try again.",
        });
      }
    });
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Back to lessons
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-semibold tracking-tight">{title.trim() || lesson.title}</h1>
            <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
              {lesson.id}
            </code>
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-medium",
                status === "published"
                  ? "bg-primary/10 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {status === "published" ? "Published" : "Draft"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Slug <code className="font-mono">{lesson.id}</code> is fixed so learner progress records
            keep pointing to this lesson.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/lessons/${lesson.id}`}
            className={buttonVariants({ variant: "outline" })}
          >
            <ExternalLink /> {lesson.status === "draft" ? "Preview draft" : "Open lesson"}
          </Link>
          <Button type="submit" disabled={isPending}>
            <Save /> {isPending ? "Saving…" : "Save lesson"}
          </Button>
        </div>
      </div>

      {status === "draft" && selectedIds.length > 0 && (
        <div
          role="note"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          This lesson is a draft and holds {selectedIds.length}{" "}
          {selectedIds.length === 1 ? "character" : "characters"}. Because each character can only
          belong to one lesson, those characters are hidden from learners until this lesson is
          published or they are unassigned.
        </div>
      )}

      {lesson.status === "draft" && hasLaterPublished && (
        <div
          role="note"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          This draft is positioned before an existing published lesson. Publishing it here may lock
          later unfinished lessons for returning learners until they pass this lesson (consider
          moving it to the end of the course first).
          {hasLaterCompleted &&
            " Learners have already completed a later published lesson—already-completed lessons stay accessible."}
        </div>
      )}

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

      <Card>
        <CardHeader>
          <CardTitle>Lesson details</CardTitle>
          <CardDescription>
            Title, publish status, and optional intro video + transcript for the upcoming Intro
            step.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lesson-title">Title</Label>
              <Input
                id="lesson-title"
                required
                maxLength={120}
                value={title}
                onChange={(e) => {
                  setFeedback(null);
                  setTitle(e.target.value);
                }}
                disabled={isPending}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Status</span>
              <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Lesson status">
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={status === "draft"}
                  variant={status === "draft" ? "default" : "ghost"}
                  onClick={() => {
                    setFeedback(null);
                    setStatus("draft");
                  }}
                  disabled={isPending}
                >
                  Draft
                </Button>
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={status === "published"}
                  variant={status === "published" ? "default" : "ghost"}
                  onClick={() => {
                    setFeedback(null);
                    setStatus("published");
                  }}
                  disabled={isPending}
                >
                  Published
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lesson-intro-video">Intro video URL (optional)</Label>
            <Input
              id="lesson-intro-video"
              type="text"
              placeholder="https://www.youtube.com/watch?v=... or video/intro-01.mp4"
              value={introVideoUrl}
              onChange={(e) => {
                setFeedback(null);
                setIntroVideoUrl(e.target.value);
              }}
              disabled={isPending}
            />
            <p className="text-xs text-muted-foreground">
              Paste a YouTube HTTPS URL (or 11-character ID), a{" "}
              <code className="font-mono">https://media.theabugida.org/</code> URL, or an R2 video
              key.
              {parsedYouTubeId && (
                <>
                  {" "}
                  Detected YouTube ID: <code className="font-mono text-foreground">{parsedYouTubeId}</code>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lesson-intro-transcript">Intro transcript (optional, plain text)</Label>
            <textarea
              id="lesson-intro-transcript"
              rows={4}
              maxLength={20_000}
              placeholder="Optional plain-text transcript shown alongside the intro video…"
              value={introTranscript}
              onChange={(e) => {
                setFeedback(null);
                setIntroTranscript(e.target.value);
              }}
              disabled={isPending}
              className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Characters in this lesson ({selectedIds.length} selected)</CardTitle>
          <CardDescription>
            Click characters in the ፊደል ገበታ to include or remove them. Characters taught in another
            lesson are greyed out so each fidel is taught once.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 rounded border border-primary bg-primary/15" />
              In this lesson
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 rounded border border-border bg-card" />
              Available
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 rounded border border-border bg-muted opacity-45" />
              Owned by another lesson
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-3 text-left font-medium">Row</th>
                  {FIDEL_ORDERS.map((order) => (
                    <th key={order} className="px-1 py-2 font-medium">
                      Order {order}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {families.map((family) => {
                  const rowIds = FIDEL_ORDERS.map((order) => characterAt(family.id, order));
                  const availableRowIds = rowIds.filter((cid) => {
                    if (!characters[cid]) return false;
                    const owner = ownerByChar[cid];
                    return !owner || owner.lessonId === lesson.id;
                  });
                  const allRowSelected =
                    availableRowIds.length > 0 && availableRowIds.every((cid) => selectedSet.has(cid));

                  return (
                    <tr key={family.id} className="border-b last:border-b-0">
                      <td className="py-1.5 pr-3 text-left">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={isPending || availableRowIds.length === 0}
                          onClick={() => toggleFamilyRow(family.id)}
                          title={
                            availableRowIds.length === 0
                              ? "All characters in this row belong to other lessons"
                              : allRowSelected
                                ? `Remove ${family.id} row from this lesson`
                                : `Add available ${family.id} characters to this lesson`
                          }
                        >
                          <span lang="am" className="font-ethiopic text-base">
                            {family.id}
                          </span>
                          <span className="text-muted-foreground">
                            {availableRowIds.length === 0 ? "Locked" : allRowSelected ? "−" : "+"}
                          </span>
                        </Button>
                      </td>
                      {rowIds.map((cid) => {
                        const ch = characters[cid];
                        if (!ch) {
                          return <td key={cid} className="p-1" />;
                        }
                        const owner = ownerByChar[cid];
                        const ownedByOther = Boolean(owner && owner.lessonId !== lesson.id);
                        const isSelected = selectedSet.has(cid);
                        const rom = getDisplayDraft(cid).romanization;

                        return (
                          <td key={cid} className="p-1">
                            <button
                              type="button"
                              disabled={isPending || ownedByOther}
                              aria-pressed={isSelected}
                              title={
                                ownedByOther && owner
                                  ? `${cid} (${rom}) — taught in “${owner.title}”`
                                  : `${cid} (${rom})`
                              }
                              onClick={() => toggleCharacter(cid)}
                              className={cn(
                                "flex w-full min-w-12 flex-col items-center rounded-lg border px-1.5 py-1 transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring",
                                ownedByOther &&
                                  "cursor-not-allowed border-border bg-muted/60 text-muted-foreground opacity-40",
                                !ownedByOther &&
                                  isSelected &&
                                  "border-primary bg-primary/10 text-foreground",
                                !ownedByOther &&
                                  !isSelected &&
                                  "border-border bg-card text-foreground hover:bg-muted",
                              )}
                            >
                              <span lang="am" className="font-ethiopic text-lg leading-tight">
                                {cid}
                              </span>
                              <span className="truncate text-[11px] text-muted-foreground">
                                {rom || "—"}
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Romanizations &amp; audio ({selectedIds.length})</CardTitle>
          <CardDescription>
            Edit romanizations, R2 audio URLs/keys (on{" "}
            <code className="font-mono">media.theabugida.org</code>), and card order for the
            characters in this lesson. Character changes apply everywhere that fidel appears.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hiddenEditedIds.length > 0 && (
            <p
              role="note"
              className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              Unsaved character edits for {hiddenEditedIds.length} removed{" "}
              {hiddenEditedIds.length === 1 ? "character" : "characters"} (
              <span lang="am" className="font-ethiopic">
                {hiddenEditedIds.join(", ")}
              </span>
              ) will be discarded when you save this lesson. Re-select them above to keep those
              edits.
            </p>
          )}
          {selectedIds.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Select characters from the ፊደል ገበታ above to edit their romanizations and audio here.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {selectedIds.map((cid, index) => {
                const draft = getDisplayDraft(cid);
                const audioCheck = normalizeAudioUrl(draft.audioUrl);
                const canPlay = audioCheck.ok && Boolean(audioCheck.value);

                return (
                  <div
                    key={cid}
                    className="grid items-center gap-2 rounded-lg border bg-card p-2.5 sm:grid-cols-[auto_3.5rem_9rem_1fr_auto]"
                  >
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Move ${cid} earlier`}
                        disabled={isPending || index === 0}
                        onClick={() => moveSelectedCharacter(index, -1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Move ${cid} later`}
                        disabled={isPending || index === selectedIds.length - 1}
                        onClick={() => moveSelectedCharacter(index, 1)}
                      >
                        <ArrowDown />
                      </Button>
                    </div>

                    <span lang="am" className="text-center font-fidel text-2xl">
                      {cid}
                    </span>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`rom-${cid}`} className="sr-only">
                        Romanization for {cid}
                      </Label>
                      <Input
                        id={`rom-${cid}`}
                        aria-label={`Romanization for ${cid}`}
                        value={draft.romanization}
                        maxLength={32}
                        placeholder="Romanization"
                        onChange={(e) => updateCharField(cid, "romanization", e.target.value)}
                        disabled={isPending}
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`audio-${cid}`} className="sr-only">
                        Audio URL or R2 key for {cid}
                      </Label>
                      <Input
                        id={`audio-${cid}`}
                        aria-label={`Audio URL or R2 key for ${cid}`}
                        value={draft.audioUrl}
                        maxLength={512}
                        placeholder="audio/ha_ydfwnt.mp3 or https://media.theabugida.org/audio/..."
                        onChange={(e) => updateCharField(cid, "audioUrl", e.target.value)}
                        disabled={isPending}
                        className="font-mono text-xs"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Listen to ${cid}`}
                        disabled={!canPlay}
                        onClick={() => playAudioPreview(draft.audioUrl)}
                      >
                        <Volume2 />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${cid} from lesson`}
                        disabled={isPending}
                        onClick={() => toggleCharacter(cid)}
                      >
                        <X />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        <Link href="/admin" className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
        <Button type="submit" disabled={isPending}>
          <Save /> {isPending ? "Saving…" : "Save lesson"}
        </Button>
      </div>
    </form>
  );
}
