"use client";

import { RotateCcw, Save, Volume2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CharacterEditInput } from "@/lib/fidel/admin-mutations";
import { normalizeAudioUrl, normalizeRomanization } from "@/lib/fidel/admin-validation";
import { characterAt, FIDEL_ORDERS, type Character } from "@/lib/fidel/content";
import { cn } from "@/lib/utils";
import { updateCharactersAction } from "../actions";

interface CharDraft {
  romanization: string;
  audioUrl: string;
}

interface FeedbackState {
  kind: "error" | "success";
  message: string;
  problems?: string[];
}

function serverDraftFor(characters: Record<string, Character>, cid: string): CharDraft {
  const ch = characters[cid];
  return { romanization: ch?.romanization ?? "", audioUrl: ch?.audioUrl ?? "" };
}

export function CharactersEditor({
  families,
  characters,
  ownerByChar,
}: {
  families: Array<{ id: string; position: number }>;
  characters: Record<string, Character>;
  ownerByChar: Record<string, { lessonId: string; title: string }>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [mode, setMode] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [missingAudioOnly, setMissingAudioOnly] = useState(false);
  const [selectedCharId, setSelectedCharId] = useState<string | null>(
    families[0]?.id ?? null,
  );
  // Store ONLY individual fields explicitly edited in this tab, plus short-lived optimistic
  // values cleared once refreshed server props arrive. Untouched fields always reflect server
  // values so concurrent edits to another field or character are never overwritten.
  const [editsById, setEditsById] = useState<Record<string, Partial<CharDraft>>>({});
  const [optimisticChars, setOptimisticChars] = useState<Record<string, Partial<CharDraft>>>({});
  const [prevCharacters, setPrevCharacters] = useState(characters);
  if (characters !== prevCharacters) {
    setPrevCharacters(characters);
    if (Object.keys(optimisticChars).length > 0) {
      setOptimisticChars({});
    }
  }
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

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
    const edit = editsById[cid];
    return {
      romanization: edit?.romanization ?? baseline.romanization,
      audioUrl: edit?.audioUrl ?? baseline.audioUrl,
    };
  };

  const dirtyEdits = useMemo<CharacterEditInput[]>(() => {
    const edits: CharacterEditInput[] = [];
    for (const [cid, patch] of Object.entries(editsById)) {
      if (!characters[cid]) continue;
      if (patch.romanization === undefined && patch.audioUrl === undefined) continue;
      const item: CharacterEditInput = { id: cid };
      if (patch.romanization !== undefined) item.romanization = patch.romanization;
      if (patch.audioUrl !== undefined) item.audioUrl = patch.audioUrl;
      edits.push(item);
    }
    return edits;
  }, [characters, editsById]);

  const dirtySet = useMemo(() => new Set(dirtyEdits.map((e) => e.id)), [dirtyEdits]);

  const updateField = (cid: string, field: keyof CharDraft, value: string) => {
    setFeedback(null);
    const baseline = getBaselineDraft(cid);
    setEditsById((prev) => {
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

  const resetAll = () => {
    setEditsById({});
    setFeedback(null);
  };

  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioPreviewRef.current?.pause();
      audioPreviewRef.current = null;
    };
  }, []);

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

  const handleSave = () => {
    if (dirtyEdits.length === 0) return;
    const submittedEdits = [...dirtyEdits];
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await updateCharactersAction({ edits: submittedEdits });
        if (!result.ok) {
          setFeedback({ kind: "error", message: result.error, problems: result.problems });
          return;
        }
        const savedOptimistic: Record<string, Partial<CharDraft>> = {};
        const savedIds = new Set<string>();
        for (const edit of submittedEdits) {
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
        setEditsById((prev) => {
          const next = { ...prev };
          for (const cid of savedIds) delete next[cid];
          return next;
        });
        setFeedback({
          kind: "success",
          message: `Saved ${result.data.updated} ${result.data.updated === 1 ? "character" : "characters"}.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          kind: "error",
          message: "Could not save character changes right now. Check your connection and try again.",
        });
      }
    });
  };

  const normalizedQuery = query.trim().toLowerCase();

  const matchesFilter = (cid: string): boolean => {
    const ch = characters[cid];
    if (!ch) return false;
    // Filter against saved baseline values so typing an audio key or romanization never unmounts
    // the active input mid-edit; after saving, the updated baseline lets the row leave if needed.
    const saved = getBaselineDraft(cid);
    if (missingAudioOnly && saved.audioUrl.trim().length > 0) return false;
    if (!normalizedQuery) return true;
    const owner = ownerByChar[cid]?.title.toLowerCase() ?? "";
    return (
      cid.includes(normalizedQuery) ||
      ch.family.includes(normalizedQuery) ||
      saved.romanization.toLowerCase().includes(normalizedQuery) ||
      owner.includes(normalizedQuery)
    );
  };

  const filteredFamilies = families.filter((family) =>
    FIDEL_ORDERS.some((order) => matchesFilter(characterAt(family.id, order))),
  );

  const selectedChar = selectedCharId ? (characters[selectedCharId] ?? null) : null;
  const selectedOwner = selectedChar ? ownerByChar[selectedChar.id] : undefined;
  const selectedDraft = selectedChar ? getDisplayDraft(selectedChar.id) : null;
  const selectedAudioCheck = selectedDraft ? normalizeAudioUrl(selectedDraft.audioUrl) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="View mode">
            <Button
              type="button"
              size="sm"
              aria-pressed={mode === "grid"}
              variant={mode === "grid" ? "default" : "ghost"}
              onClick={() => setMode("grid")}
            >
              Gebeta grid
            </Button>
            <Button
              type="button"
              size="sm"
              aria-pressed={mode === "list"}
              variant={mode === "list" ? "default" : "ghost"}
              onClick={() => setMode("list")}
            >
              Audio &amp; romanization list
            </Button>
          </div>

          <Input
            type="search"
            aria-label="Filter characters"
            placeholder="Filter by fidel, romanization, or lesson…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-64"
          />

          <Button
            type="button"
            size="sm"
            aria-pressed={missingAudioOnly}
            variant={missingAudioOnly ? "default" : "outline"}
            onClick={() => setMissingAudioOnly((v) => !v)}
          >
            Missing audio only
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirtyEdits.length > 0 && (
            <>
              <span className="text-xs font-medium text-primary">
                {dirtyEdits.length} unsaved {dirtyEdits.length === 1 ? "change" : "changes"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={resetAll}
              >
                <RotateCcw /> Reset
              </Button>
            </>
          )}
          <Button
            type="button"
            disabled={isPending || dirtyEdits.length === 0}
            onClick={handleSave}
          >
            <Save /> {isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>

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

      {mode === "grid" && selectedChar && selectedDraft && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              <span lang="am" className="font-fidel text-3xl">
                {selectedChar.id}
              </span>
              <span>
                Order {selectedChar.order} · Row{" "}
                <span lang="am" className="font-ethiopic">
                  {selectedChar.family}
                </span>
              </span>
              {selectedOwner ? (
                <Link
                  href={`/admin/lessons/${selectedOwner.lessonId}`}
                  className="text-xs font-normal text-primary hover:underline"
                >
                  Lesson: {selectedOwner.title}
                </Link>
              ) : (
                <span className="text-xs font-normal text-muted-foreground">Unassigned</span>
              )}
            </CardTitle>
            <CardDescription>
              Edit romanization or audio URL / R2 key for the selected character.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="selected-char-rom">Romanization</Label>
              <Input
                id="selected-char-rom"
                maxLength={32}
                value={selectedDraft.romanization}
                onChange={(e) => updateField(selectedChar.id, "romanization", e.target.value)}
                disabled={isPending}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="selected-char-audio">Audio URL or R2 key</Label>
              <Input
                id="selected-char-audio"
                maxLength={512}
                placeholder="audio/ha_ydfwnt.mp3 or https://media.theabugida.org/audio/..."
                value={selectedDraft.audioUrl}
                onChange={(e) => updateField(selectedChar.id, "audioUrl", e.target.value)}
                disabled={isPending}
                className="font-mono text-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={!selectedAudioCheck?.ok || !selectedAudioCheck.value}
              onClick={() => playAudioPreview(selectedDraft.audioUrl)}
            >
              <Volume2 /> Test audio
            </Button>
          </CardContent>
        </Card>
      )}

      {mode === "grid" ? (
        <div className="overflow-x-auto rounded-xl border bg-card p-3">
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
              {filteredFamilies.map((family) => (
                <tr key={family.id} className="border-b last:border-b-0">
                  <td lang="am" className="py-2 pr-3 text-left font-ethiopic text-lg font-medium">
                    {family.id}
                  </td>
                  {FIDEL_ORDERS.map((order) => {
                    const cid = characterAt(family.id, order);
                    const ch = characters[cid];
                    if (!ch) return <td key={cid} className="p-1" />;

                    const draft = getDisplayDraft(cid);
                    const visible = matchesFilter(cid);
                    const isSelected = selectedCharId === cid;
                    const isDirty = dirtySet.has(cid);
                    const hasAudio = draft.audioUrl.trim().length > 0;

                    return (
                      <td key={cid} className="p-1">
                        <div
                          className={cn(
                            "flex min-w-20 flex-col gap-1 rounded-lg border p-1.5 transition-colors",
                            !visible && "opacity-30",
                            isSelected && "border-primary bg-primary/5",
                            !isSelected && isDirty && "border-primary/60",
                          )}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedCharId(cid)}
                              className="font-ethiopic text-lg leading-none hover:text-primary"
                              title={`Select ${cid} to edit audio`}
                            >
                              <span lang="am">{cid}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={hasAudio ? `Select ${cid} (has audio)` : `Select ${cid} (no audio)`}
                              onClick={() => setSelectedCharId(cid)}
                              className={cn(
                                "rounded p-0.5 text-xs",
                                hasAudio
                                  ? "text-primary hover:bg-muted"
                                  : "text-muted-foreground/40 hover:bg-muted",
                              )}
                              title={hasAudio ? "Has audio — click to edit" : "No audio — click to add"}
                            >
                              <Volume2 className="size-3.5" />
                            </button>
                          </div>
                          <Input
                            aria-label={`Romanization for ${cid}`}
                            value={draft.romanization}
                            maxLength={32}
                            onFocus={() => setSelectedCharId(cid)}
                            onChange={(e) => updateField(cid, "romanization", e.target.value)}
                            disabled={isPending}
                            className="h-7 px-1.5 text-center text-xs"
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filteredFamilies.flatMap((family) =>
            FIDEL_ORDERS.map((order) => characterAt(family.id, order))
              .filter(matchesFilter)
              .map((cid) => {
                const draft = getDisplayDraft(cid);
                const owner = ownerByChar[cid];
                const audioCheck = normalizeAudioUrl(draft.audioUrl);
                const canPlay = audioCheck.ok && Boolean(audioCheck.value);
                const isDirty = dirtySet.has(cid);

                return (
                  <div
                    key={cid}
                    className={cn(
                      "grid items-center gap-2 rounded-lg border bg-card p-2.5 sm:grid-cols-[3rem_9rem_9rem_1fr_auto]",
                      isDirty && "border-primary",
                    )}
                  >
                    <span lang="am" className="text-center font-fidel text-2xl">
                      {cid}
                    </span>

                    <div className="truncate text-xs text-muted-foreground">
                      {owner ? (
                        <Link
                          href={`/admin/lessons/${owner.lessonId}`}
                          className="hover:text-foreground hover:underline"
                        >
                          {owner.title}
                        </Link>
                      ) : (
                        "Unassigned"
                      )}
                    </div>

                    <Input
                      aria-label={`Romanization for ${cid}`}
                      value={draft.romanization}
                      maxLength={32}
                      onChange={(e) => updateField(cid, "romanization", e.target.value)}
                      disabled={isPending}
                    />

                    <Input
                      aria-label={`Audio URL or R2 key for ${cid}`}
                      value={draft.audioUrl}
                      maxLength={512}
                      placeholder="audio/ha_ydfwnt.mp3 or https://media.theabugida.org/audio/..."
                      onChange={(e) => updateField(cid, "audioUrl", e.target.value)}
                      disabled={isPending}
                      className="font-mono text-xs"
                    />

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
                  </div>
                );
              }),
          )}
        </div>
      )}
    </div>
  );
}
