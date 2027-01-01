"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { ADMIN_ACCESS_DENIED } from "@/lib/auth/admin-guard";
import { getViewer } from "@/lib/auth/viewer";
import { createFidelAdminStore } from "@/lib/fidel/admin-db";
import {
  createLessonOp,
  moveLessonOp,
  saveLessonOp,
  toggleLessonStatusOp,
  updateCharactersOp,
  type AdminMutationResult,
  type CharacterEditInput,
  type LessonStatusValue,
  type SaveLessonInput,
} from "@/lib/fidel/admin-mutations";
import { elapsedMs, log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";

const SAFE_PG_SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const SAFE_NODE_ERR_CODE_RE = /^(?:E[A-Z0-9_]{2,31}|ERR_[A-Z0-9_]{2,31})$/;
const ALLOWLISTED_ERROR_NAMES: Record<string, string> = {
  DrizzleQueryError: "DRIZZLE_QUERY_ERROR",
  DatabaseError: "DATABASE_ERROR",
  TypeError: "TYPE_ERROR",
  RangeError: "RANGE_ERROR",
  AbortError: "ABORT_ERROR",
};

function readSafeCode(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("code" in value)) return null;
  const code = (value as { code?: unknown }).code;
  if (typeof code !== "string") return null;
  if (SAFE_PG_SQLSTATE_RE.test(code) || SAFE_NODE_ERR_CODE_RE.test(code)) {
    return code;
  }
  return null;
}

/**
 * Extracts only an allowlisted error code (e.g. Postgres SQLSTATE or Node system error code).
 * Never logs raw `error.message` or stack frames, because DrizzleQueryError messages can contain
 * bound unpublished draft titles or transcripts.
 */
function extractSafeAdminErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "cause" in error) {
    const causeCode = readSafeCode((error as { cause?: unknown }).cause);
    if (causeCode) return causeCode;
  }
  const directCode = readSafeCode(error);
  if (directCode) return directCode;
  if (error instanceof Error) {
    const mapped = ALLOWLISTED_ERROR_NAMES[error.name];
    if (mapped) return mapped;
  }
  return "UNKNOWN_ERROR";
}

async function withAdminErrorLogging<T>(route: string, run: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    log.error("Admin action failed", {
      requestId: await getRequestId(),
      route,
      duration: elapsedMs(startedAt),
      errorCode: extractSafeAdminErrorCode(error),
    });
    throw error;
  }
}

function revalidateCoursePaths(lessonId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/characters");
  if (lessonId) {
    revalidatePath(`/admin/lessons/${lessonId}`);
    revalidatePath(`/lessons/${lessonId}`);
  }
  revalidatePath("/lessons");
  revalidatePath("/lessons/[id]", "page");
  revalidatePath("/profile");
  revalidatePath("/");
}

export async function createLessonAction(input: {
  id: string;
  title: string;
}): Promise<AdminMutationResult<{ id: string }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:createLesson", async () => {
    const result = await createLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function toggleLessonStatusAction(input: {
  id: string;
  status: LessonStatusValue;
  expectedUpdatedAt: string;
}): Promise<AdminMutationResult<{ id: string; status: LessonStatusValue }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:toggleLessonStatus", async () => {
    const result = await toggleLessonStatusOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function moveLessonAction(input: {
  id: string;
  direction: "up" | "down";
  expectedNeighborId: string | null;
}): Promise<AdminMutationResult<{ moved: boolean }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:moveLesson", async () => {
    const result = await moveLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok && result.data.moved) {
      revalidateCoursePaths(input.id);
    }
    return result;
  });
}

export async function saveLessonAction(
  input: SaveLessonInput,
): Promise<AdminMutationResult<{ id: string; updatedAt: string }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:saveLesson", async () => {
    const result = await saveLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function updateCharactersAction(input: {
  edits: CharacterEditInput[];
}): Promise<AdminMutationResult<{ updated: number }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:updateCharacters", async () => {
    const result = await updateCharactersOp(createFidelAdminStore(), input);
    if (result.ok && result.data.updated > 0) {
      revalidateCoursePaths();
    }
    return result;
  });
}
