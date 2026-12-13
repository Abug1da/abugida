import {
  normalizeAudioUrl,
  normalizeIntroTranscript,
  normalizeIntroVideo,
  normalizeLessonSlug,
  normalizeLessonTitle,
  normalizeRomanization,
} from "./admin-validation.ts";
import { validateCourse, type Content } from "./content.ts";

export type LessonStatusValue = "draft" | "published";

export interface CharacterEditInput {
  id: string;
  romanization?: string;
  audioUrl?: string;
}

export interface CharacterUpdatePatch {
  id: string;
  romanization?: string;
  audioUrl?: string | null;
}

export interface SaveLessonInput {
  id: string;
  title: string;
  status: LessonStatusValue;
  introVideoUrl: string;
  introTranscript: string;
  characterIds: string[];
  characterEdits?: CharacterEditInput[];
  expectedUpdatedAt?: string;
}

export type AdminMutationResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; problems?: string[] };

export interface FidelAdminTx {
  loadContent(): Promise<Content>;
  findLesson(
    lessonId: string,
  ): Promise<{ id: string; module: string; status: LessonStatusValue; updatedAt: Date } | null>;
  listLessonPositions(): Promise<Array<{ id: string; position: number; updatedAt: Date }>>;
  insertLesson(input: {
    id: string;
    position: number;
    title: string;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
  updateLesson(input: {
    id: string;
    title: string;
    status: LessonStatusValue;
    introVideoId: string | null;
    introVideoUrl: string | null;
    introTranscript: string | null;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
  updateLessonStatus(input: {
    id: string;
    status: LessonStatusValue;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
  updateLessonPositions(
    updates: Array<{ id: string; position: number; updatedAt: Date }>,
    updatedBy: string,
  ): Promise<void>;
  replaceLessonCharacters(lessonId: string, characterIds: readonly string[]): Promise<void>;
  updateCharacter(input: CharacterUpdatePatch): Promise<boolean>;
}

export interface FidelAdminStore {
  transaction<T>(fn: (tx: FidelAdminTx) => Promise<T>): Promise<T>;
}

class RollbackError extends Error {
  readonly problems?: string[];

  constructor(message: string, problems?: string[]) {
    super(message);
    this.name = "RollbackError";
    this.problems = problems;
  }
}

async function runMutation<T>(
  store: FidelAdminStore,
  fn: (tx: FidelAdminTx) => Promise<T>,
): Promise<AdminMutationResult<T>> {
  try {
    const data = await store.transaction(fn);
    return { ok: true, data };
  } catch (error) {
    if (error instanceof RollbackError) {
      return error.problems
        ? { ok: false, error: error.message, problems: error.problems }
        : { ok: false, error: error.message };
    }
    throw error;
  }
}

function assertValidStatus(status: unknown): status is LessonStatusValue {
  return status === "draft" || status === "published";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nextVersionTimestamp(now: Date, previous?: Date): Date {
  if (previous && now.getTime() <= previous.getTime()) {
    return new Date(previous.getTime() + 1);
  }
  return now;
}

function normalizeCharacterEdits(
  edits: unknown,
):
  | { ok: true; value: CharacterUpdatePatch[] }
  | { ok: false; error: string } {
  if (!Array.isArray(edits)) {
    return { ok: false, error: "Character edits must be a list." };
  }
  const deduped = new Map<string, CharacterUpdatePatch>();
  for (const edit of edits) {
    if (!isPlainRecord(edit) || typeof edit.id !== "string") {
      return { ok: false, error: "Each character edit must include a valid id." };
    }
    const id = edit.id.trim();
    if (!id) {
      return { ok: false, error: "Character ID is required." };
    }
    const hasRom = edit.romanization !== undefined;
    const hasAudio = edit.audioUrl !== undefined;
    if (!hasRom && !hasAudio) {
      return { ok: false, error: `${id}: At least one field (romanization or audioUrl) is required.` };
    }
    const merged: CharacterUpdatePatch = { ...(deduped.get(id) ?? { id }) };
    if (hasRom) {
      if (typeof edit.romanization !== "string") {
        return { ok: false, error: `${id}: Romanization must be a string.` };
      }
      const rom = normalizeRomanization(edit.romanization);
      if (!rom.ok) {
        return { ok: false, error: `${id}: ${rom.error}` };
      }
      merged.romanization = rom.value;
    }
    if (hasAudio) {
      if (typeof edit.audioUrl !== "string") {
        return { ok: false, error: `${id}: Audio URL must be a string.` };
      }
      const audio = normalizeAudioUrl(edit.audioUrl);
      if (!audio.ok) {
        return { ok: false, error: `${id}: ${audio.error}` };
      }
      merged.audioUrl = audio.value;
    }
    deduped.set(id, merged);
  }
  return { ok: true, value: [...deduped.values()] };
}

async function assertCourseValid(tx: FidelAdminTx, contextMessage: string): Promise<void> {
  const nextContent = await tx.loadContent();
  const problems = validateCourse(nextContent);
  if (problems.length > 0) {
    throw new RollbackError(contextMessage, problems);
  }
}

export async function createLessonOp(
  store: FidelAdminStore,
  adminId: string,
  input: { id: string; title: string },
  now: Date = new Date(),
): Promise<AdminMutationResult<{ id: string }>> {
  if (!isPlainRecord(input) || typeof input.id !== "string" || typeof input.title !== "string") {
    return { ok: false, error: "Lesson slug and title are required." };
  }
  const slug = normalizeLessonSlug(input.id);
  if (!slug.ok) return { ok: false, error: slug.error };
  const title = normalizeLessonTitle(input.title);
  if (!title.ok) return { ok: false, error: title.error };

  return runMutation(store, async (tx) => {
    const existing = await tx.findLesson(slug.value);
    if (existing) {
      throw new RollbackError(`A lesson with slug “${slug.value}” already exists.`);
    }
    const positions = await tx.listLessonPositions();
    const maxPos = positions.reduce((max, item) => Math.max(max, item.position), -1);
    await tx.insertLesson({
      id: slug.value,
      position: maxPos + 1,
      title: title.value,
      updatedBy: adminId,
      updatedAt: now,
    });
    return { id: slug.value };
  });
}

export async function saveLessonOp(
  store: FidelAdminStore,
  adminId: string,
  input: SaveLessonInput,
  now: Date = new Date(),
): Promise<AdminMutationResult<{ id: string; updatedAt: string }>> {
  if (
    !isPlainRecord(input) ||
    typeof input.id !== "string" ||
    typeof input.title !== "string" ||
    typeof input.introVideoUrl !== "string" ||
    typeof input.introTranscript !== "string" ||
    !Array.isArray(input.characterIds) ||
    (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string")
  ) {
    return { ok: false, error: "Invalid lesson payload." };
  }
  const lessonId = input.id.trim();
  if (!lessonId) return { ok: false, error: "Lesson ID is required." };
  if (!assertValidStatus(input.status)) {
    return { ok: false, error: "Lesson status must be draft or published." };
  }
  const title = normalizeLessonTitle(input.title);
  if (!title.ok) return { ok: false, error: title.error };
  const introVideo = normalizeIntroVideo(input.introVideoUrl);
  if (!introVideo.ok) return { ok: false, error: introVideo.error };
  const transcript = normalizeIntroTranscript(input.introTranscript);
  if (!transcript.ok) return { ok: false, error: transcript.error };

  const uniqueCharIds: string[] = [];
  const seenCharIds = new Set<string>();
  for (const rawId of input.characterIds) {
    if (typeof rawId !== "string") {
      return { ok: false, error: "Each character ID must be a string." };
    }
    const cid = rawId.trim();
    if (!cid || seenCharIds.has(cid)) continue;
    seenCharIds.add(cid);
    uniqueCharIds.push(cid);
  }

  const normalizedEdits = normalizeCharacterEdits(input.characterEdits ?? []);
  if (!normalizedEdits.ok) return { ok: false, error: normalizedEdits.error };

  return runMutation(store, async (tx) => {
    const [existing, current] = await Promise.all([tx.findLesson(lessonId), tx.loadContent()]);
    const targetLesson = current.lessons.find((l) => l.id === lessonId);
    if (!existing || existing.module !== "fidel" || !targetLesson) {
      throw new RollbackError("Lesson not found.");
    }

    if (
      input.expectedUpdatedAt !== undefined &&
      existing.updatedAt.toISOString() !== input.expectedUpdatedAt
    ) {
      throw new RollbackError(
        "This lesson was modified by another admin since you opened it. Reload the page before saving.",
      );
    }

    const ownerByChar = new Map<string, { id: string; title: string }>();
    for (const lesson of current.lessons) {
      for (const cid of lesson.characterIds) {
        ownerByChar.set(cid, { id: lesson.id, title: lesson.title });
      }
    }

    for (const cid of uniqueCharIds) {
      if (!current.characters[cid]) {
        throw new RollbackError(`Unknown character: ${cid}`);
      }
      const owner = ownerByChar.get(cid);
      if (owner && owner.id !== lessonId) {
        throw new RollbackError(
          `${cid} is already taught in “${owner.title}”. Remove it from that lesson first.`,
        );
      }
    }

    for (const edit of normalizedEdits.value) {
      if (!current.characters[edit.id]) {
        throw new RollbackError(`Unknown character: ${edit.id}`);
      }
    }

    const nextUpdatedAt = nextVersionTimestamp(now, existing.updatedAt);

    await tx.updateLesson({
      id: lessonId,
      title: title.value,
      status: input.status,
      introVideoId: introVideo.value.introVideoId,
      introVideoUrl: introVideo.value.introVideoUrl,
      introTranscript: transcript.value,
      updatedBy: adminId,
      updatedAt: nextUpdatedAt,
    });

    await tx.replaceLessonCharacters(lessonId, uniqueCharIds);

    for (const edit of normalizedEdits.value) {
      const updated = await tx.updateCharacter(edit);
      if (!updated) {
        throw new RollbackError(`Unknown character: ${edit.id}`);
      }
    }

    await assertCourseValid(
      tx,
      "Changes were not saved because the published course would become invalid.",
    );

    return { id: lessonId, updatedAt: nextUpdatedAt.toISOString() };
  });
}

export async function toggleLessonStatusOp(
  store: FidelAdminStore,
  adminId: string,
  input: { id: string; status: LessonStatusValue; expectedUpdatedAt?: string },
  now: Date = new Date(),
): Promise<AdminMutationResult<{ id: string; status: LessonStatusValue }>> {
  if (
    !isPlainRecord(input) ||
    typeof input.id !== "string" ||
    (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string")
  ) {
    return { ok: false, error: "Lesson ID is required." };
  }
  const lessonId = input.id.trim();
  if (!lessonId) return { ok: false, error: "Lesson ID is required." };
  if (!assertValidStatus(input.status)) {
    return { ok: false, error: "Lesson status must be draft or published." };
  }

  return runMutation(store, async (tx) => {
    const existing = await tx.findLesson(lessonId);
    if (!existing || existing.module !== "fidel") {
      throw new RollbackError("Lesson not found.");
    }
    if (
      input.expectedUpdatedAt !== undefined &&
      existing.updatedAt.toISOString() !== input.expectedUpdatedAt
    ) {
      throw new RollbackError(
        "This lesson was modified in another tab. The list has been refreshed—review the latest version before changing its status.",
      );
    }
    if (existing.status === input.status) {
      return { id: lessonId, status: input.status };
    }
    const nextUpdatedAt = nextVersionTimestamp(now, existing.updatedAt);
    await tx.updateLessonStatus({
      id: lessonId,
      status: input.status,
      updatedBy: adminId,
      updatedAt: nextUpdatedAt,
    });
    await assertCourseValid(
      tx,
      input.status === "published"
        ? "Cannot publish this lesson yet."
        : "Cannot move this lesson to draft because another published lesson depends on it.",
    );
    return { id: lessonId, status: input.status };
  });
}

export async function moveLessonOp(
  store: FidelAdminStore,
  adminId: string,
  input: { id: string; direction: "up" | "down"; expectedNeighborId?: string },
  now: Date = new Date(),
): Promise<AdminMutationResult<{ moved: boolean }>> {
  if (
    !isPlainRecord(input) ||
    typeof input.id !== "string" ||
    (input.expectedNeighborId !== undefined && typeof input.expectedNeighborId !== "string")
  ) {
    return { ok: false, error: "Lesson ID is required." };
  }
  const lessonId = input.id.trim();
  if (!lessonId) return { ok: false, error: "Lesson ID is required." };
  if (input.direction !== "up" && input.direction !== "down") {
    return { ok: false, error: "Move direction must be up or down." };
  }

  return runMutation(store, async (tx) => {
    const ordered = await tx.listLessonPositions();
    const index = ordered.findIndex((item) => item.id === lessonId);
    if (index === -1) {
      throw new RollbackError("Lesson not found.");
    }
    const targetIndex = input.direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= ordered.length) {
      if (input.expectedNeighborId !== undefined) {
        throw new RollbackError(
          "Lesson order changed in another tab. The list has been refreshed—please try again.",
        );
      }
      return { moved: false };
    }

    const actualNeighbor = ordered[targetIndex];
    if (
      input.expectedNeighborId !== undefined &&
      actualNeighbor?.id !== input.expectedNeighborId
    ) {
      throw new RollbackError(
        "Lesson order changed in another tab. The list has been refreshed—please try again.",
      );
    }

    const nextOrder = [...ordered];
    const [moved] = nextOrder.splice(index, 1);
    if (!moved) {
      throw new RollbackError("Lesson not found.");
    }
    nextOrder.splice(targetIndex, 0, moved);

    const updates = nextOrder
      .map((item, position) => ({
        id: item.id,
        position,
        updatedAt: nextVersionTimestamp(now, item.updatedAt),
        changed: item.position !== position,
      }))
      .filter((item) => item.changed)
      .map(({ id, position, updatedAt }) => ({ id, position, updatedAt }));

    if (updates.length > 0) {
      await tx.updateLessonPositions(updates, adminId);
    }

    await assertCourseValid(
      tx,
      "Cannot reorder lessons because a published lesson would lack enough distinct answer options.",
    );

    return { moved: true };
  });
}

export async function updateCharactersOp(
  store: FidelAdminStore,
  input: { edits: CharacterEditInput[] },
): Promise<AdminMutationResult<{ updated: number }>> {
  if (!isPlainRecord(input) || !Array.isArray(input.edits)) {
    return { ok: false, error: "Character edits must be a list." };
  }
  if (input.edits.length === 0) {
    return { ok: true, data: { updated: 0 } };
  }
  const normalizedEdits = normalizeCharacterEdits(input.edits);
  if (!normalizedEdits.ok) {
    return { ok: false, error: normalizedEdits.error };
  }

  return runMutation(store, async (tx) => {
    for (const edit of normalizedEdits.value) {
      const updated = await tx.updateCharacter(edit);
      if (!updated) {
        throw new RollbackError(`Unknown character: ${edit.id}`);
      }
    }

    await assertCourseValid(
      tx,
      "Character changes were not saved because a published lesson would lack enough distinct sounds.",
    );

    return { updated: normalizedEdits.value.length };
  });
}
